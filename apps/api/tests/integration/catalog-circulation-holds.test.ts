import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AuthSession,
  createIsolatedTestApp,
  loginAs,
  registerMember,
  type TestContext,
} from '../helpers/test-harness.js';

describe('Integration — Catalog, Circulation, All 5 Hold Allocator Paths, Fines, Favorites, Notifications & Admin', () => {
  let ctx: TestContext;
  let admin: AuthSession;
  let librarian: AuthSession;
  let alice: AuthSession;
  let charlie: AuthSession;

  beforeAll(async () => {
    ctx = await createIsolatedTestApp('integration-workflows', { seed: true });
    admin = await loginAs(ctx.app, 'admin@library.local', 'Admin123!');
    librarian = await loginAs(ctx.app, 'librarian@library.local', 'Librarian123!');
    alice = await loginAs(ctx.app, 'alice@reader.local', 'Reader123!');
    charlie = await loginAs(ctx.app, 'charlie@reader.local', 'Reader123!');
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('covers categories, books search/sort/CRUD, unsafe coverUrl rejection, and safe delete rules', async () => {
    // Categories list & duplicate conflict
    const cats = await ctx.app.inject({ method: 'GET', url: '/api/v1/categories' });
    expect(cats.statusCode).toBe(200);
    expect(cats.json().items).toHaveLength(8);

    const dupCat = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { name: 'Computer Science', code: 'CS', description: 'Duplicate' },
    });
    expect(dupCat.statusCode).toBe(409);
    expect(dupCat.json().error.code).toBe('CATEGORY_ALREADY_EXISTS');

    // All 5 sort modes + case-insensitive search + availableOnly
    for (const sort of ['newest', 'title_asc', 'title_desc', 'popular', 'year_desc']) {
      const list = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/books?sort=${sort}&page=1&pageSize=5`,
      });
      expect(list.statusCode, `sort=${sort}`).toBe(200);
      expect(list.json().items).toHaveLength(5);
      expect(list.json().meta.total).toBe(32);
    }

    const searchLower = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/books?q=kleppmann&availableOnly=true',
    });
    expect(searchLower.statusCode).toBe(200);
    expect(searchLower.json().items).toHaveLength(1);
    expect(searchLower.json().items[0].id).toBe('book-01');

    // Unsafe coverUrl (javascript:) rejected by Zod SafeHttpUrlSchema
    const badCover = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {
        isbn: '978-0-0000-0001-1',
        title: 'XSS Attempt',
        author: 'Mallory',
        publisher: 'Evil Press',
        publishYear: 2025,
        callNumber: 'XSS-1',
        categoryId: 'cat-cs',
        coverUrl: 'javascript:alert(1)',
        summary: 'Should be rejected',
        locationShelf: 'Z1-01',
      },
    });
    expect(badCover.statusCode).toBe(400);
    expect(badCover.json().error.code).toBe('VALIDATION_ERROR');

    // Duplicate ISBN rejected
    const dupIsbn = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {
        isbn: '978-1-4493-7332-0', // book-01 ISBN
        title: 'Duplicate ISBN',
        author: 'Author',
        publisher: 'Pub',
        publishYear: 2020,
        callNumber: 'DUP-1',
        categoryId: 'cat-cs',
        summary: 'Dup',
        locationShelf: 'A1-99',
      },
    });
    expect(dupIsbn.statusCode).toBe(409);
    expect(dupIsbn.json().error.code).toBe('ISBN_ALREADY_EXISTS');

    // Delete rules: book-01 has active loan -> BOOK_HAS_ACTIVE_LOANS; book-04 has historical loan -> BOOK_HAS_LOAN_HISTORY
    expect(
      (
        await ctx.app.inject({
          method: 'DELETE',
          url: '/api/v1/books/book-01',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
        })
      ).json().error.code,
    ).toBe('BOOK_HAS_ACTIVE_LOANS');

    expect(
      (
        await ctx.app.inject({
          method: 'DELETE',
          url: '/api/v1/books/book-04',
          headers: { authorization: `Bearer ${librarian.accessToken}` },
        })
      ).json().error.code,
    ).toBe('BOOK_HAS_LOAN_HISTORY');

    // Clean book create -> custom barcode copy -> duplicate barcode rejected -> delete cleanly
    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {
        isbn: '978-0-1234-5678-9',
        title: 'Archival Methods',
        author: 'H. Jenkinson',
        publisher: 'Clarendon',
        publishYear: 1922,
        callNumber: 'CD950 .J4',
        categoryId: 'cat-his',
        coverUrl: 'https://example.com/archival.jpg',
        summary: 'Manual of archive administration.',
        locationShelf: 'H9-01',
        initialCopyCount: 0,
      },
    });
    expect(created.statusCode).toBe(201);
    const newBookId = created.json().id as string;

    const customCopy = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/books/${newBookId}/copies`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { barcode: 'CUSTOM-001', count: 1, condition: 'NEW' },
    });
    expect(customCopy.statusCode).toBe(201);
    expect(customCopy.json().items[0].barcode).toBe('CUSTOM-001');

    const dupCopy = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/books/${newBookId}/copies`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { barcode: 'CUSTOM-001', count: 1, condition: 'GOOD' },
    });
    expect(dupCopy.statusCode).toBe(409);
    expect(dupCopy.json().error.code).toBe('BARCODE_ALREADY_EXISTS');

    const delClean = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/books/${newBookId}`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
    });
    expect(delClean.statusCode).toBe(200);
    expect(delClean.json()).toEqual({ deleted: true, id: newBookId });
  });

  it('verifies allocateHoldOrRelease across ALL 5 entry paths (return, cancel, expire sweep, new copy, MAINTENANCE/LOST restore)', async () => {
    const reader1 = await registerMember(ctx.app, 'hold1@reader.local', 'Hold One');
    const reader2 = await registerMember(ctx.app, 'hold2@reader.local', 'Hold Two');
    const reader3 = await registerMember(ctx.app, 'hold3@reader.local', 'Hold Three');
    const reader4 = await registerMember(ctx.app, 'hold4@reader.local', 'Hold Four');

    // Create a controlled book with 1 AVAILABLE copy + 1 MAINTENANCE copy
    const bookRes = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {
        isbn: '978-0-5555-0001-1',
        title: 'Waitlist Test Treatise',
        author: 'Queue Author',
        publisher: 'Press',
        publishYear: 2024,
        callNumber: 'QT-100',
        categoryId: 'cat-cs',
        summary: 'Tests all 5 hold allocation paths.',
        locationShelf: 'Q1-01',
        initialCopyCount: 2,
      },
    });
    expect(bookRes.statusCode).toBe(201);
    const bookId = bookRes.json().id as string;
    const [copyA, copyB] = bookRes.json().copies as Array<{ id: string; barcode: string }>;

    // Move copyB to MAINTENANCE
    const toMaint = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/copies/${copyB.id}`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { status: 'MAINTENANCE', notes: 'Binding check' },
    });
    expect(toMaint.statusCode).toBe(200);
    expect(toMaint.json().status).toBe('MAINTENANCE');

    // Cannot reserve while copyA is AVAILABLE
    const earlyReserve = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader1.accessToken}` },
      payload: { bookId },
    });
    expect(earlyReserve.statusCode).toBe(409);
    expect(earlyReserve.json().error.code).toBe('COPIES_AVAILABLE_NO_RESERVATION_NEEDED');

    // Staff proxy checkout copyA to reader1 (checks processedById is set)
    const proxyCheckout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/checkout',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { barcode: copyA.barcode, memberCardNumber: reader1.user.cardNumber },
    });
    expect(proxyCheckout.statusCode).toBe(201);
    const loanAId = proxyCheckout.json().loan.id as string;
    expect(proxyCheckout.json().loan.processedById).toBe(librarian.user.id);

    // reader1 cannot reserve a book they already borrow
    const selfReserve = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader1.accessToken}` },
      payload: { bookId },
    });
    expect(selfReserve.statusCode).toBe(409);
    expect(selfReserve.json().error.code).toBe('BOOK_ALREADY_BORROWED');

    // reader2 (#1), reader3 (#2), reader4 (#3) join waitlist
    const res2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader2.accessToken}` },
      payload: { bookId },
    });
    const res3 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader3.accessToken}` },
      payload: { bookId },
    });
    const res4 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader4.accessToken}` },
      payload: { bookId },
    });
    expect(res2.json().reservation.queuePosition).toBe(1);
    expect(res3.json().reservation.queuePosition).toBe(2);
    expect(res4.json().reservation.queuePosition).toBe(3);

    const res2Id = res2.json().reservation.id as string;
    const res3Id = res3.json().reservation.id as string;
    const res4Id = res4.json().reservation.id as string;

    // Renewal of loanA is blocked while QUEUED reservations exist!
    const renewBlocked = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/circulation/loans/${loanAId}/renew`,
      headers: { authorization: `Bearer ${reader1.accessToken}` },
    });
    expect(renewBlocked.statusCode).toBe(409);
    expect(renewBlocked.json().error.code).toBe('RENEWAL_BLOCKED_RESERVATION');

    // PATH 1: Loan return -> allocates copyA to reader2 (#1)
    const retA = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/return',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { barcode: copyA.barcode, condition: 'GOOD' },
    });
    expect(retA.statusCode).toBe(200);
    expect(retA.json().copy.status).toBe('RESERVED_HOLD');
    expect(retA.json().assignedReservation.id).toBe(res2Id);

    // PATH 2: Cancel READY_FOR_PICKUP (reader2) -> rolls copyA to reader3 (#2)
    const cancel2 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/reservations/${res2Id}/cancel`,
      headers: { authorization: `Bearer ${reader2.accessToken}` },
    });
    expect(cancel2.statusCode).toBe(200);
    expect(cancel2.json().reservation.status).toBe('CANCELLED');

    const res3State = await ctx.app.prisma.reservation.findUniqueOrThrow({ where: { id: res3Id } });
    expect(res3State.status).toBe('READY_FOR_PICKUP');
    expect(res3State.assignedCopyId).toBe(copyA.id);

    // PATH 3: Hold Expiration Sweep -> expire reader3's hold -> rolls copyA to reader4!
    await ctx.app.prisma.reservation.update({
      where: { id: res3Id },
      data: { holdExpiresAt: new Date(Date.now() - 60 * 60 * 1000) },
    });

    // Attempting to fulfill expired hold fails with RESERVATION_EXPIRED
    const fulfillExpired = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/reservations/${res3Id}/fulfill`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
    });
    expect(fulfillExpired.statusCode).toBe(409);
    expect(fulfillExpired.json().error.code).toBe('RESERVATION_EXPIRED');

    // Run explicit sweep -> expires res3, reassigns copyA to res4!
    const sweep = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations/sweep-expired',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
    });
    expect(sweep.statusCode).toBe(200);
    expect(sweep.json().expiredReservationsCount).toBeGreaterThanOrEqual(1);
    expect(sweep.json().reassignedReservationsCount).toBeGreaterThanOrEqual(1);

    const res4AfterSweep = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: res4Id },
    });
    expect(res4AfterSweep.status).toBe('READY_FOR_PICKUP');
    expect(res4AfterSweep.assignedCopyId).toBe(copyA.id);

    // Queue another reader (reader1) to test PATH 4 (MAINTENANCE -> AVAILABLE restore)
    const res1Again = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader1.accessToken}` },
      payload: { bookId },
    });
    expect(res1Again.statusCode).toBe(201);
    const res1Id = res1Again.json().reservation.id as string;

    // PATH 4: Staff restores copyB from MAINTENANCE -> AVAILABLE -> must auto-allocate to reader1!
    const restoreMaint = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/copies/${copyB.id}`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { status: 'AVAILABLE', condition: 'GOOD', notes: 'Repaired' },
    });
    expect(restoreMaint.statusCode).toBe(200);
    expect(restoreMaint.json().status).toBe('RESERVED_HOLD');

    const res1AfterRestore = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: res1Id },
    });
    expect(res1AfterRestore.status).toBe('READY_FOR_PICKUP');
    expect(res1AfterRestore.assignedCopyId).toBe(copyB.id);

    // Queue reader2 again to test PATH 5 (POST /books/:id/copies)
    const res2Again = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader2.accessToken}` },
      payload: { bookId },
    });
    expect(res2Again.statusCode).toBe(201);
    const res2AgainId = res2Again.json().reservation.id as string;

    // PATH 5: Adding a new copy allocates immediately to reader2!
    const addedCopy = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/books/${bookId}/copies`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { count: 1, condition: 'NEW' },
    });
    expect(addedCopy.statusCode).toBe(201);
    expect(addedCopy.json().items[0].status).toBe('RESERVED_HOLD');

    const res2AfterAdd = await ctx.app.prisma.reservation.findUniqueOrThrow({
      where: { id: res2AgainId },
    });
    expect(res2AfterAdd.status).toBe('READY_FOR_PICKUP');

    // Fulfill reader1's hold -> report lost -> restore LOST copy while reader3 queues!
    const fulfill1 = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/reservations/${res1Id}/fulfill`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
    });
    expect(fulfill1.statusCode).toBe(200);
    const lostLoanId = fulfill1.json().loan.id as string;

    const markLost = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/circulation/loans/${lostLoanId}/report-lost`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { replacementFineCents: 3500, notes: 'Water damage & lost' },
    });
    expect(markLost.statusCode).toBe(200);
    expect(markLost.json().copy.status).toBe('LOST');
    expect(markLost.json().loan.status).toBe('LOST');

    // Duplicate report-lost -> 409 LOAN_NOT_ACTIVE
    const dupLost = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/circulation/loans/${lostLoanId}/report-lost`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {},
    });
    expect(dupLost.statusCode).toBe(409);
    expect(dupLost.json().error.code).toBe('LOAN_NOT_ACTIVE');

    // Queue reader3, then restore LOST copyB -> allocates to reader3!
    const res3Again = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${reader3.accessToken}` },
      payload: { bookId },
    });
    expect(res3Again.statusCode).toBe(201);

    const restoreLost = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/copies/${copyB.id}`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { status: 'AVAILABLE', notes: 'Found in dropbox' },
    });
    expect(restoreLost.statusCode).toBe(200);
    expect(restoreLost.json().status).toBe('RESERVED_HOLD');
  });

  it('rejects reservation on book with zero circulating copies and tests maxRenewals boundary', async () => {
    // Create a book whose only copy is RETIRED (0 circulating copies)
    const retiredBook = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/books',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: {
        isbn: '978-0-5555-9999-9',
        title: 'Out of Print Monograph',
        author: 'Archivist',
        publisher: 'Old Press',
        publishYear: 1950,
        callNumber: 'OP-1',
        categoryId: 'cat-his',
        summary: 'All copies retired.',
        locationShelf: 'Z9-01',
        initialCopyCount: 1,
      },
    });
    const bookId = retiredBook.json().id as string;
    const copyId = retiredBook.json().copies[0].id as string;

    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/copies/${copyId}`,
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { status: 'RETIRED' },
    });

    const reserveZero = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { authorization: `Bearer ${charlie.accessToken}` },
      payload: { bookId },
    });
    expect(reserveZero.statusCode).toBe(409);
    expect(reserveZero.json().error.code).toBe('COPY_NOT_AVAILABLE');

    // Test maxRenewals (default = 2): renew loan-alice-active-01 twice -> 3rd fails MAX_RENEWALS_REACHED
    const r1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-alice-active-01/renew',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().loan.renewalCount).toBe(1);

    const r2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-alice-active-01/renew',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().loan.renewalCount).toBe(2);
    expect(r2.json().loan.canRenew).toBe(false);

    const r3 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/circulation/loans/loan-alice-active-01/renew',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(r3.statusCode).toBe(409);
    expect(r3.json().error.code).toBe('MAX_RENEWALS_REACHED');
  });

  it('covers favorites idempotency, notifications read/read-all, fines waive validation, and admin policy/analytics/audit logs', async () => {
    // Idempotent favorite add & remove
    const fav1 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/favorites/book-05',
      headers: { authorization: `Bearer ${charlie.accessToken}` },
    });
    expect(fav1.statusCode).toBe(201);
    const fav2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/favorites/book-05',
      headers: { authorization: `Bearer ${charlie.accessToken}` },
    });
    expect(fav2.statusCode).toBe(201);

    const favDel1 = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/v1/favorites/book-05',
      headers: { authorization: `Bearer ${charlie.accessToken}` },
    });
    expect(favDel1.statusCode).toBe(200);
    expect(favDel1.json()).toEqual({ bookId: 'book-05', isFavorited: false });

    const favDel2 = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/v1/favorites/book-05',
      headers: { authorization: `Bearer ${charlie.accessToken}` },
    });
    expect(favDel2.statusCode).toBe(200);

    // Notifications single read + unreadOnly filter + read-all
    const notifList = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/notifications?unreadOnly=true',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(notifList.statusCode).toBe(200);
    expect(notifList.json().unreadCount).toBeGreaterThan(0);

    const firstId = notifList.json().items[0].id as string;
    const markOne = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/notifications/${firstId}/read`,
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(markOne.statusCode).toBe(200);
    expect(markOne.json().notification.isRead).toBe(true);

    const markAll = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/notifications/read-all',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(markAll.statusCode).toBe(200);

    const afterReadAll = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/notifications?unreadOnly=true',
      headers: { authorization: `Bearer ${alice.accessToken}` },
    });
    expect(afterReadAll.json().unreadCount).toBe(0);

    // Fine waive validation: reason < 3 chars -> 400 VALIDATION_ERROR
    const badWaive = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/fines/fine-bob-unpaid-01/waive',
      headers: { authorization: `Bearer ${librarian.accessToken}` },
      payload: { reason: 'no' },
    });
    expect(badWaive.statusCode).toBe(400);
    expect(badWaive.json().error.code).toBe('VALIDATION_ERROR');

    // Admin policy update records structured diff in AuditLog
    const policyUpdate = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/admin/policy',
      headers: { authorization: `Bearer ${admin.accessToken}` },
      payload: { loanPeriodDays: 21, dailyOverdueFineCents: 75 },
    });
    expect(policyUpdate.statusCode).toBe(200);
    expect(policyUpdate.json().policy.loanPeriodDays).toBe(21);
    expect(policyUpdate.json().policy.dailyOverdueFineCents).toBe(75);

    const policyLogs = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs?action=POLICY_UPDATED&targetType=LibraryPolicy',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(policyLogs.statusCode).toBe(200);
    expect(policyLogs.json().items.length).toBeGreaterThanOrEqual(1);
    const metaParsed = JSON.parse(policyLogs.json().items[0].metadataJson);
    expect(metaParsed.diff.loanPeriodDays).toEqual({ before: 14, after: 21 });

    // Analytics overview invariants
    const analytics = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/admin/analytics',
      headers: { authorization: `Bearer ${admin.accessToken}` },
    });
    expect(analytics.statusCode).toBe(200);
    const a = analytics.json();
    expect(a.kpis.totalBooks).toBeGreaterThanOrEqual(32);
    expect(a.kpis.utilizationRate).toBeGreaterThanOrEqual(0);
    expect(a.kpis.utilizationRate).toBeLessThanOrEqual(100);
    expect(a.circulationTrend).toHaveLength(30);
    expect(a.categoryDistribution).toHaveLength(8);
    expect(a.topBooks.length).toBeLessThanOrEqual(10);

    // 404 route handler returns standard ApiErrorResponse envelope
    const notFound = await ctx.app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json().error.code).toBe('NOT_FOUND');
  });
});
