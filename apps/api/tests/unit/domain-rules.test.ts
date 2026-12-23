import {
  COPY_STATUS_TRANSITIONS,
  RESERVATION_STATUS_TRANSITIONS,
  SafeHttpUrlSchema,
  STAFF_MANUAL_COPY_TRANSITIONS,
} from '@lms/shared';
import type { LibraryPolicy } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EnvSchema } from '../../src/config/env.js';
import { addDays, computeOverdueDays, formatDateYmd } from '../../src/lib/dates.js';
import { AppError } from '../../src/lib/errors.js';
import {
  assertBorrowerEligible,
  evaluateBorrowerEligibility,
} from '../../src/services/eligibility.service.js';
import {
  computeLiveQueuePosition,
  computeLiveQueuePositionMap,
} from '../../src/services/reservation.service.js';
import { createIsolatedTestApp, type TestContext } from '../helpers/test-harness.js';

describe('Unit — Date, Overdue Fine & State Machine Invariants', () => {
  it('computes overdue days with ceiling semantics and zero for on-time returns', () => {
    const due = new Date('2026-06-15T12:00:00.000Z');
    expect(computeOverdueDays(due, new Date('2026-06-15T11:59:59.999Z'))).toBe(0);
    expect(computeOverdueDays(due, due)).toBe(0);
    expect(computeOverdueDays(due, new Date('2026-06-15T12:00:00.001Z'))).toBe(1);
    expect(computeOverdueDays(due, new Date('2026-06-16T12:00:00.000Z'))).toBe(1);
    expect(computeOverdueDays(due, new Date('2026-06-16T12:00:00.001Z'))).toBe(2);
    expect(computeOverdueDays(due, addDays(due, 7))).toBe(7);
  });

  it('formats UTC YYYY-MM-DD dates and adds days accurately', () => {
    const base = new Date('2026-01-29T23:30:00.000Z');
    expect(formatDateYmd(base)).toBe('2026-01-29');
    expect(formatDateYmd(addDays(base, 3))).toBe('2026-02-01');
  });

  it('enforces frozen state machine transition invariants', () => {
    // Staff cannot manually mutate CHECKED_OUT, RESERVED_HOLD, or RETIRED copies
    expect(STAFF_MANUAL_COPY_TRANSITIONS.CHECKED_OUT).toEqual([]);
    expect(STAFF_MANUAL_COPY_TRANSITIONS.RESERVED_HOLD).toEqual([]);
    expect(STAFF_MANUAL_COPY_TRANSITIONS.RETIRED).toEqual([]);
    expect(STAFF_MANUAL_COPY_TRANSITIONS.AVAILABLE).toEqual(['MAINTENANCE', 'RETIRED']);
    expect(STAFF_MANUAL_COPY_TRANSITIONS.MAINTENANCE).toEqual(['AVAILABLE', 'RETIRED']);
    expect(STAFF_MANUAL_COPY_TRANSITIONS.LOST).toEqual(['AVAILABLE', 'RETIRED']);

    // Domain copy transitions: RETIRED is terminal
    expect(COPY_STATUS_TRANSITIONS.RETIRED).toEqual([]);
    expect(COPY_STATUS_TRANSITIONS.CHECKED_OUT).toContain('LOST');

    // Reservation transitions: FULFILLED, EXPIRED, CANCELLED are terminal
    expect(RESERVATION_STATUS_TRANSITIONS.QUEUED).toEqual(['READY_FOR_PICKUP', 'CANCELLED']);
    expect(RESERVATION_STATUS_TRANSITIONS.READY_FOR_PICKUP).toEqual([
      'FULFILLED',
      'EXPIRED',
      'CANCELLED',
    ]);
    expect(RESERVATION_STATUS_TRANSITIONS.FULFILLED).toEqual([]);
    expect(RESERVATION_STATUS_TRANSITIONS.EXPIRED).toEqual([]);
    expect(RESERVATION_STATUS_TRANSITIONS.CANCELLED).toEqual([]);
  });

  it('rejects non-http(s) URLs in SafeHttpUrlSchema to prevent XSS protocols', () => {
    expect(SafeHttpUrlSchema.safeParse('https://cdn.example.com/cover.jpg').success).toBe(true);
    expect(SafeHttpUrlSchema.safeParse('http://example.com/cover.png').success).toBe(true);
    expect(SafeHttpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(SafeHttpUrlSchema.safeParse('data:text/html,<script>alert(1)</script>').success).toBe(
      false,
    );
    expect(SafeHttpUrlSchema.safeParse('ftp://files.example.com/cover.jpg').success).toBe(false);
  });

  it('rejects default, short, or identical JWT secrets when NODE_ENV=production', () => {
    expect(EnvSchema.safeParse({ NODE_ENV: 'production' }).success).toBe(false);
    expect(
      EnvSchema.safeParse({
        NODE_ENV: 'production',
        JWT_SECRET: 'short-secret-123456',
        JWT_REFRESH_SECRET: 'another-valid-production-secret-32chars-long',
      }).success,
    ).toBe(false);
    expect(
      EnvSchema.safeParse({
        NODE_ENV: 'production',
        JWT_SECRET: 'identical-production-secret-that-is-32chars-long',
        JWT_REFRESH_SECRET: 'identical-production-secret-that-is-32chars-long',
      }).success,
    ).toBe(false);
    expect(
      EnvSchema.safeParse({
        NODE_ENV: 'production',
        JWT_SECRET: 'prod-access-secret-distinct-at-least-32-chars-ok',
        JWT_REFRESH_SECRET: 'prod-refresh-secret-distinct-at-least-32-chars-ok',
      }).success,
    ).toBe(true);
  });
});

describe('Unit — 5-Point Eligibility Engine & Live Queue Rank', () => {
  let ctx: TestContext;
  let defaultPolicy: LibraryPolicy;

  beforeAll(async () => {
    ctx = await createIsolatedTestApp('unit-domain', { seed: true });
    defaultPolicy = await ctx.app.prisma.libraryPolicy.findUniqueOrThrow({
      where: { id: 'default' },
    });
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('evaluates all 5 eligibility checks cleanly for an eligible member', async () => {
    const snap = await evaluateBorrowerEligibility(
      ctx.app.prisma,
      { id: 'user-charlie', status: 'ACTIVE' },
      defaultPolicy,
      'book-02',
    );
    expect(snap.eligibility.eligible).toBe(true);
    expect(snap.eligibility.checks).toHaveLength(5);
    expect(snap.eligibility.checks.every((c) => c.passed)).toBe(true);
    expect(snap.hasDuplicateBookLoan).toBe(false);
  });

  it('rejects FROZEN and SUSPENDED accounts with exact 403 error codes', async () => {
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-charlie', status: 'FROZEN' },
        defaultPolicy,
        'book-02',
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'ACCOUNT_FROZEN' });

    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-charlie', status: 'SUSPENDED' },
        defaultPolicy,
        'book-02',
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'ACCOUNT_SUSPENDED' });
  });

  it('rejects MAX_LOANS_REACHED, UNPAID_FINES_EXCEEDED, OVERDUE_LOANS_EXIST, and DUPLICATE_BOOK_LOAN', async () => {
    // Alice has 2 active loans (book-01, book-30) -> duplicate book-01 blocked
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-alice', status: 'ACTIVE' },
        defaultPolicy,
        'book-01',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'DUPLICATE_BOOK_LOAN' });

    // Lower maxConcurrentLoans to 2 -> Alice (2 active) hits MAX_LOANS_REACHED
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-alice', status: 'ACTIVE' },
        { ...defaultPolicy, maxConcurrentLoans: 2 },
        'book-02',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'MAX_LOANS_REACHED' });

    // Bob has $3.00 (300c) unpaid fine and 1 overdue loan
    // Exact boundary: maxUnpaidFineCents === 300 passes fine check, hits OVERDUE_LOANS_EXIST
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-bob', status: 'ACTIVE' },
        { ...defaultPolicy, maxUnpaidFineCents: 300, blockLoanOnOverdue: true },
        'book-02',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'OVERDUE_LOANS_EXIST' });

    // Strictly over threshold: maxUnpaidFineCents === 299 hits UNPAID_FINES_EXCEEDED
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-bob', status: 'ACTIVE' },
        { ...defaultPolicy, maxUnpaidFineCents: 299, blockLoanOnOverdue: false },
        'book-02',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'UNPAID_FINES_EXCEEDED' });

    // With blockLoanOnOverdue=false and fine threshold >= 300, Bob passes eligibility
    await expect(
      assertBorrowerEligible(
        ctx.app.prisma,
        { id: 'user-bob', status: 'ACTIVE' },
        { ...defaultPolicy, maxUnpaidFineCents: 300, blockLoanOnOverdue: false },
        'book-02',
      ),
    ).resolves.toBeUndefined();
  });

  it('computes live 1-based queue ranks accurately when earlier reservations are cancelled', async () => {
    const aliceRes = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: 'res-alice-sapiens' },
    });
    const charlieRes = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: 'res-charlie-sapiens' },
    });

    expect(await computeLiveQueuePosition(ctx.app.prisma, aliceRes)).toBe(1);
    expect(await computeLiveQueuePosition(ctx.app.prisma, charlieRes)).toBe(2);

    const mapBefore = await computeLiveQueuePositionMap(ctx.app.prisma, [aliceRes, charlieRes]);
    expect(mapBefore.get(aliceRes.id)).toBe(1);
    expect(mapBefore.get(charlieRes.id)).toBe(2);

    // Cancel Alice's queued reservation directly in DB -> Charlie's stored queuePosition is still 2,
    // but live rank MUST recompute to 1!
    await ctx.app.prisma.reservation.update({
      where: { id: aliceRes.id },
      data: { status: 'CANCELLED' },
    });

    expect(await computeLiveQueuePosition(ctx.app.prisma, charlieRes)).toBe(1);
    const mapAfter = await computeLiveQueuePositionMap(ctx.app.prisma, [charlieRes]);
    expect(mapAfter.get(charlieRes.id)).toBe(1);

    // Confirm AppError helper factory shapes
    const err = AppError.conflict('CONCURRENCY_CONFLICT', 'Race');
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('CONCURRENCY_CONFLICT');
  });
});
