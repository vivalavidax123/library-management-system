import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AuthSession,
  createIsolatedTestApp,
  loginAs,
  registerMember,
  type TestContext,
} from '../helpers/test-harness.js';

describe('Concurrency Stress Suite — OCC & Guarded Atomic Transitions', () => {
  let ctx: TestContext;
  let librarian: AuthSession;
  let admin: AuthSession;

  beforeAll(async () => {
    ctx = await createIsolatedTestApp('concurrency-races', { seed: true });
    librarian = await loginAs(ctx.app, 'librarian@library.local', 'Librarian123!');
    admin = await loginAs(ctx.app, 'admin@library.local', 'Admin123!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('Race 1a: 10-way concurrent checkout by bookId on 1-copy book-03 -> strictly 1 x 201 and 9 x 409', async () => {
    const racers: AuthSession[] = [];
    for (let i = 0; i < 10; i += 1) {
      racers.push(await registerMember(ctx.app, `race1a-${i}@reader.local`, `Racer 1A-${i}`));
    }

    const responses = await Promise.all(
      racers.map((r) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/checkout',
          headers: { authorization: `Bearer ${r.accessToken}` },
          payload: { bookId: 'book-03' },
        }),
      ),
    );

    const wins = responses.filter((r) => r.statusCode === 201);
    const conflicts = responses.filter((r) => r.statusCode === 409);

    expect(wins).toHaveLength(1);
    expect(conflicts).toHaveLength(9);
    for (const c of conflicts) {
      expect(['COPY_NOT_AVAILABLE', 'CONCURRENCY_CONFLICT']).toContain(c.json().error.code);
    }

    const activeLoansOnBook03 = await ctx.app.prisma.loan.count({
      where: { copy: { bookId: 'book-03' }, status: { in: ['ACTIVE', 'OVERDUE'] } },
    });
    expect(activeLoansOnBook03).toBe(1);

    const copy = await ctx.app.prisma.bookCopy.findUniqueOrThrow({ where: { barcode: 'BC-0008' } });
    expect(copy.status).toBe('CHECKED_OUT');
    expect(copy.version).toBe(2);
  });

  it('Race 1b: 10-way concurrent checkout by explicit barcode BC-0035 (book-12) -> strictly 1 x 201 and 9 x 409', async () => {
    const racers: AuthSession[] = [];
    for (let i = 0; i < 10; i += 1) {
      racers.push(await registerMember(ctx.app, `race1b-${i}@reader.local`, `Racer 1B-${i}`));
    }

    const responses = await Promise.all(
      racers.map((r) =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/checkout',
          headers: { authorization: `Bearer ${r.accessToken}` },
          payload: { barcode: 'BC-0035' },
        }),
      ),
    );

    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.statusCode === 409)).toHaveLength(9);

    const activeLoans = await ctx.app.prisma.loan.count({
      where: { copy: { barcode: 'BC-0035' }, status: { in: ['ACTIVE', 'OVERDUE'] } },
    });
    expect(activeLoans).toBe(1);
  });

  it('Race 2: same user fires 5 concurrent checkouts for multi-copy book-02 -> strictly 1 loan (DUPLICATE_BOOK_LOAN)', async () => {
    const singleUser = await registerMember(ctx.app, 'dup-racer@reader.local', 'Dup Racer');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/checkout',
          headers: { authorization: `Bearer ${singleUser.accessToken}` },
          payload: { bookId: 'book-02' },
        }),
      ),
    );

    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    const conflicts = responses.filter((r) => r.statusCode === 409);
    expect(conflicts).toHaveLength(4);
    for (const c of conflicts) {
      expect(['DUPLICATE_BOOK_LOAN', 'CONCURRENCY_CONFLICT']).toContain(c.json().error.code);
    }

    const userLoansOnBook02 = await ctx.app.prisma.loan.count({
      where: { userId: singleUser.user.id, copy: { bookId: 'book-02' }, status: 'ACTIVE' },
    });
    expect(userLoansOnBook02).toBe(1);
  });

  it('Race 3: 5 concurrent returns of the same overdue loan -> strictly 1 x 200, 4 x 409, and strictly 1 overdue Fine', async () => {
    // Create an overdue loan on book-04 for clean verification
    const borrower = await registerMember(ctx.app, 'overdue-racer@reader.local', 'Overdue Racer');
    const checkout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${borrower.accessToken}` },
      payload: { bookId: 'book-04' },
    });
    expect(checkout.statusCode).toBe(201);
    const loanId = checkout.json().loan.id as string;

    // Force dueAt 4 days into the past
    await ctx.app.prisma.loan.update({
      where: { id: loanId },
      data: { status: 'OVERDUE', dueAt: new Date(Date.now() - 4 * 24 * 60 * 60 * 1000) },
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/return',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
          payload: { loanId },
        }),
      ),
    );

    const wins = responses.filter((r) => r.statusCode === 200);
    const conflicts = responses.filter((r) => r.statusCode === 409);

    expect(wins).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    for (const c of conflicts) {
      expect(['LOAN_ALREADY_RETURNED', 'CONCURRENCY_CONFLICT']).toContain(c.json().error.code);
    }

    // Crucially: strictly 1 Fine row created — ZERO duplicate fines!
    const fines = await ctx.app.prisma.fine.findMany({ where: { loanId } });
    expect(fines).toHaveLength(1);
    expect(fines[0].amountCents).toBeGreaterThanOrEqual(200);
  });

  it('Race 4: concurrent returns of TWO copies of book-09 (Alice #1 & Charlie #2 queued) -> zero double-assign or stranded holds', async () => {
    // book-09 has 2 CHECKED_OUT copies: BC-0026 (loan-bob-overdue-01) and BC-0027 (loan-librarian-active-01)
    // and 2 QUEUED reservations: res-alice-sapiens (#1) and res-charlie-sapiens (#2)
    const [ret1, ret2] = await Promise.all([
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/circulation/return',
        headers: { authorization: `Bearer ${librarian.accessToken}` },
        payload: { loanId: 'loan-bob-overdue-01' },
      }),
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/circulation/return',
        headers: { authorization: `Bearer ${admin.accessToken}` },
        payload: { loanId: 'loan-librarian-active-01' },
      }),
    ]);

    expect(ret1.statusCode).toBe(200);
    expect(ret2.statusCode).toBe(200);

    const assigned1 = ret1.json().assignedReservation;
    const assigned2 = ret2.json().assignedReservation;
    expect(assigned1).not.toBeNull();
    expect(assigned2).not.toBeNull();
    // Both reservations must be distinct (never both assigned to Alice!)
    expect(new Set([assigned1.id, assigned2.id])).toEqual(
      new Set(['res-alice-sapiens', 'res-charlie-sapiens']),
    );

    // Verify DB state: both reservations READY_FOR_PICKUP with distinct assignedCopyIds, both copies RESERVED_HOLD
    const reservations = await ctx.app.prisma.reservation.findMany({
      where: { bookId: 'book-09' },
    });
    expect(reservations.every((r) => r.status === 'READY_FOR_PICKUP')).toBe(true);
    const assignedCopyIds = reservations.map((r) => r.assignedCopyId);
    expect(new Set(assignedCopyIds).size).toBe(2);

    const copies = await ctx.app.prisma.bookCopy.findMany({ where: { bookId: 'book-09' } });
    expect(copies.every((c) => c.status === 'RESERVED_HOLD')).toBe(true);
  });

  it('Race 5: 5 concurrent fine payments & pay-vs-waive race -> strictly 1 settlement', async () => {
    const bob = await loginAs(ctx.app, 'bob@reader.local', 'Reader123!');

    // 5 concurrent pay attempts on fine-bob-unpaid-01
    const payResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/fines/fine-bob-unpaid-01/pay',
          headers: { authorization: `Bearer ${bob.accessToken}` },
        }),
      ),
    );
    expect(payResponses.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(payResponses.filter((r) => r.statusCode === 409)).toHaveLength(4);

    // Pay vs Waive race on a fresh fine
    const freshFine = await ctx.app.prisma.fine.create({
      data: {
        userId: bob.user.id,
        loanId: 'loan-bob-returned-01',
        amountCents: 150,
        reason: 'DAMAGED_BOOK',
        status: 'UNPAID',
      },
    });

    const [payRes, waiveRes] = await Promise.all([
      ctx.app.inject({
        method: 'POST',
        url: `/api/v1/fines/${freshFine.id}/pay`,
        headers: { authorization: `Bearer ${bob.accessToken}` },
      }),
      ctx.app.inject({
        method: 'POST',
        url: `/api/v1/fines/${freshFine.id}/waive`,
        headers: { authorization: `Bearer ${librarian.accessToken}` },
        payload: { reason: 'Simultaneous staff waiver' },
      }),
    ]);

    const statusCodes = [payRes.statusCode, waiveRes.statusCode].sort();
    expect(statusCodes).toEqual([200, 409]);

    const finalFine = await ctx.app.prisma.fine.findUniqueOrThrow({ where: { id: freshFine.id } });
    expect(['PAID', 'WAIVED']).toContain(finalFine.status);
  });

  it('Race 6: 5 concurrent duplicate reservation creations by same user -> strictly 1 x 201 and 4 x 409', async () => {
    const waiter = await registerMember(ctx.app, 'wait-racer@reader.local', 'Wait Racer');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/v1/reservations',
          headers: { authorization: `Bearer ${waiter.accessToken}` },
          payload: { bookId: 'book-30' },
        }),
      ),
    );

    expect(responses.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.statusCode === 409)).toHaveLength(4);

    const count = await ctx.app.prisma.reservation.count({
      where: { userId: waiter.user.id, bookId: 'book-30', status: 'QUEUED' },
    });
    expect(count).toBe(1);
  });

  it('Race 7: concurrent fulfill vs cancel on a READY_FOR_PICKUP hold -> strictly 1 succeeds and state stays consistent', async () => {
    // Charlie has READY_FOR_PICKUP on res-charlie-sapiens (from Race 4)
    const charlie = await loginAs(ctx.app, 'charlie@reader.local', 'Reader123!');

    const [fulfillRes, cancelRes] = await Promise.all([
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/reservations/res-charlie-sapiens/fulfill',
        headers: { authorization: `Bearer ${librarian.accessToken}` },
      }),
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/reservations/res-charlie-sapiens/cancel',
        headers: { authorization: `Bearer ${charlie.accessToken}` },
      }),
    ]);

    const codes = [fulfillRes.statusCode, cancelRes.statusCode].sort();
    expect(codes).toEqual([200, 409]);

    const finalRes = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: 'res-charlie-sapiens' },
    });
    const assignedCopy = await ctx.app.prisma.bookCopy.findUniqueOrThrow({
      where: { id: finalRes.assignedCopyId! },
    });

    if (finalRes.status === 'FULFILLED') {
      expect(assignedCopy.status).toBe('CHECKED_OUT');
      const activeLoan = await ctx.app.prisma.loan.findFirst({
        where: { userId: charlie.user.id, copyId: assignedCopy.id, status: 'ACTIVE' },
      });
      expect(activeLoan).not.toBeNull();
    } else {
      expect(finalRes.status).toBe('CANCELLED');
      expect(assignedCopy.status).toBe('AVAILABLE');
      const activeLoan = await ctx.app.prisma.loan.findFirst({
        where: { userId: charlie.user.id, copyId: assignedCopy.id, status: 'ACTIVE' },
      });
      expect(activeLoan).toBeNull();
    }
  });
});
