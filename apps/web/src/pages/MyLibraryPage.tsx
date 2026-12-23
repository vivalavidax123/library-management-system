import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  CheckCheck,
  CreditCard,
  Heart,
  History,
  Loader2,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Badge,
  FineReasonLabel,
  FineStatusBadge,
  LoanStatusBadge,
  ReservationStatusBadge,
  UserRoleBadge,
  UserStatusBadge,
} from '../components/Badge';
import { BookCover } from '../components/BookCover';
import { EmptyState, TableSkeleton } from '../components/Feedback';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../contexts/AuthContext';
import {
  adminApi,
  circulationApi,
  favoritesApi,
  finesApi,
  notificationsApi,
  reservationsApi,
} from '../lib/api';
import {
  formatCurrency,
  formatDate,
  formatDueCountdown,
  formatHoldCountdown,
  formatRelativeTime,
} from '../lib/format';

type MyTab = 'loans' | 'reservations' | 'fines' | 'history' | 'favorites' | 'notifications';

export function MyLibraryPage() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab') as MyTab | null;
  const activeTab: MyTab =
    rawTab && ['loans', 'reservations', 'fines', 'history', 'favorites', 'notifications'].includes(rawTab)
      ? rawTab
      : 'loans';

  const setTab = (next: MyTab) => {
    setSearchParams({ tab: next }, { replace: true });
  };

  const policyQuery = useQuery({
    queryKey: ['policy'],
    queryFn: () => adminApi.getPolicy(),
  });

  const loansQuery = useQuery({
    queryKey: ['my', 'loans', user?.id],
    queryFn: () => circulationApi.listLoans({ userId: user?.id, page: 1, pageSize: 100 }),
    enabled: Boolean(user?.id),
  });

  const reservationsQuery = useQuery({
    queryKey: ['my', 'reservations', user?.id],
    queryFn: () => reservationsApi.list({ userId: user?.id, page: 1, pageSize: 100 }),
    enabled: Boolean(user?.id),
  });

  const finesQuery = useQuery({
    queryKey: ['my', 'fines', user?.id],
    queryFn: () => finesApi.list({ userId: user?.id, page: 1, pageSize: 100 }),
    enabled: Boolean(user?.id),
  });

  const favoritesQuery = useQuery({
    queryKey: ['my', 'favorites'],
    queryFn: () => favoritesApi.list(),
  });

  const notificationsQuery = useQuery({
    queryKey: ['notifications', 'full'],
    queryFn: () => notificationsApi.list({ page: 1, pageSize: 50 }),
  });

  const refreshAllMy = () => {
    void queryClient.invalidateQueries({ queryKey: ['my'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['books'] });
  };

  const renewMutation = useMutation({
    mutationFn: (loanId: string) => circulationApi.renewLoan(loanId),
    onSuccess: (res) => {
      toast.success('Loan renewed!', `New due date: ${formatDate(res.loan.dueAt)}`);
      refreshAllMy();
    },
    onError: (err) => toast.fromError(err, 'Renewal blocked'),
  });

  const cancelReservationMutation = useMutation({
    mutationFn: (reservationId: string) => reservationsApi.cancel(reservationId),
    onSuccess: () => {
      toast.info('Reservation cancelled');
      refreshAllMy();
    },
    onError: (err) => toast.fromError(err, 'Could not cancel reservation'),
  });

  const payFineMutation = useMutation({
    mutationFn: (fineId: string) => finesApi.pay(fineId),
    onSuccess: (res) => {
      toast.success(
        'Fine paid successfully',
        `${formatCurrency(res.fine.amountCents)} settled on your account.`,
      );
      refreshAllMy();
    },
    onError: (err) => toast.fromError(err, 'Payment could not be processed'),
  });

  const removeFavoriteMutation = useMutation({
    mutationFn: (bookId: string) => favoritesApi.remove(bookId),
    onSuccess: () => {
      toast.info('Removed from Favorites Shelf');
      refreshAllMy();
    },
    onError: (err) => toast.fromError(err, 'Could not remove favorite'),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.fromError(err, 'Could not mark read'),
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      toast.success('All notifications marked read');
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.fromError(err, 'Could not mark all read'),
  });

  const allLoans = loansQuery.data?.items ?? [];
  const activeLoans = allLoans.filter((l) => l.status === 'ACTIVE' || l.status === 'OVERDUE');
  const historyLoans = allLoans.filter((l) => l.status === 'RETURNED' || l.status === 'LOST');

  const allReservations = reservationsQuery.data?.items ?? [];
  const readyReservations = allReservations.filter((r) => r.status === 'READY_FOR_PICKUP');
  const activeReservationsCount = allReservations.filter(
    (r) => r.status === 'QUEUED' || r.status === 'READY_FOR_PICKUP',
  ).length;

  const fines = finesQuery.data?.items ?? [];
  const unpaidFines = fines.filter((f) => f.status === 'UNPAID');
  const totalUnpaidCents = unpaidFines.reduce((sum, f) => sum + f.amountCents, 0);

  const favorites = favoritesQuery.data?.items ?? [];
  const notifications = notificationsQuery.data?.items ?? [];
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const policy = policyQuery.data?.policy;
  const maxLoans = policy?.maxConcurrentLoans ?? 5;
  const maxRenewals = policy?.maxRenewals ?? 2;
  const quotaPct = Math.min(100, Math.round((activeLoans.length / maxLoans) * 100));

  const tabs: Array<{ id: MyTab; label: string; count?: number; icon: typeof BookOpen }> = [
    { id: 'loans', label: 'Active Loans', count: activeLoans.length, icon: BookOpen },
    { id: 'reservations', label: 'Reservations', count: activeReservationsCount, icon: CalendarClock },
    { id: 'fines', label: 'Fines', count: unpaidFines.length, icon: CreditCard },
    { id: 'history', label: 'Loan History', count: historyLoans.length, icon: History },
    { id: 'favorites', label: 'Favorites', count: favorites.length, icon: Heart },
    { id: 'notifications', label: 'Notifications', count: unreadCount, icon: Bell },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Patron Archival Library Card + Quota Header */}
      <section className="archival-card overflow-hidden">
        <div className="grid gap-6 p-6 sm:p-7 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="font-code text-xs font-semibold tracking-widest uppercase"
                style={{ color: 'var(--brand-accent-text)' }}
              >
                Patron Library Card
              </span>
              {user && <UserStatusBadge status={user.status} />}
              {user && <UserRoleBadge role={user.role} />}
            </div>

            <h1
              className="font-editorial mt-2 text-2xl font-semibold sm:text-3xl"
              style={{ color: 'var(--text-primary)' }}
            >
              {user?.fullName}
            </h1>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              {user?.email} · Card{' '}
              <span className="font-code font-semibold" style={{ color: 'var(--text-primary)' }}>
                {user?.cardNumber}
              </span>
            </p>

            {user?.status === 'FROZEN' && (
              <div
                className="mt-4 inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--status-warning-bg)',
                  borderColor: 'var(--status-warning-border)',
                  color: 'var(--status-warning-text)',
                }}
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Account frozen: You can still pay fines and cancel reservations, but borrowing and
                renewing are paused.
              </div>
            )}
          </div>

          <div
            className="rounded-xl border p-4 lg:col-span-5"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Borrowing Quota
              </span>
              <span className="font-code font-semibold" style={{ color: 'var(--brand-primary-text)' }}>
                {activeLoans.length} / {maxLoans} active loans
              </span>
            </div>
            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--bg-muted)' }}
              role="progressbar"
              aria-valuenow={activeLoans.length}
              aria-valuemin={0}
              aria-valuemax={maxLoans}
              aria-label="Active loans quota"
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${quotaPct}%`,
                  backgroundColor:
                    activeLoans.length >= maxLoans
                      ? 'var(--brand-accent)'
                      : 'var(--brand-primary)',
                }}
              />
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              <div>
                <p style={{ color: 'var(--text-muted)' }}>Unpaid Balance</p>
                <p
                  className="font-code mt-0.5 text-base font-semibold"
                  style={{
                    color:
                      totalUnpaidCents > 0
                        ? 'var(--status-danger-text)'
                        : 'var(--status-success-text)',
                  }}
                >
                  {formatCurrency(totalUnpaidCents)}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-muted)' }}>Hold Shelf Ready</p>
                <p
                  className="font-code mt-0.5 text-base font-semibold"
                  style={{
                    color:
                      readyReservations.length > 0
                        ? 'var(--brand-accent-text)'
                        : 'var(--text-primary)',
                  }}
                >
                  {readyReservations.length}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Prominent Ready-for-Pickup Amber Banner */}
      {readyReservations.length > 0 && (
        <div
          className="mt-5 rounded-xl border p-4 sm:p-5"
          style={{
            backgroundColor: 'var(--status-warning-bg)',
            borderColor: 'var(--status-warning-border)',
            color: 'var(--status-warning-text)',
          }}
          role="status"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CalendarClock className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <h2 className="text-sm font-bold">
                  {readyReservations.length === 1
                    ? '1 Reserved Book Ready for Pickup!'
                    : `${readyReservations.length} Reserved Books Ready for Pickup!`}
                </h2>
                <ul className="mt-1 space-y-1 text-xs">
                  {readyReservations.map((res) => (
                    <li key={res.id}>
                      <span className="font-semibold">{res.book.title}</span>
                      {res.assignedCopy && (
                        <>
                          {' '}
                          (Copy <span className="font-code">{res.assignedCopy.barcode}</span>)
                        </>
                      )}{' '}
                      — Hold expires{' '}
                      <span className="font-semibold">{formatDate(res.holdExpiresAt)}</span> (
                      {formatHoldCountdown(res.holdExpiresAt)}). Visit the Circulation Desk to pick
                      up.
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            {activeTab !== 'reservations' && (
              <button
                type="button"
                onClick={() => setTab('reservations')}
                className="btn-secondary !px-3 !py-1.5 text-xs"
              >
                View Reservations
              </button>
            )}
          </div>
        </div>
      )}

      {/* Section Tabs */}
      <div
        role="tablist"
        aria-label="My Library sections"
        className="mt-7 flex gap-1.5 overflow-x-auto border-b pb-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setTab(tab.id)}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors"
              style={{
                backgroundColor: isActive ? 'var(--brand-primary)' : 'var(--bg-surface)',
                color: isActive ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                border: `1px solid ${isActive ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
              }}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  className="font-code rounded-full px-1.5 py-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: isActive ? 'rgba(255,255,255,0.2)' : 'var(--bg-subtle)',
                    color: isActive ? 'var(--brand-primary-fg)' : 'var(--text-primary)',
                  }}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      <div className="mt-6">
        {/* TAB 1: Active Loans */}
        {activeTab === 'loans' && (
          <div>
            {loansQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : activeLoans.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="h-6 w-6" />}
                title="No active loans"
                description="You don't currently have any books checked out. Browse the catalog to discover your next read."
                action={
                  <Link to="/" className="btn-primary">
                    Explore Catalog
                  </Link>
                }
              />
            ) : (
              <div className="grid gap-4">
                {activeLoans.map((loan) => {
                  const countdown = formatDueCountdown(loan.dueAt);
                  const overdue = loan.isOverdue || loan.status === 'OVERDUE' || countdown.isOverdue;
                  return (
                    <article
                      key={loan.id}
                      className="archival-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                      style={{
                        borderColor: overdue ? 'var(--status-danger-border)' : 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-start gap-4">
                        <Link to={`/books/${loan.book.id}`} className="shrink-0">
                          <BookCover
                            title={loan.book.title}
                            author={loan.book.author}
                            coverColor={loan.book.coverColor}
                            size="sm"
                          />
                        </Link>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <LoanStatusBadge status={loan.status} />
                            <Badge tone={overdue ? 'danger' : countdown.isUrgent ? 'warning' : 'neutral'}>
                              {countdown.label}
                            </Badge>
                          </div>
                          <Link
                            to={`/books/${loan.book.id}`}
                            className="font-editorial mt-1.5 block text-lg font-semibold hover:underline"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {loan.book.title}
                          </Link>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {loan.book.author} · Copy{' '}
                            <span className="font-code font-semibold">{loan.copy.barcode}</span> ·
                            Call <span className="font-code">{loan.book.callNumber}</span>
                          </p>
                          <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                            Borrowed {formatDate(loan.borrowedAt)} · Due{' '}
                            <span
                              className="font-semibold"
                              style={{
                                color: overdue ? 'var(--status-danger-text)' : 'var(--text-primary)',
                              }}
                            >
                              {formatDate(loan.dueAt)}
                            </span>{' '}
                            · Renewals:{' '}
                            <span className="font-code">
                              {loan.renewalCount}/{maxRenewals}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={renewMutation.isPending}
                          onClick={() => renewMutation.mutate(loan.id)}
                          className="btn-secondary !px-3.5 !py-2 text-xs"
                        >
                          {renewMutation.isPending && renewMutation.variables === loan.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          Renew Loan
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: Reservations */}
        {activeTab === 'reservations' && (
          <div>
            {reservationsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : allReservations.length === 0 ? (
              <EmptyState
                icon={<CalendarClock className="h-6 w-6" />}
                title="No reservations"
                description="When a book has no copies on shelf, you can join its reservation queue from the book's detail page."
                action={
                  <Link to="/" className="btn-secondary">
                    Browse Catalog
                  </Link>
                }
              />
            ) : (
              <div className="grid gap-4">
                {allReservations.map((res) => {
                  const isReady = res.status === 'READY_FOR_PICKUP';
                  const canCancel = res.status === 'QUEUED' || res.status === 'READY_FOR_PICKUP';
                  return (
                    <article
                      key={res.id}
                      className="archival-card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
                      style={{
                        borderColor: isReady
                          ? 'var(--status-warning-border)'
                          : 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-start gap-4">
                        <Link to={`/books/${res.book.id}`} className="shrink-0">
                          <BookCover
                            title={res.book.title}
                            author={res.book.author}
                            coverColor={res.book.coverColor}
                            size="sm"
                          />
                        </Link>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <ReservationStatusBadge status={res.status} />
                            {res.status === 'QUEUED' && (
                              <Badge tone="brand">
                                Queue Position <span className="font-code">#{res.queuePosition}</span>
                              </Badge>
                            )}
                            {isReady && res.holdExpiresAt && (
                              <Badge tone="warning">
                                Hold until {formatDate(res.holdExpiresAt)} (
                                {formatHoldCountdown(res.holdExpiresAt)})
                              </Badge>
                            )}
                          </div>
                          <Link
                            to={`/books/${res.book.id}`}
                            className="font-editorial mt-1.5 block text-lg font-semibold hover:underline"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {res.book.title}
                          </Link>
                          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                            {res.book.author}
                            {res.assignedCopy && (
                              <>
                                {' '}
                                · Held copy{' '}
                                <span className="font-code font-semibold">
                                  {res.assignedCopy.barcode}
                                </span>
                              </>
                            )}
                          </p>
                          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                            Requested {formatDate(res.createdAt)}
                          </p>
                        </div>
                      </div>

                      {canCancel && (
                        <button
                          type="button"
                          disabled={cancelReservationMutation.isPending}
                          onClick={() => cancelReservationMutation.mutate(res.id)}
                          className="btn-danger !px-3.5 !py-2 text-xs"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel Reservation
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Fines */}
        {activeTab === 'fines' && (
          <div className="space-y-4">
            {totalUnpaidCents > 0 && (
              <div
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                <div className="flex items-center gap-2.5 text-sm font-medium">
                  <AlertTriangle className="h-5 w-5 shrink-0" />
                  <span>
                    Total unpaid balance:{' '}
                    <span className="font-code font-bold">{formatCurrency(totalUnpaidCents)}</span>{' '}
                    across {unpaidFines.length} {unpaidFines.length === 1 ? 'item' : 'items'}.
                  </span>
                </div>
                {policy && (
                  <span className="font-code text-xs">
                    Limit: {formatCurrency(policy.maxUnpaidFineCents)}
                  </span>
                )}
              </div>
            )}

            {finesQuery.isLoading ? (
              <TableSkeleton rows={4} cols={6} />
            ) : fines.length === 0 ? (
              <EmptyState
                icon={<CreditCard className="h-6 w-6" />}
                title="No fines on record"
                description="Your library account is in good standing with zero fine records."
              />
            ) : (
              <div tabIndex={0} role="region" aria-label="My fines" className="table-wrapper">
                <table className="archival-table">
                  <thead>
                    <tr>
                      <th scope="col">Book / Copy</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col">Date</th>
                      <th scope="col" className="text-right">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fines.map((fine) => (
                      <tr key={fine.id}>
                        <td>
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {fine.loan.bookTitle}
                          </p>
                          <p className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
                            {fine.loan.copyBarcode}
                          </p>
                        </td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          <FineReasonLabel reason={fine.reason} />
                          {fine.waiveReason && (
                            <p className="mt-0.5 italic" style={{ color: 'var(--text-muted)' }}>
                              Waived: {fine.waiveReason}
                            </p>
                          )}
                        </td>
                        <td
                          className="font-code font-semibold"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {formatCurrency(fine.amountCents)}
                        </td>
                        <td>
                          <FineStatusBadge status={fine.status} />
                        </td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {fine.paidAt ? `Paid ${formatDate(fine.paidAt)}` : formatDate(fine.createdAt)}
                        </td>
                        <td className="text-right">
                          {fine.status === 'UNPAID' ? (
                            <button
                              type="button"
                              disabled={payFineMutation.isPending}
                              onClick={() => payFineMutation.mutate(fine.id)}
                              className="btn-primary !px-3 !py-1.5 text-xs"
                            >
                              {payFineMutation.isPending && payFineMutation.variables === fine.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CreditCard className="h-3.5 w-3.5" />
                              )}
                              Pay Fine
                            </button>
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              Settled
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: Loan History */}
        {activeTab === 'history' && (
          <div>
            {loansQuery.isLoading ? (
              <TableSkeleton rows={4} cols={5} />
            ) : historyLoans.length === 0 ? (
              <EmptyState
                icon={<History className="h-6 w-6" />}
                title="No past loan history"
                description="Returned and completed loans will appear here for your reference."
              />
            ) : (
              <div tabIndex={0} role="region" aria-label="Loan history" className="table-wrapper">
                <table className="archival-table">
                  <thead>
                    <tr>
                      <th scope="col">Title</th>
                      <th scope="col">Barcode</th>
                      <th scope="col">Borrowed</th>
                      <th scope="col">Returned</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyLoans.map((loan) => (
                      <tr key={loan.id}>
                        <td>
                          <Link
                            to={`/books/${loan.book.id}`}
                            className="font-medium hover:underline"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {loan.book.title}
                          </Link>
                          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {loan.book.author}
                          </p>
                        </td>
                        <td className="font-code text-xs">{loan.copy.barcode}</td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {formatDate(loan.borrowedAt)}
                        </td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {formatDate(loan.returnedAt)}
                        </td>
                        <td>
                          <LoanStatusBadge status={loan.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: Favorites Shelf */}
        {activeTab === 'favorites' && (
          <div>
            {favoritesQuery.isLoading ? (
              <TableSkeleton rows={3} cols={4} />
            ) : favorites.length === 0 ? (
              <EmptyState
                icon={<Heart className="h-6 w-6" />}
                title="Your Favorites Shelf is empty"
                description="Bookmark titles from the catalog to build a curated reading list."
                action={
                  <Link to="/" className="btn-primary">
                    Browse Catalog
                  </Link>
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {favorites.map((fav) => (
                  <article key={fav.id} className="archival-card flex gap-4 p-4">
                    <Link to={`/books/${fav.book.id}`} className="shrink-0">
                      <BookCover
                        title={fav.book.title}
                        author={fav.book.author}
                        coverColor={fav.book.coverColor}
                        coverUrl={fav.book.coverUrl}
                        size="sm"
                      />
                    </Link>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <Link
                        to={`/books/${fav.book.id}`}
                        className="font-editorial line-clamp-2 text-base font-semibold hover:underline"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {fav.book.title}
                      </Link>
                      <p className="truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {fav.book.author}
                      </p>
                      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
                        <Badge tone={fav.book.availableCopies > 0 ? 'success' : 'warning'}>
                          <span className="font-code">
                            {fav.book.availableCopies}/{fav.book.totalCopies}
                          </span>{' '}
                          avail
                        </Badge>
                        <button
                          type="button"
                          onClick={() => removeFavoriteMutation.mutate(fav.bookId)}
                          className="rounded-lg p-1.5 text-xs hover:opacity-80"
                          style={{ color: 'var(--text-muted)' }}
                          title="Remove from favorites"
                          aria-label={`Remove ${fav.book.title} from favorites`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 6: Notifications */}
        {activeTab === 'notifications' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                <span className="font-code font-semibold">{unreadCount}</span> unread notifications
              </p>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markAllReadMutation.isPending}
                  onClick={() => markAllReadMutation.mutate()}
                  className="btn-secondary !px-3.5 !py-1.5 text-xs"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark All Read
                </button>
              )}
            </div>

            {notificationsQuery.isLoading ? (
              <TableSkeleton rows={4} cols={3} />
            ) : notifications.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-6 w-6" />}
                title="No notifications"
                description="Loan reminders, hold-shelf alerts, and fine updates will appear here."
              />
            ) : (
              <div className="archival-card divide-y overflow-hidden" style={{ borderColor: 'var(--border-subtle)' }}>
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-start justify-between gap-4 p-4"
                    style={{
                      backgroundColor: n.isRead
                        ? 'transparent'
                        : 'color-mix(in srgb, var(--brand-primary-soft) 40%, transparent)',
                    }}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: n.isRead ? 'var(--border-strong)' : 'var(--brand-accent)',
                        }}
                      />
                      <div>
                        <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {n.title}
                        </p>
                        <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {n.content}
                        </p>
                        <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {formatRelativeTime(n.createdAt)} ·{' '}
                          <span className="font-code">{n.type}</span>
                        </p>
                      </div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => markReadMutation.mutate(n.id)}
                        className="btn-secondary !px-2.5 !py-1 text-xs"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
