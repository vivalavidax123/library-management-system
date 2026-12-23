import { zodResolver } from '@hookform/resolvers/zod';
import {
  FINE_REASONS,
  FINE_STATUSES,
  RESERVATION_STATUSES,
  USER_ROLES,
  USER_STATUSES,
  WaiveFineRequestSchema,
  type FineDetail,
  type FineReason,
  type FineStatus,
  type MemberListItem,
  type ReservationStatus,
  type SweepExpiredResponse,
  type UserRole,
  type UserStatus,
  type WaiveFineRequest,
} from '@lms/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Eye,
  Loader2,
  RefreshCw,
  Search,
  ShieldBan,
  ShieldCheck,
  Snowflake,
  Users,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Badge,
  FineReasonLabel,
  FineStatusBadge,
  LoanStatusBadge,
  ReservationStatusBadge,
  UserRoleBadge,
  UserStatusBadge,
} from '../components/Badge';
import { EmptyState, LoadingSpinner, Pagination, TableSkeleton } from '../components/Feedback';
import { Modal } from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../contexts/AuthContext';
import { finesApi, membersApi, reservationsApi } from '../lib/api';
import { formatCurrency, formatDate, formatHoldCountdown } from '../lib/format';

type OpsTab = 'holds' | 'members' | 'fines';

