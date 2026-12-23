import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AuthSession,
  createIsolatedTestApp,
  loginAs,
  registerMember,
  type TestContext,
} from '../helpers/test-harness.js';

describe('Integration — Auth, Cookie Security, Session Revocation & RBAC Matrix', () => {
  let ctx: TestContext;
  let admin: AuthSession;
  let librarian: AuthSession;
  let alice: AuthSession;
  let bob: AuthSession;
  let charlie: AuthSession;

  beforeAll(async () => {
    ctx = await createIsolatedTestApp('integration-auth-rbac', { seed: true });
    admin = await loginAs(ctx.app, 'admin@library.local', 'Admin123!');
    librarian = await loginAs(ctx.app, 'librarian@library.local', 'Librarian123!');
    alice = await loginAs(ctx.app, 'alice@reader.local', 'Reader123!');
    bob = await loginAs(ctx.app, 'bob@reader.local', 'Reader123!');
    charlie = await loginAs(ctx.app, 'charlie@reader.local', 'Reader123!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('sets HttpOnly, SameSite=Lax, Path=/api/v1/auth on refresh cookie and normalizes registration', async () => {
    // Uppercase email normalized, role always MEMBER, sequential MEM-XXXX card
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: '  EVE@Reader.Local ',
        password: 'StrongPassword123!',
        fullName: 'Eve Adams',
      },
    });
    expect(reg.statusCode).toBe(201);
    const body = reg.json();
    expect(body.user.email).toBe('eve@reader.local');
    expect(body.user.role).toBe('MEMBER');
    expect(body.user.status).toBe('ACTIVE');
    expect(body.user.cardNumber).toBe('MEM-1004');
    // Password hash must NEVER leak
    expect(body.user).not.toHaveProperty('passwordHash');

    const rawSetCookie = String(reg.headers['set-cookie']);
    expect(rawSetCookie).toContain('lms_refresh_token=');
    expect(rawSetCookie).toContain('HttpOnly');
    expect(rawSetCookie).toContain('SameSite=Lax');
    expect(rawSetCookie).toContain('Path=/api/v1/auth');

    // Duplicate email (different casing) -> 409 EMAIL_ALREADY_EXISTS
    const dup = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'eve@reader.local',
        password: 'StrongPassword123!',
        fullName: 'Duplicate Eve',
      },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('EMAIL_ALREADY_EXISTS');

    // Short password -> 400 VALIDATION_ERROR
    const weak = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: 'weak@reader.local',
        password: 'short',
        fullName: 'Weak Password',
      },
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces logout revocation and blocks revoked-token logout replay DoS', async () => {
    const sess1 = await registerMember(ctx.app, 'revoketest@reader.local', 'Revoke Tester');

    // Refresh works with sess1 cookie
    const refreshOk = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: sess1.refreshCookie },
    });
    expect(refreshOk.statusCode).toBe(200);

    // Logout using sess1 access token -> bumps tokenVersion from 0 to 1
    const logout1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { authorization: `Bearer ${sess1.accessToken}` },
    });
    expect(logout1.statusCode).toBe(200);
    expect(logout1.json()).toEqual({ success: true });

    // Old access token & old refresh cookie are both rejected
    const meOld = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${sess1.accessToken}` },
    });
    expect(meOld.statusCode).toBe(401);
    expect(meOld.json().error.code).toBe('TOKEN_INVALID');

    const refreshOld = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: sess1.refreshCookie },
    });
    expect(refreshOld.statusCode).toBe(401);
    expect(refreshOld.json().error.code).toBe('TOKEN_INVALID');

    // User logs back in -> gets fresh sess2 (tokenVersion = 1)
    const sess2 = await loginAs(ctx.app, 'revoketest@reader.local', 'Password123!');

    // Replaying /auth/logout with the OLD revoked sess1 token/cookie MUST NOT revoke sess2!
    const replayLogout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        authorization: `Bearer ${sess1.accessToken}`,
        cookie: sess1.refreshCookie,
      },
    });
    expect(replayLogout.statusCode).toBe(200);

    // sess2 MUST still be valid!
    const meSess2 = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${sess2.accessToken}` },
    });
    expect(meSess2.statusCode).toBe(200);
    expect(meSess2.json().user.email).toBe('revoketest@reader.local');
  });

  it('enforces FROZEN vs SUSPENDED account semantics accurately', async () => {
    const patron = await registerMember(ctx.app, 'frozen.test@reader.local', 'Frozen Test');

    // Give patron an active loan on book-02 so we can test renew blocking when frozen
    const loanRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${patron.accessToken}` },
      payload: { bookId: 'book-02' },
    });
    expect(loanRes.statusCode).toBe(201);
    const loanId = loanRes.json().loan.id as string;

    // Give patron a reservation on book-30 so we can test cancelling while frozen
    const resCreate = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${patron.accessToken}` },
      payload: { bookId: 'book-30' },
    });
    expect(resCreate.statusCode).toBe(201);
    const reservationId = resCreate.json().reservation.id as string;

    // Seed an unpaid fine for patron to test paying while frozen
    const fine = await ctx.app.prisma.fine.create({
      data: {
        userId: patron.user.id,
        loanId,
        amountCents: 250,
        reason: 'OVERDUE',
        status: 'UNPAID',
      },
    });

    // Librarian freezes patron
    const freezeRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/members/${patron.user.id}/status`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { status: 'FROZEN', reason: 'Verification hold' },
    });
    expect(freezeRes.statusCode).toBe(200);
    expect(freezeRes.json().user.status).toBe('FROZEN');

    // FROZEN CAN login, refresh, read /me, cancel reservation, pay fine
    const frozenLogin = await loginAs(ctx.app, 'frozen.test@reader.local', 'Password123!');
    expect(frozenLogin.user.status).toBe('FROZEN');

    const frozenRefresh = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: frozenLogin.refreshCookie },
    });
    expect(frozenRefresh.statusCode).toBe(200);

    const frozenPay = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/fines/${fine.id}/pay`,
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
    });
    expect(frozenPay.statusCode).toBe(200);
    expect(frozenPay.json().fine.status).toBe('PAID');

    const frozenCancel = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/reservations/${reservationId}/cancel`,
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
    });
    expect(frozenCancel.statusCode).toBe(200);
    expect(frozenCancel.json().reservation.status).toBe('CANCELLED');

    // FROZEN BLOCKED (403 ACCOUNT_FROZEN) on checkout, renew, new reservation
    const frozenCheckout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
      payload: { bookId: 'book-04' },
    });
    expect(frozenCheckout.statusCode).toBe(403);
    expect(frozenCheckout.json().error.code).toBe('ACCOUNT_FROZEN');

    const frozenRenew = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/circulation/loans/${loanId}/renew`,
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
    });
    expect(frozenRenew.statusCode).toBe(403);
    expect(frozenRenew.json().error.code).toBe('ACCOUNT_FROZEN');

    const frozenReserve = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
      payload: { bookId: 'book-30' },
    });
    expect(frozenReserve.statusCode).toBe(403);
    expect(frozenReserve.json().error.code).toBe('ACCOUNT_FROZEN');

    // Now SUSPEND patron -> immediately revokes active tokens & blocks login/refresh
    const suspendRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/members/${patron.user.id}/status`,
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { status: 'SUSPENDED', reason: 'Policy violation' },
    });
    expect(suspendRes.statusCode).toBe(200);

    const suspendedMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${frozenLogin.accessToken}` },
    });
    expect([401, 403]).toContain(suspendedMe.statusCode);

    const suspendedRefresh = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: frozenLogin.refreshCookie },
    });
    expect([401, 403]).toContain(suspendedRefresh.statusCode);

    const suspendedLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'frozen.test@reader.local', password: 'Password123!' },
    });
    expect(suspendedLogin.statusCode).toBe(403);
    expect(suspendedLogin.json().error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('enforces full RBAC hierarchy across MEMBER, LIBRARIAN, and ADMIN endpoints', async () => {
    // 1. Unauthenticated access rejected with 401 UNAUTHORIZED
    const unauth = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json().error.code).toBe('UNAUTHORIZED');

    // 2. MEMBER denied (403) on all staff & admin endpoints
    const memberForbiddenCalls: Array<{
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'POST', url: '/api/v1/categories', payload: { name: 'Poetry', code: 'POE', description: '' } },
      {
        method: 'POST',
        url: '/api/v1/books',
        payload: {
          isbn: '978-1-1111-1111-1',
          title: 'T',
          author: 'A',
          publisher: 'P',
          publishYear: 2020,
          callNumber: 'C1',
          categoryId: 'cat-cs',
          summary: 'S',
          locationShelf: 'S1',
        },
      },
      { method: 'PATCH', url: '/api/v1/books/book-01', payload: { title: 'Hacked' } },
      { method: 'DELETE', url: '/api/v1/books/book-01' },
      { method: 'POST', url: '/api/v1/books/book-01/copies', payload: { count: 1 } },
      { method: 'PATCH', url: '/api/v1/copies/copy-0002', payload: { status: 'MAINTENANCE' } },
      { method: 'POST', url: '/api/v1/circulation/return', payload: { loanId: 'loan-alice-active-01' } },
      { method: 'POST', url: '/api/v1/circulation/loans/loan-alice-active-01/report-lost', payload: {} },
      { method: 'POST', url: '/api/v1/reservations/res-alice-sapiens/fulfill' },
      { method: 'POST', url: '/api/v1/reservations/sweep-expired' },
      { method: 'POST', url: '/api/v1/fines/fine-bob-unpaid-01/waive', payload: { reason: 'Nope' } },
      { method: 'GET', url: '/api/v1/members' },
      { method: 'PATCH', url: '/api/v1/members/user-bob/status', payload: { status: 'FROZEN' } },
      { method: 'GET', url: '/api/v1/admin/analytics' },
      { method: 'PATCH', url: '/api/v1/admin/policy', payload: { maxRenewals: 5 } },
      { method: 'GET', url: '/api/v1/admin/audit-logs' },
      {
        method: 'POST',
        url: '/api/v1/admin/users',
        payload: { email: 'x@lib.local', password: 'Password123!', fullName: 'X Y', role: 'ADMIN' },
      },
    ];

    for (const call of memberForbiddenCalls) {
      const res = await ctx.app.inject({
        method: call.method,
        url: call.url,
        headers: { authorization: `Bearer ${alice.accessToken}` },
        ...(call.payload !== undefined ? { payload: call.payload } : {}),
      });
      expect(res.statusCode, `MEMBER should get 403 on ${call.method} ${call.url}`).toBe(403);
      expect(res.json().error.code).toBe('FORBIDDEN');
    }

    // 3. MEMBER cross-patron isolation
    const aliceLoansOther = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/circulation/loans?userId=${bob.user.id}`,
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(aliceLoansOther.statusCode).toBe(200);
    expect(
      aliceLoansOther.json().items.every((l: { userId: string }) => l.userId === alice.user.id),
    ).toBe(true);

    const aliceResOther = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/reservations?userId=${charlie.user.id}`,
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(aliceResOther.statusCode).toBe(200);
    expect(
      aliceResOther.json().items.every((r: { userId: string }) => r.userId === alice.user.id),
    ).toBe(true);

    const aliceFinesOther = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/fines?userId=${bob.user.id}`,
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(aliceFinesOther.statusCode).toBe(200);
    expect(
      aliceFinesOther.json().items.every((f: { userId: string }) => f.userId === alice.user.id),
    ).toBe(true);

    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: `/api/v1/members/${bob.user.id}`,
          headers: { authorization: `Bearer ${alice.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/checkout',
          headers: { authorization: `Bearer ${alice.accessToken}` },
          payload: { bookId: 'book-04', memberCardNumber: charlie.user.cardNumber },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/circulation/loans/loan-bob-overdue-01/renew',
          headers: { authorization: `Bearer ${alice.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/reservations/res-charlie-sapiens/cancel',
          headers: { authorization: `Bearer ${alice.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/fines/fine-bob-unpaid-01/pay',
          headers: { authorization: `Bearer ${alice.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    // Bob cannot mark Alice's notification as read -> 404 NOT_FOUND
    const aliceNotif = await ctx.app.prisma.notification.findFirstOrThrow({
      where: { userId: alice.user.id },
    });
    expect(
      (
        await ctx.app.inject({
          method: 'PATCH',
          url: `/api/v1/notifications/${aliceNotif.id}/read`,
          headers: { authorization: `Bearer ${bob.accessToken}` },
        })
      ).statusCode,
    ).toBe(404);

    // 4. LIBRARIAN denied on ADMIN-only endpoints & non-MEMBER status updates & self status update
    expect(
      (
        await ctx.app.inject({
          method: 'PATCH',
          url: '/api/v1/admin/policy',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
          payload: { maxRenewals: 3 },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'GET',
          url: '/api/v1/admin/audit-logs',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'POST',
          url: '/api/v1/admin/users',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
          payload: {
            email: 'staff2@library.local',
            password: 'Password123!',
            fullName: 'Staff Two',
            role: 'LIBRARIAN',
          },
        })
      ).statusCode,
    ).toBe(403);

    // Librarian cannot modify ADMIN or another LIBRARIAN or self
    const secondLib = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/admin/users',
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: {
        email: 'lib2@library.local',
        password: 'Password123!',
        fullName: 'Second Librarian',
        role: 'LIBRARIAN',
      },
    });
    expect(secondLib.statusCode).toBe(201);
    const secondLibId = secondLib.json().user.id as string;

    for (const targetId of [admin.user.id, secondLibId, librarian.user.id]) {
      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/members/${targetId}/status`,
        headers: { authorization: `Bearer ${librarian.accessToken}` },
        payload: { status: 'FROZEN' },
      });
      expect(res.statusCode).toBe(403);
    }

    // ADMIN cannot modify own status, CAN modify a LIBRARIAN's status
    expect(
      (
        await ctx.app.inject({
          method: 'PATCH',
          url: `/api/v1/members/${admin.user.id}/status`,
          headers: { authorization: `Bearer ${admin.accessToken}` },
          payload: { status: 'FROZEN' },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await ctx.app.inject({
          method: 'PATCH',
          url: `/api/v1/members/${secondLibId}/status`,
          headers: { authorization: `Bearer ${admin.accessToken}` },
          payload: { status: 'FROZEN', reason: 'Admin review' },
        })
      ).statusCode,
    ).toBe(200);
  });
});
