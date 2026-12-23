import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const API_ROOT = path.resolve(__dirname, '..');
const TEST_DB_NAME = 'test-smoke.db';
const TEST_DB_PATH = path.resolve(API_ROOT, 'prisma', TEST_DB_NAME);
const TEST_DB_URL = `file:./${TEST_DB_NAME}?connection_limit=1`;

function cleanupTestDb(): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = `${TEST_DB_PATH}${suffix}`;
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  }
}

async function loginAs(
  app: FastifyInstance,
  email: string,
  password: string,
): Promise<{ accessToken: string; refreshCookie: string; user: Record<string, unknown> }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  const setCookie = res.headers['set-cookie'];
  const cookieStr = Array.isArray(setCookie) ? setCookie[0] : (setCookie ?? '');
  const refreshCookie = cookieStr.split(';')[0] ?? '';
  return {
    accessToken: body.accessToken as string,
    refreshCookie,
    user: body.user as Record<string, unknown>,
  };
}

describe('Athenaeum LMS API v1 — End-to-End Smoke & Domain Invariants', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let librarianToken: string;
  let aliceToken: string;
  let bobToken: string;
  let charlieToken: string;

  beforeAll(async () => {
    cleanupTestDb();

    const envVars = {
      ...process.env,
      DATABASE_URL: TEST_DB_URL,
      NODE_ENV: 'test',
    };

    execSync('npx prisma db push --force-reset --skip-generate', {
      cwd: API_ROOT,
      env: envVars,
      stdio: 'pipe',
    });

    execSync('npx tsx prisma/seed.ts', {
      cwd: API_ROOT,
      env: envVars,
      stdio: 'pipe',
    });

    app = await buildApp({
      env: {
        DATABASE_URL: TEST_DB_URL,
        NODE_ENV: 'test',
      },
      logger: false,
    });
    await app.ready();

    adminToken = (await loginAs(app, 'admin@library.local', 'Admin123!')).accessToken;
    librarianToken = (await loginAs(app, 'librarian@library.local', 'Librarian123!')).accessToken;
    aliceToken = (await loginAs(app, 'alice@reader.local', 'Reader123!')).accessToken;
    bobToken = (await loginAs(app, 'bob@reader.local', 'Reader123!')).accessToken;
    charlieToken = (await loginAs(app, 'charlie@reader.local', 'Reader123!')).accessToken;
  });

  afterAll(async () => {
    await app.close();
    cleanupTestDb();
  });

  it('serves health check and OpenAPI JSON spec', async () => {
    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({
      status: 'ok',
      database: 'up',
    });

    const docs = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(docs.statusCode).toBe(200);
    expect(docs.json().openapi).toMatch(/^3\./);
  });

  it('handles register, login, me, refresh, and logout session revocation', async () => {
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'alice@reader.local', password: 'WrongPassword!' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().error.code).toBe('INVALID_CREDENTIALS');

    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'dana@reader.local',
        password: 'Password123!',
        fullName: 'Dana Sterling',
      },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    expect(regBody.user.role).toBe('MEMBER');
    expect(regBody.user.cardNumber).toMatch(/^MEM-\d{4}$/);

    const rawCookie = reg.headers['set-cookie'];
    const cookieHeader = (Array.isArray(rawCookie) ? rawCookie[0] : (rawCookie ?? '')).split(';')[0];

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${regBody.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe('dana@reader.local');

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: cookieHeader },
    });
    expect(refreshed.statusCode).toBe(200);
    const refreshedToken = refreshed.json().accessToken as string;
    expect(refreshedToken).toBeTruthy();

    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { authorization: `Bearer ${refreshedToken}` },
    });
    expect(logout.statusCode).toBe(200);
    expect(logout.json()).toEqual({ success: true });

    // Both old access token and old refresh cookie are immediately revoked via tokenVersion bump
    const afterLogoutMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${refreshedToken}` },
    });
    expect(afterLogoutMe.statusCode).toBe(401);
    expect(afterLogoutMe.json().error.code).toBe('TOKEN_INVALID');

    const afterLogoutRefresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: cookieHeader },
    });
    expect(afterLogoutRefresh.statusCode).toBe(401);
    expect(afterLogoutRefresh.json().error.code).toBe('TOKEN_INVALID');
  });

  it('supports categories, catalog search/detail, CRUD, and safe delete rules', async () => {
    const cats = await app.inject({ method: 'GET', url: '/api/v1/categories' });
    expect(cats.statusCode).toBe(200);
    expect(cats.json().items.length).toBe(8);

    const memberCreateCat = await app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { name: 'Poetry', code: 'POE', description: 'Poems' },
    });
    expect(memberCreateCat.statusCode).toBe(403);

    const staffCreateCat = await app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { name: 'Poetry', code: 'POE', description: 'Selected poetry collections' },
    });
    expect(staffCreateCat.statusCode).toBe(201);
    const newCatId = staffCreateCat.json().id as string;

    const search = await app.inject({
      method: 'GET',
      url: '/api/v1/books?q=Kleppmann&availableOnly=true&sort=popular',
    });
    expect(search.statusCode).toBe(200);
    expect(search.json().items.length).toBe(1);
    expect(search.json().items[0].id).toBe('book-01');

    const detailAnon = await app.inject({ method: 'GET', url: '/api/v1/books/book-01' });
    expect(detailAnon.statusCode).toBe(200);
    expect(detailAnon.json().userContext).toBeUndefined();

    const detailAlice = await app.inject({
      method: 'GET',
      url: '/api/v1/books/book-01',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(detailAlice.statusCode).toBe(200);
    expect(detailAlice.json().userContext).toMatchObject({
      isFavorited: true,
      activeLoanId: 'loan-alice-active-01',
    });

    // Safe delete checks: active loans -> BOOK_HAS_ACTIVE_LOANS; past loans -> BOOK_HAS_LOAN_HISTORY
    const delActive = await app.inject({
      method: 'DELETE',
      url: '/api/v1/books/book-01',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(delActive.statusCode).toBe(409);
    expect(delActive.json().error.code).toBe('BOOK_HAS_ACTIVE_LOANS');

    const delHistory = await app.inject({
      method: 'DELETE',
      url: '/api/v1/books/book-04',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(delHistory.statusCode).toBe(409);
    expect(delHistory.json().error.code).toBe('BOOK_HAS_LOAN_HISTORY');

    // Create, update, and delete fresh book cleanly
    const createdBook = await app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: {
        isbn: '978-9-9999-0001-1',
        title: 'The Waste Land',
        author: 'T. S. Eliot',
        publisher: 'Faber',
        publishYear: 1922,
        callNumber: 'PS3509.L43 W3',
        categoryId: newCatId,
        summary: 'Modernist landmark poem.',
        locationShelf: 'P1-01',
        initialCopyCount: 2,
      },
    });
    expect(createdBook.statusCode).toBe(201);
    const createdBookId = createdBook.json().id as string;
    expect(createdBook.json().copies.length).toBe(2);

    const updatedBook = await app.inject({
      method: 'PATCH',
      url: `/api/v1/books/${createdBookId}`,
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { locationShelf: 'P1-02' },
    });
    expect(updatedBook.statusCode).toBe(200);
    expect(updatedBook.json().locationShelf).toBe('P1-02');

    const deletedBook = await app.inject({
      method: 'DELETE',
      url: `/api/v1/books/${createdBookId}`,
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(deletedBook.statusCode).toBe(200);
    expect(deletedBook.json()).toEqual({ deleted: true, id: createdBookId });
  });

  it('prevents double-borrowing under 10 concurrent checkouts on the last available copy', async () => {
    // Register 10 clean members to race for book-03 (exactly 1 AVAILABLE copy: BC-0008)
    const tokens: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const reg = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: {
          email: `racer${i}@reader.local`,
          password: 'Password123!',
          fullName: `Racer ${i}`,
        },
      });
      expect(reg.statusCode).toBe(201);
      tokens.push(reg.json().accessToken as string);
    }

    const responses = await Promise.all(
      tokens.map((token) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/circulation/checkout',
          headers: { authorization: `Bearer ${token}` },
          payload: { bookId: 'book-03' },
        }),
      ),
    );

    const successes = responses.filter((r) => r.statusCode === 201);
    const conflicts = responses.filter((r) => r.statusCode === 409);

    expect(successes.length).toBe(1);
    expect(conflicts.length).toBe(9);
    for (const c of conflicts) {
      expect(['COPY_NOT_AVAILABLE', 'CONCURRENCY_CONFLICT']).toContain(c.json().error.code);
    }
  });

  it('enforces circulation rules, hold allocation rollover, fulfill, and copy restore', async () => {
    // MEMBER passing someone else's memberCardNumber -> 403 FORBIDDEN
    const badProxy = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${aliceToken}` },
      payload: { bookId: 'book-02', memberCardNumber: 'MEM-1003' },
    });
    expect(badProxy.statusCode).toBe(403);
    expect(badProxy.json().error.code).toBe('FORBIDDEN');

    // Overdue borrower (Bob) blocked from checkout
    const bobCheckout = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${bobToken}` },
      payload: { bookId: 'book-02' },
    });
    expect(bobCheckout.statusCode).toBe(409);
    expect(bobCheckout.json().error.code).toBe('OVERDUE_LOANS_EXIST');

    // Renew Alice's active loan on book-01 (no queued reservations)
    const renewOk = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-alice-active-01/renew',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(renewOk.statusCode).toBe(200);
    expect(renewOk.json().loan.renewalCount).toBe(1);

    // Renew Bob's overdue loan blocked
    const renewOverdue = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-bob-overdue-01/renew',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect(renewOverdue.statusCode).toBe(409);
    expect(renewOverdue.json().error.code).toBe('RENEWAL_BLOCKED_OVERDUE');

    // Return Bob's overdue loan on book-09 (BC-0026) -> assesses fine & allocates hold to Alice (#1)!
    const returnRes = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/return',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { loanId: 'loan-bob-overdue-01' },
    });
    expect(returnRes.statusCode).toBe(200);
    const returnBody = returnRes.json();
    expect(returnBody.fine).not.toBeNull();
    expect(returnBody.fine.reason).toBe('OVERDUE');
    expect(returnBody.copy.status).toBe('RESERVED_HOLD');
    expect(returnBody.assignedReservation.id).toBe('res-alice-sapiens');

    // Duplicate return -> 409 LOAN_ALREADY_RETURNED
    const dupReturn = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/return',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { loanId: 'loan-bob-overdue-01' },
    });
    expect(dupReturn.statusCode).toBe(409);
    expect(dupReturn.json().error.code).toBe('LOAN_ALREADY_RETURNED');

    // Alice cancels READY_FOR_PICKUP reservation -> copy rolls over to Charlie (#2)!
    const cancelAliceHold = await app.inject({
      method: 'POST',
      url: '/api/v1/reservations/res-alice-sapiens/cancel',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(cancelAliceHold.statusCode).toBe(200);
    expect(cancelAliceHold.json().reservation.status).toBe('CANCELLED');

    const charlieResList = await app.inject({
      method: 'GET',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${charlieToken}` },
    });
    expect(charlieResList.statusCode).toBe(200);
    const charlieHold = charlieResList.json().items.find(
      (r: { id: string }) => r.id === 'res-charlie-sapiens',
    );
    expect(charlieHold.status).toBe('READY_FOR_PICKUP');
    expect(charlieHold.assignedCopy.barcode).toBe('BC-0026');

    // Staff fulfills Charlie's hold -> creates active Loan atomically
    const fulfill = await app.inject({
      method: 'POST',
      url: '/api/v1/reservations/res-charlie-sapiens/fulfill',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(fulfill.statusCode).toBe(200);
    expect(fulfill.json().reservation.status).toBe('FULFILLED');
    expect(fulfill.json().loan.copy.barcode).toBe('BC-0026');

    // New reservation on book-30 (0 available, 2 checked out) + adding a new copy auto-allocates hold!
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${charlieToken}` },
      payload: { bookId: 'book-30' },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().reservation.queuePosition).toBe(1);

    const addCopy = await app.inject({
      method: 'POST',
      url: '/api/v1/books/book-30/copies',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { count: 1, condition: 'NEW' },
    });
    expect(addCopy.statusCode).toBe(201);
    expect(addCopy.json().items[0].status).toBe('RESERVED_HOLD');

    // Sweep endpoint runs cleanly
    const sweep = await app.inject({
      method: 'POST',
      url: '/api/v1/reservations/sweep-expired',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(sweep.statusCode).toBe(200);
    expect(sweep.json()).toHaveProperty('expiredReservationsCount');
  });

  it('enforces fines, notifications, favorites, FROZEN vs SUSPENDED semantics, and admin endpoints', async () => {
    // Librarian cannot modify ADMIN status
    const libModifyAdmin = await app.inject({
      method: 'PATCH',
      url: '/api/v1/members/user-admin/status',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { status: 'FROZEN', reason: 'Not allowed' },
    });
    expect(libModifyAdmin.statusCode).toBe(403);

    // Freeze Bob: allowed to read & pay fines, blocked from checkout/reserve
    const freezeBob = await app.inject({
      method: 'PATCH',
      url: '/api/v1/members/user-bob/status',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { status: 'FROZEN', reason: 'Account review' },
    });
    expect(freezeBob.statusCode).toBe(200);
    expect(freezeBob.json().user.status).toBe('FROZEN');

    const frozenCheckout = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${bobToken}` },
      payload: { bookId: 'book-02' },
    });
    expect(frozenCheckout.statusCode).toBe(403);
    expect(frozenCheckout.json().error.code).toBe('ACCOUNT_FROZEN');

    // Frozen member CAN pay own fine
    const payFine = await app.inject({
      method: 'POST',
      url: '/api/v1/fines/fine-bob-unpaid-01/pay',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect(payFine.statusCode).toBe(200);
    expect(payFine.json().fine.status).toBe('PAID');

    // Double pay -> 409 FINE_ALREADY_SETTLED
    const dupPay = await app.inject({
      method: 'POST',
      url: '/api/v1/fines/fine-bob-unpaid-01/pay',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect(dupPay.statusCode).toBe(409);
    expect(dupPay.json().error.code).toBe('FINE_ALREADY_SETTLED');

    // Suspend Bob -> bumps tokenVersion and immediately blocks existing token
    const suspendBob = await app.inject({
      method: 'PATCH',
      url: '/api/v1/members/user-bob/status',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'SUSPENDED', reason: 'Suspended for test' },
    });
    expect(suspendBob.statusCode).toBe(200);

    const bobMeAfterSuspend = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${bobToken}` },
    });
    expect([401, 403]).toContain(bobMeAfterSuspend.statusCode);

    const bobLoginAfterSuspend = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'bob@reader.local', password: 'Reader123!' },
    });
    expect(bobLoginAfterSuspend.statusCode).toBe(403);
    expect(bobLoginAfterSuspend.json().error.code).toBe('ACCOUNT_SUSPENDED');

    // Notifications & Favorites
    const notifs = await app.inject({
      method: 'GET',
      url: '/api/v1/notifications',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(notifs.statusCode).toBe(200);
    expect(notifs.json().unreadCount).toBeGreaterThan(0);

    const readAll = await app.inject({
      method: 'POST',
      url: '/api/v1/notifications/read-all',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(readAll.statusCode).toBe(200);

    const favAdd = await app.inject({
      method: 'POST',
      url: '/api/v1/favorites/book-02',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(favAdd.statusCode).toBe(201);
    expect(favAdd.json()).toEqual({ bookId: 'book-02', isFavorited: true });

    const favList = await app.inject({
      method: 'GET',
      url: '/api/v1/favorites',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(favList.statusCode).toBe(200);
    expect(favList.json().items.some((f: { bookId: string }) => f.bookId === 'book-02')).toBe(true);

    // Admin policy, analytics, audit logs, staff creation
    const memberReadPolicy = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/policy',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(memberReadPolicy.statusCode).toBe(200);

    const libUpdatePolicy = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/policy',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { maxConcurrentLoans: 6 },
    });
    expect(libUpdatePolicy.statusCode).toBe(403);

    const adminUpdatePolicy = await app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/policy',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { maxConcurrentLoans: 6 },
    });
    expect(adminUpdatePolicy.statusCode).toBe(200);
    expect(adminUpdatePolicy.json().policy.maxConcurrentLoans).toBe(6);

    const analytics = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(analytics.statusCode).toBe(200);
    expect(analytics.json().kpis.totalBooks).toBe(32);
    expect(analytics.json().circulationTrend.length).toBe(30);

    const auditLogs = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(auditLogs.statusCode).toBe(200);
    expect(auditLogs.json().items.length).toBeGreaterThan(0);

    const newStaff = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        email: 'new.librarian@library.local',
        password: 'Password123!',
        fullName: 'Nora Staff',
        role: 'LIBRARIAN',
      },
    });
    expect(newStaff.statusCode).toBe(201);
    expect(newStaff.json().user.cardNumber).toMatch(/^LIB-\d{4}$/);
  });

  it('verifies report-lost, fine waive, copy restore hold allocation, and members list/detail', async () => {
    // Members list & detail with 5-point eligibility
    const membersList = await app.inject({
      method: 'GET',
      url: '/api/v1/members?q=MEM-1001',
      headers: { authorization: `Bearer ${librarianToken}` },
    });
    expect(membersList.statusCode).toBe(200);
    expect(membersList.json().items.length).toBe(1);
    expect(membersList.json().items[0].id).toBe('user-alice');

    const memberDetail = await app.inject({
      method: 'GET',
      url: '/api/v1/members/user-alice',
      headers: { authorization: `Bearer ${aliceToken}` },
    });
    expect(memberDetail.statusCode).toBe(200);
    expect(memberDetail.json().eligibility.checks.length).toBeGreaterThanOrEqual(4);

    // Report Alice's loan on book-01 as lost -> copy LOST, loan LOST, LOST_BOOK fine created
    const reportLost = await app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-alice-active-01/report-lost',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { replacementFineCents: 4500, notes: 'Lost during commute' },
    });
    expect(reportLost.statusCode).toBe(200);
    expect(reportLost.json().loan.status).toBe('LOST');
    expect(reportLost.json().copy.status).toBe('LOST');
    expect(reportLost.json().fine.reason).toBe('LOST_BOOK');
    expect(reportLost.json().fine.amountCents).toBe(4500);

    const lostFineId = reportLost.json().fine.id as string;
    const lostCopyId = reportLost.json().copy.id as string;

    // Staff waives the lost-book fine
    const waiveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/fines/${lostFineId}/waive`,
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { reason: 'Book was later recovered undamaged' },
    });
    expect(waiveRes.statusCode).toBe(200);
    expect(waiveRes.json().fine.status).toBe('WAIVED');
    expect(waiveRes.json().fine.waiveReason).toBe('Book was later recovered undamaged');

    // Restore LOST copy -> AVAILABLE via PATCH /copies/:copyId
    const restoreCopy = await app.inject({
      method: 'PATCH',
      url: `/api/v1/copies/${lostCopyId}`,
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { status: 'AVAILABLE', condition: 'GOOD', notes: 'Recovered from lost & found' },
    });
    expect(restoreCopy.statusCode).toBe(200);
    expect(restoreCopy.json().status).toBe('AVAILABLE');

    // Invalid manual mutation on CHECKED_OUT copy -> 409 INVALID_STATUS_TRANSITION
    const invalidCopyPatch = await app.inject({
      method: 'PATCH',
      url: '/api/v1/copies/copy-0081',
      headers: { authorization: `Bearer ${librarianToken}` },
      payload: { status: 'MAINTENANCE' },
    });
    expect(invalidCopyPatch.statusCode).toBe(409);
    expect(invalidCopyPatch.json().error.code).toBe('INVALID_STATUS_TRANSITION');
  });
});