export function StaffOperationsPage() {
  const { user: currentUser, isAdmin } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<OpsTab>('holds');

  // --- Tab 1: Reservations & Hold Shelf ---
  const [resStatus, setResStatus] = useState<ReservationStatus | ''>('');
  const [resSearch, setResSearch] = useState('');
  const [resPage, setResPage] = useState(1);
  const [sweepResult, setSweepResult] = useState<SweepExpiredResponse | null>(null);

  // --- Tab 2: Members Directory ---
  const [memSearch, setMemSearch] = useState('');
  const [memRole, setMemRole] = useState<UserRole | ''>('');
  const [memStatus, setMemStatus] = useState<UserStatus | ''>('');
  const [memPage, setMemPage] = useState(1);
  const [inspectMemberId, setInspectMemberId] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    member: MemberListItem;
    nextStatus: UserStatus;
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');

  // --- Tab 3: Fines Management ---
  const [fineStatus, setFineStatus] = useState<FineStatus | ''>('UNPAID');
  const [fineReason, setFineReason] = useState<FineReason | ''>('');
  const [finePage, setFinePage] = useState(1);
  const [waiveTarget, setWaiveTarget] = useState<FineDetail | null>(null);

  const reservationsQuery = useQuery({
    queryKey: ['staff', 'reservations', { status: resStatus, q: resSearch.trim(), page: resPage }],
    queryFn: () =>
      reservationsApi.list({
        status: resStatus || undefined,
        q: resSearch.trim() || undefined,
        page: resPage,
        pageSize: 15,
      }),
    enabled: tab === 'holds',
  });

  const membersQuery = useQuery({
    queryKey: [
      'staff',
      'members',
      { q: memSearch.trim(), role: memRole, status: memStatus, page: memPage },
    ],
    queryFn: () =>
      membersApi.list({
        q: memSearch.trim() || undefined,
        role: memRole || undefined,
        status: memStatus || undefined,
        page: memPage,
        pageSize: 15,
      }),
    enabled: tab === 'members',
  });

  const memberDetailQuery = useQuery({
    queryKey: ['staff', 'member', inspectMemberId],
    queryFn: () => membersApi.get(inspectMemberId ?? ''),
    enabled: Boolean(inspectMemberId),
  });

  const finesQuery = useQuery({
    queryKey: ['staff', 'fines', { status: fineStatus, reason: fineReason, page: finePage }],
    queryFn: () =>
      finesApi.list({
        status: fineStatus || undefined,
        reason: fineReason || undefined,
        page: finePage,
        pageSize: 15,
      }),
    enabled: tab === 'fines',
  });

  const refreshOps = () => {
    void queryClient.invalidateQueries({ queryKey: ['staff'] });
    void queryClient.invalidateQueries({ queryKey: ['books'] });
    void queryClient.invalidateQueries({ queryKey: ['my'] });
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
  };

  // Reservations Mutations
  const fulfillMutation = useMutation({
    mutationFn: (id: string) => reservationsApi.fulfill(id),
    onSuccess: (res) => {
      toast.success(
        'Pickup confirmed!',
        `Loan created for ${res.loan.user.fullName} — due ${formatDate(res.loan.dueAt)}.`,
      );
      refreshOps();
    },
    onError: (err) => toast.fromError(err, 'Could not fulfill hold'),
  });

  const cancelResMutation = useMutation({
    mutationFn: (id: string) => reservationsApi.cancel(id),
    onSuccess: () => {
      toast.info('Reservation cancelled and hold queue updated');
      refreshOps();
    },
    onError: (err) => toast.fromError(err, 'Could not cancel reservation'),
  });

  const sweepMutation = useMutation({
    mutationFn: () => reservationsApi.sweepExpired(),
    onSuccess: (res) => {
      setSweepResult(res);
      toast.success(
        'Expiration sweep completed',
        `${res.expiredReservationsCount} expired holds · ${res.markedOverdueLoansCount} overdue loans flagged.`,
      );
      refreshOps();
    },
    onError: (err) => toast.fromError(err, 'Sweep failed'),
  });

  // Member Status Mutation
  const updateStatusMutation = useMutation({
    mutationFn: () => {
      if (!statusTarget) throw new Error('No member selected');
      return membersApi.updateStatus(statusTarget.member.id, {
        status: statusTarget.nextStatus,
        reason: statusReason.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.success(
        'Account status updated',
        `${res.user.fullName} is now ${res.user.status}.`,
      );
      setStatusTarget(null);
      setStatusReason('');
      refreshOps();
    },
    onError: (err) => toast.fromError(err, 'Status change failed'),
  });

  // Fines Mutations
  const payFineMutation = useMutation({
    mutationFn: (id: string) => finesApi.pay(id),
    onSuccess: (res) => {
      toast.success(
        'Fine marked paid',
        `${formatCurrency(res.fine.amountCents)} settled for ${res.fine.user.fullName}.`,
      );
      refreshOps();
    },
    onError: (err) => toast.fromError(err, 'Could not mark fine paid'),
  });

  const waiveForm = useForm<WaiveFineRequest>({
    resolver: zodResolver(WaiveFineRequestSchema),
    defaultValues: { reason: '' },
  });

  const waiveFineSubmit = async (values: WaiveFineRequest) => {
    if (!waiveTarget) return;
    try {
      await finesApi.waive(waiveTarget.id, values);
      toast.success(
        'Fine waived',
        `${formatCurrency(waiveTarget.amountCents)} waived for ${waiveTarget.user.fullName}.`,
      );
      setWaiveTarget(null);
      waiveForm.reset();
      refreshOps();
    } catch (err) {
      toast.fromError(err, 'Could not waive fine');
    }
  };

  const canModifyMember = (member: MemberListItem): boolean => {
    if (!currentUser || member.id === currentUser.id) return false;
    if (isAdmin) return true;
    return member.role === 'MEMBER';
  };

  const reservations = reservationsQuery.data?.items ?? [];
  const resMeta = reservationsQuery.data?.meta;
  const members = membersQuery.data?.items ?? [];
  const memMeta = membersQuery.data?.meta;
  const fines = finesQuery.data?.items ?? [];
  const fineMeta = finesQuery.data?.meta;
  const inspectedMember = memberDetailQuery.data;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-7">
        <p
          className="font-code text-xs font-semibold tracking-widest uppercase"
          style={{ color: 'var(--brand-accent-text)' }}
        >
          Staff Workspace
        </p>
        <h1
          className="font-editorial mt-1 text-3xl font-semibold"
          style={{ color: 'var(--text-primary)' }}
        >
          Operations Center
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Manage hold-shelf pickups, patron directory status controls, and fine settlements or
          waivers.
        </p>
      </div>

      {/* 3 Operations Tabs */}
      <div
        role="tablist"
        aria-label="Operations sections"
        className="mb-6 flex gap-2 overflow-x-auto border-b pb-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {(
          [
            { id: 'holds', label: 'Hold Shelf & Reservations', icon: CalendarClock },
            { id: 'members', label: 'Members Directory', icon: Users },
            { id: 'fines', label: 'Fines Management', icon: CreditCard },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
              style={{
                backgroundColor: active ? 'var(--brand-primary)' : 'var(--bg-surface)',
                color: active ? 'var(--brand-primary-fg)' : 'var(--text-secondary)',
                border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-subtle)'}`,
              }}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* ====================================================================
       * TAB 1: HOLD SHELF & RESERVATIONS
       * ==================================================================== */}
      {tab === 'holds' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="search"
                  value={resSearch}
                  onChange={(e) => {
                    setResSearch(e.target.value);
                    setResPage(1);
                  }}
                  placeholder="Search book or patron..."
                  className="archival-input !w-60 !py-1.5 !pl-9 text-xs"
                />
              </div>
              <select
                value={resStatus}
                onChange={(e) => {
                  setResStatus(e.target.value as ReservationStatus | '');
                  setResPage(1);
                }}
                aria-label="Filter reservations by status"
                className="archival-input !w-auto !py-1.5 text-xs"
              >
                <option value="">All Statuses</option>
                {RESERVATION_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={sweepMutation.isPending}
              onClick={() => sweepMutation.mutate()}
              className="btn-accent !py-2 text-xs"
            >
              {sweepMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              Sweep Expired Holds &amp; Overdue Loans
            </button>
          </div>

          {sweepResult && (
            <div
              className="archival-card grid grid-cols-2 gap-3 p-4 text-xs sm:grid-cols-4"
              style={{
                borderColor: 'var(--brand-accent)',
                backgroundColor: 'var(--brand-accent-soft)',
              }}
            >
              <div>
                <p style={{ color: 'var(--text-secondary)' }}>Expired Holds</p>
                <p className="font-code mt-0.5 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {sweepResult.expiredReservationsCount}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-secondary)' }}>Reassigned Next</p>
                <p className="font-code mt-0.5 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {sweepResult.reassignedReservationsCount}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-secondary)' }}>Released to Shelf</p>
                <p className="font-code mt-0.5 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {sweepResult.releasedCopiesCount}
                </p>
              </div>
              <div>
                <p style={{ color: 'var(--text-secondary)' }}>Flagged Overdue</p>
                <p className="font-code mt-0.5 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                  {sweepResult.markedOverdueLoansCount}
                </p>
              </div>
            </div>
          )}

          {reservationsQuery.isLoading ? (
            <TableSkeleton rows={5} cols={6} />
          ) : reservations.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-6 w-6" />}
              title="No reservations found"
              description="There are no hold-shelf or queued reservations matching your filter."
            />
          ) : (
            <>
              <div tabIndex={0} role="region" aria-label="Reservations table" className="table-wrapper">
                <table className="archival-table">
                  <thead>
                    <tr>
                      <th scope="col">Book</th>
                      <th scope="col">Patron</th>
                      <th scope="col">Status</th>
                      <th scope="col">Queue / Hold</th>
                      <th scope="col">Assigned Copy</th>
                      <th scope="col" className="text-right">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservations.map((res) => (
                      <tr key={res.id}>
                        <td>
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {res.book.title}
                          </p>
                          <p className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
                            {res.book.callNumber}
                          </p>
                        </td>
                        <td>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {res.user.fullName}
                          </p>
                          <p className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {res.user.cardNumber}
                          </p>
                        </td>
                        <td>
                          <ReservationStatusBadge status={res.status} />
                        </td>
                        <td className="text-xs">
                          {res.status === 'READY_FOR_PICKUP' ? (
                            <span style={{ color: 'var(--status-warning-text)' }}>
                              Until {formatDate(res.holdExpiresAt)} (
                              {formatHoldCountdown(res.holdExpiresAt)})
                            </span>
                          ) : (
                            <span className="font-code" style={{ color: 'var(--text-secondary)' }}>
                              Pos #{res.queuePosition}
                            </span>
                          )}
                        </td>
                        <td className="font-code text-xs">
                          {res.assignedCopy ? res.assignedCopy.barcode : '—'}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {res.status === 'READY_FOR_PICKUP' && (
                              <button
                                type="button"
                                disabled={fulfillMutation.isPending}
                                onClick={() => fulfillMutation.mutate(res.id)}
                                className="btn-primary !px-2.5 !py-1 text-xs"
                              >
                                <BookmarkCheck className="h-3.5 w-3.5" />
                                Confirm Pickup
                              </button>
                            )}
                            {(res.status === 'QUEUED' || res.status === 'READY_FOR_PICKUP') && (
                              <button
                                type="button"
                                disabled={cancelResMutation.isPending}
                                onClick={() => cancelResMutation.mutate(res.id)}
                                className="btn-danger !px-2.5 !py-1 text-xs"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {resMeta && (
                <Pagination
                  page={resMeta.page}
                  totalPages={resMeta.totalPages}
                  total={resMeta.total}
                  onPageChange={setResPage}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 2: MEMBERS DIRECTORY
       * ==================================================================== */}
      {tab === 'members' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                style={{ color: 'var(--text-muted)' }}
              />
              <input
                type="search"
                value={memSearch}
                onChange={(e) => {
                  setMemSearch(e.target.value);
                  setMemPage(1);
                }}
                placeholder="Search name, email, card..."
                className="archival-input !w-64 !py-1.5 !pl-9 text-xs"
              />
            </div>
            <select
              value={memRole}
              onChange={(e) => {
                setMemRole(e.target.value as UserRole | '');
                setMemPage(1);
              }}
              aria-label="Filter by role"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Roles</option>
              {USER_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select
              value={memStatus}
              onChange={(e) => {
                setMemStatus(e.target.value as UserStatus | '');
                setMemPage(1);
              }}
              aria-label="Filter by status"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              {USER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          {membersQuery.isLoading ? (
            <TableSkeleton rows={5} cols={6} />
          ) : members.length === 0 ? (
            <EmptyState icon={<Users className="h-6 w-6" />} title="No members matched" />
          ) : (
            <>
              <div tabIndex={0} role="region" aria-label="Members directory" className="table-wrapper">
                <table className="archival-table">
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col">Role &amp; Status</th>
                      <th scope="col">Loans / Overdue</th>
                      <th scope="col">Unpaid Fines</th>
                      <th scope="col" className="text-right">
                        Controls
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((m) => {
                      const modifiable = canModifyMember(m);
                      return (
                        <tr key={m.id}>
                          <td>
                            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                              {m.fullName}
                            </p>
                            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              <span className="font-code">{m.cardNumber}</span> · {m.email}
                            </p>
                          </td>
                          <td>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <UserRoleBadge role={m.role} />
                              <UserStatusBadge status={m.status} />
                            </div>
                          </td>
                          <td className="font-code text-xs">
                            <span>{m.activeLoanCount} active</span>
                            {m.overdueLoanCount > 0 && (
                              <span
                                className="ml-1.5 font-semibold"
                                style={{ color: 'var(--status-danger-text)' }}
                              >
                                ({m.overdueLoanCount} overdue)
                              </span>
                            )}
                          </td>
                          <td
                            className="font-code text-xs font-semibold"
                            style={{
                              color:
                                m.unpaidFineCents > 0
                                  ? 'var(--status-danger-text)'
                                  : 'var(--text-secondary)',
                            }}
                          >
                            {formatCurrency(m.unpaidFineCents)}
                          </td>
                          <td className="text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setInspectMemberId(m.id)}
                                className="btn-secondary !px-2.5 !py-1 text-xs"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Inspect
                              </button>
                              {modifiable && m.status !== 'ACTIVE' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusTarget({ member: m, nextStatus: 'ACTIVE' })
                                  }
                                  className="btn-primary !px-2.5 !py-1 text-xs"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  Activate
                                </button>
                              )}
                              {modifiable && m.status !== 'FROZEN' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusTarget({ member: m, nextStatus: 'FROZEN' })
                                  }
                                  className="btn-secondary !px-2.5 !py-1 text-xs"
                                >
                                  <Snowflake className="h-3.5 w-3.5" />
                                  Freeze
                                </button>
                              )}
                              {modifiable && m.status !== 'SUSPENDED' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStatusTarget({ member: m, nextStatus: 'SUSPENDED' })
                                  }
                                  className="btn-danger !px-2.5 !py-1 text-xs"
                                >
                                  <ShieldBan className="h-3.5 w-3.5" />
                                  Suspend
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {memMeta && (
                <Pagination
                  page={memMeta.page}
                  totalPages={memMeta.totalPages}
                  total={memMeta.total}
                  onPageChange={setMemPage}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* ====================================================================
       * TAB 3: FINES MANAGEMENT
       * ==================================================================== */}
      {tab === 'fines' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={fineStatus}
              onChange={(e) => {
                setFineStatus(e.target.value as FineStatus | '');
                setFinePage(1);
              }}
              aria-label="Filter fines by status"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              {FINE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={fineReason}
              onChange={(e) => {
                setFineReason(e.target.value as FineReason | '');
                setFinePage(1);
              }}
              aria-label="Filter fines by reason"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Reasons</option>
              {FINE_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          {finesQuery.isLoading ? (
            <TableSkeleton rows={5} cols={6} />
          ) : fines.length === 0 ? (
            <EmptyState
              icon={<CreditCard className="h-6 w-6" />}
              title="No fine records found"
              description="Adjust status or reason filters to inspect other fine records."
            />
          ) : (
            <>
              <div tabIndex={0} role="region" aria-label="Library fines table" className="table-wrapper">
                <table className="archival-table">
                  <thead>
                    <tr>
                      <th scope="col">Patron</th>
                      <th scope="col">Book / Barcode</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="text-right">
                        Settlement
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fines.map((fine) => (
                      <tr key={fine.id}>
                        <td>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {fine.user.fullName}
                          </p>
                          <p className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {fine.user.cardNumber}
                          </p>
                        </td>
                        <td>
                          <p className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                            {fine.loan.bookTitle}
                          </p>
                          <p className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {fine.loan.copyBarcode}
                          </p>
                        </td>
                        <td className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                          <FineReasonLabel reason={fine.reason} />
                          {fine.waiveReason && (
                            <p className="mt-0.5 italic" style={{ color: 'var(--text-muted)' }}>
                              Note: {fine.waiveReason}
                            </p>
                          )}
                        </td>
                        <td className="font-code font-semibold">
                          {formatCurrency(fine.amountCents)}
                        </td>
                        <td>
                          <FineStatusBadge status={fine.status} />
                        </td>
                        <td className="text-right">
                          {fine.status === 'UNPAID' ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={payFineMutation.isPending}
                                onClick={() => payFineMutation.mutate(fine.id)}
                                className="btn-primary !px-2.5 !py-1 text-xs"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  waiveForm.reset({ reason: '' });
                                  setWaiveTarget(fine);
                                }}
                                className="btn-secondary !px-2.5 !py-1 text-xs"
                              >
                                Waive
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              {fine.paidAt ? formatDate(fine.paidAt) : 'Waived'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {fineMeta && (
                <Pagination
                  page={fineMeta.page}
                  totalPages={fineMeta.totalPages}
                  total={fineMeta.total}
                  onPageChange={setFinePage}
                />
              )}
            </>
          )}
        </div>
      )}

      {/* Member Inspect Modal */}
      <Modal
        open={Boolean(inspectMemberId)}
        onClose={() => setInspectMemberId(null)}
        title="Patron Profile & Eligibility"
        subtitle={
          inspectedMember
            ? `${inspectedMember.fullName} · ${inspectedMember.cardNumber}`
            : 'Loading patron details...'
        }
        size="lg"
      >
        {memberDetailQuery.isLoading || !inspectedMember ? (
          <LoadingSpinner label="Loading patron record..." />
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <UserRoleBadge role={inspectedMember.role} />
              <UserStatusBadge status={inspectedMember.status} />
              <Badge tone={inspectedMember.eligibility.eligible ? 'success' : 'danger'}>
                {inspectedMember.eligibility.eligible ? 'Borrowing Eligible' : 'Borrowing Blocked'}
              </Badge>
            </div>

            <div
              className="rounded-xl border p-4"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-subtle)',
              }}
            >
              <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                5-Point Eligibility Checks
              </h2>
              <ul className="mt-2.5 space-y-1.5">
                {inspectedMember.eligibility.checks.map((c) => (
                  <li key={c.rule} className="flex items-start gap-2 text-xs">
                    {c.passed ? (
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--status-success-text)' }}
                      />
                    ) : (
                      <XCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--status-danger-text)' }}
                      />
                    )}
                    <span style={{ color: 'var(--text-primary)' }}>{c.message}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Recent Loans ({inspectedMember.recentLoans.length})
              </h2>
              {inspectedMember.recentLoans.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  No recent loans.
                </p>
              ) : (
                <ul className="space-y-2">
                  {inspectedMember.recentLoans.slice(0, 6).map((l) => (
                    <li
                      key={l.id}
                      className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div>
                        <p className="font-medium">{l.book.title}</p>
                        <p className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {l.copy.barcode} · Due {formatDate(l.dueAt)}
                        </p>
                      </div>
                      <LoanStatusBadge status={l.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Member Status Confirmation Modal */}
      <Modal
        open={Boolean(statusTarget)}
        onClose={() => {
          setStatusTarget(null);
          setStatusReason('');
        }}
        title={`Set Account to ${statusTarget?.nextStatus ?? ''}`}
        subtitle={
          statusTarget
            ? `${statusTarget.member.fullName} (${statusTarget.member.cardNumber})`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setStatusTarget(null);
                setStatusReason('');
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={updateStatusMutation.isPending}
              onClick={() => updateStatusMutation.mutate()}
              className={
                statusTarget?.nextStatus === 'SUSPENDED' ? 'btn-danger' : 'btn-primary'
              }
            >
              {updateStatusMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm {statusTarget?.nextStatus}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {statusTarget?.nextStatus === 'SUSPENDED'
              ? 'Suspending this account immediately revokes all active login sessions and prevents access until reactivated.'
              : statusTarget?.nextStatus === 'FROZEN'
                ? 'Freezing blocks new checkouts, renewals, and reservations while still allowing the patron to pay fines and cancel holds.'
                : 'Reactivating restores full borrowing and reservation privileges.'}
          </p>
          <div>
            <label htmlFor="status-reason" className="mb-1 block text-xs font-semibold uppercase">
              Audit Reason (Optional)
            </label>
            <textarea
              id="status-reason"
              rows={3}
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Document reason for audit trail..."
              className="archival-input"
            />
          </div>
        </div>
      </Modal>

      {/* Waive Fine Modal */}
      <Modal
        open={Boolean(waiveTarget)}
        onClose={() => setWaiveTarget(null)}
        title="Waive Patron Fine"
        subtitle={
          waiveTarget
            ? `${formatCurrency(waiveTarget.amountCents)} · ${waiveTarget.user.fullName} (${waiveTarget.loan.bookTitle})`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setWaiveTarget(null)}>
              Cancel
            </button>
            <button
              type="submit"
              form="waive-fine-form"
              disabled={waiveForm.formState.isSubmitting}
              className="btn-primary"
            >
              {waiveForm.formState.isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm Waiver
            </button>
          </>
        }
      >
        <form
          id="waive-fine-form"
          onSubmit={waiveForm.handleSubmit(waiveFineSubmit)}
          className="space-y-3"
          noValidate
        >
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            A written reason (minimum 3 characters) is required for financial audit compliance.
          </p>
          <div>
            <label htmlFor="waive-reason" className="mb-1 block text-xs font-semibold uppercase">
              Waiver Justification
            </label>
            <textarea
              id="waive-reason"
              rows={3}
              placeholder="First-time courtesy waiver / library closure grace period..."
              className="archival-input"
              aria-invalid={Boolean(waiveForm.formState.errors.reason)}
              {...waiveForm.register('reason')}
            />
            {waiveForm.formState.errors.reason && (
              <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                {waiveForm.formState.errors.reason.message}
              </p>
            )}
          </div>
        </form>
      </Modal>
    </div>
  );
}
