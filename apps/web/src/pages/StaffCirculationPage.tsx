import {
  COPY_CONDITIONS,
  LOAN_STATUSES,
  type CopyCondition,
  type LoanDetail,
  type LoanStatus,
  type ReturnResponse,
} from '@lms/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Search,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import {
  Badge,
  CopyStatusBadge,
  LoanStatusBadge,
  UserStatusBadge,
} from '../components/Badge';
import { EmptyState, Pagination, TableSkeleton } from '../components/Feedback';
import { Modal } from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { booksApi, circulationApi, membersApi } from '../lib/api';
import { formatCurrency, formatDate, formatDueCountdown } from '../lib/format';

export function StaffCirculationPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  // --- Quick Checkout State ---
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [checkoutBarcode, setCheckoutBarcode] = useState('');
  const [checkoutBookId, setCheckoutBookId] = useState('');
  const [lastCheckoutReceipt, setLastCheckoutReceipt] = useState<{
    bookTitle: string;
    barcode: string;
    memberName: string;
    cardNumber: string;
    dueAt: string;
  } | null>(null);

  // --- Quick Return State ---
  const [returnBarcode, setReturnBarcode] = useState('');
  const [returnCondition, setReturnCondition] = useState<CopyCondition | ''>('');
  const [lastReturnResult, setLastReturnResult] = useState<ReturnResponse | null>(null);

  // --- Loans Table Filters & Report Lost Modal ---
  const [loanSearch, setLoanSearch] = useState('');
  const [loanStatusFilter, setLoanStatusFilter] = useState<LoanStatus | ''>('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [loanPage, setLoanPage] = useState(1);
  const [reportLostLoan, setReportLostLoan] = useState<LoanDetail | null>(null);
  const [lostFineCentsInput, setLostFineCentsInput] = useState('5000');
  const [lostNotes, setLostNotes] = useState('');

  // Live Member Lookup
  const memberSearchQuery = useQuery({
    queryKey: ['staff', 'members', 'lookup', memberSearch.trim()],
    queryFn: () => membersApi.list({ q: memberSearch.trim(), page: 1, pageSize: 6 }),
    enabled: memberSearch.trim().length >= 2,
  });

  const memberDetailQuery = useQuery({
    queryKey: ['staff', 'member', selectedMemberId],
    queryFn: () => membersApi.get(selectedMemberId ?? ''),
    enabled: Boolean(selectedMemberId),
  });

  // Available Books for optional selector
  const availableBooksQuery = useQuery({
    queryKey: ['staff', 'books', 'available-select'],
    queryFn: () => booksApi.list({ availableOnly: true, page: 1, pageSize: 50, sort: 'title_asc' }),
  });

  // Loans Table Query
  const loansQuery = useQuery({
    queryKey: [
      'staff',
      'loans',
      { q: loanSearch.trim(), status: loanStatusFilter, overdueOnly, page: loanPage },
    ],
    queryFn: () =>
      circulationApi.listLoans({
        q: loanSearch.trim() || undefined,
        status: loanStatusFilter || undefined,
        overdueOnly: overdueOnly ? true : undefined,
        page: loanPage,
        pageSize: 15,
      }),
  });

  const refreshCirculationData = () => {
    void queryClient.invalidateQueries({ queryKey: ['staff'] });
    void queryClient.invalidateQueries({ queryKey: ['books'] });
    void queryClient.invalidateQueries({ queryKey: ['my'] });
    void queryClient.invalidateQueries({ queryKey: ['admin'] });
  };

  // Checkout Mutation
  const checkoutMutation = useMutation({
    mutationFn: () => {
      const cardNumber = memberDetailQuery.data?.cardNumber ?? memberSearch.trim();
      if (!cardNumber) {
        throw new Error('Select a patron or enter a member card number');
      }
      if (!checkoutBarcode.trim() && !checkoutBookId) {
        throw new Error('Enter a copy barcode or choose a book');
      }
      return circulationApi.checkout({
        memberCardNumber: cardNumber,
        barcode: checkoutBarcode.trim() || undefined,
        bookId: checkoutBarcode.trim() ? undefined : checkoutBookId || undefined,
      });
    },
    onSuccess: (res) => {
      setLastCheckoutReceipt({
        bookTitle: res.loan.book.title,
        barcode: res.copy.barcode,
        memberName: res.loan.user.fullName,
        cardNumber: res.loan.user.cardNumber,
        dueAt: res.loan.dueAt,
      });
      setCheckoutBarcode('');
      setCheckoutBookId('');
      toast.success(
        'Checkout complete',
        `${res.loan.book.title} (${res.copy.barcode}) issued to ${res.loan.user.fullName}`,
      );
      refreshCirculationData();
    },
    onError: (err) => toast.fromError(err, 'Checkout blocked'),
  });

  // Return Mutation
  const returnMutation = useMutation({
    mutationFn: (payload: { barcode?: string; loanId?: string; condition?: CopyCondition }) =>
      circulationApi.returnCopy(payload),
    onSuccess: (res) => {
      setLastReturnResult(res);
      setReturnBarcode('');
      setReturnCondition('');
      if (res.assignedReservation) {
        toast.warning(
          'Hold Shelf Alert!',
          `Copy ${res.copy.barcode} assigned to ${res.assignedReservation.userFullName} (${res.assignedReservation.userCardNumber}).`,
        );
      } else if (res.fine) {
        toast.warning(
          'Returned with overdue fine',
          `Fine of ${formatCurrency(res.fine.amountCents)} assessed.`,
        );
      } else {
        toast.success('Book returned', `Copy ${res.copy.barcode} returned to shelf.`);
      }
      refreshCirculationData();
    },
    onError: (err) => toast.fromError(err, 'Return failed'),
  });

  // Renew Mutation
  const renewMutation = useMutation({
    mutationFn: (loanId: string) => circulationApi.renewLoan(loanId),
    onSuccess: (res) => {
      toast.success('Loan renewed', `New due date: ${formatDate(res.loan.dueAt)}`);
      refreshCirculationData();
    },
    onError: (err) => toast.fromError(err, 'Renewal blocked'),
  });

  // Report Lost Mutation
  const reportLostMutation = useMutation({
    mutationFn: () => {
      if (!reportLostLoan) throw new Error('No loan selected');
      const parsedCents = Number.parseInt(lostFineCentsInput, 10);
      return circulationApi.reportLost(reportLostLoan.id, {
        replacementFineCents: Number.isFinite(parsedCents) && parsedCents >= 0 ? parsedCents : 5000,
        notes: lostNotes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      toast.warning(
        'Copy marked lost',
        `Replacement fine of ${formatCurrency(res.fine.amountCents)} assessed.`,
      );
      setReportLostLoan(null);
      setLostNotes('');
      setLostFineCentsInput('5000');
      refreshCirculationData();
    },
    onError: (err) => toast.fromError(err, 'Could not report lost'),
  });

  const memberDetail = memberDetailQuery.data;
  const searchCandidates = memberSearchQuery.data?.items ?? [];
  const loans = loansQuery.data?.items ?? [];
  const loanMeta = loansQuery.data?.meta;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Page Header */}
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
          Circulation Desk
        </h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          High-speed checkout with live 5-point patron eligibility verification and automated return
          pipeline with hold-shelf routing.
        </p>
      </div>

      {/* Dual-Pane Quick Desk */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* LEFT PANE: Quick Checkout */}
        <section className="archival-card flex flex-col p-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--brand-primary-soft)',
                color: 'var(--brand-primary-text)',
              }}
            >
              <ArrowUpRight className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-editorial text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
                Quick Checkout
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Look up patron card and scan copy barcode or choose a title
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            {/* Member Card Lookup */}
            <div>
              <label
                htmlFor="desk-member-search"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                style={{ color: 'var(--text-secondary)' }}
              >
                Patron Card Number or Name
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  id="desk-member-search"
                  type="text"
                  value={memberSearch}
                  onChange={(e) => {
                    setMemberSearch(e.target.value);
                    if (selectedMemberId) setSelectedMemberId(null);
                  }}
                  placeholder="Type MEM-1001, Alice, Bob..."
                  className="archival-input !pl-9"
                />
              </div>

              {/* Lookup suggestions */}
              {memberSearch.trim().length >= 2 && !selectedMemberId && searchCandidates.length > 0 && (
                <div
                  className="mt-1.5 divide-y overflow-hidden rounded-xl border"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-subtle)',
                  }}
                >
                  {searchCandidates.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMemberId(m.id);
                        setMemberSearch(m.cardNumber);
                      }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:opacity-85"
                    >
                      <div>
                        <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {m.fullName}
                        </span>{' '}
                        <span className="font-code" style={{ color: 'var(--text-muted)' }}>
                          ({m.cardNumber})
                        </span>
                      </div>
                      <UserStatusBadge status={m.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live 5-Point Eligibility Card */}
            {memberDetail && (
              <div
                className="rounded-xl border p-4"
                style={{
                  borderColor: memberDetail.eligibility.eligible
                    ? 'var(--status-success-border)'
                    : 'var(--status-danger-border)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <UserCheck
                      className="h-4 w-4"
                      style={{ color: 'var(--brand-primary-text)' }}
                    />
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {memberDetail.fullName}
                    </span>
                    <span className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
                      {memberDetail.cardNumber}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <UserStatusBadge status={memberDetail.status} />
                    <Badge tone={memberDetail.eligibility.eligible ? 'success' : 'danger'}>
                      {memberDetail.eligibility.eligible ? 'Eligible' : 'Blocked'}
                    </Badge>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Loans</span>
                    <p className="font-code font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {memberDetail.eligibility.activeLoanCount}/
                      {memberDetail.eligibility.maxConcurrentLoans}
                    </p>
                  </div>
                  <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Unpaid Fines</span>
                    <p
                      className="font-code font-semibold"
                      style={{
                        color:
                          memberDetail.eligibility.unpaidFineCents > 0
                            ? 'var(--status-danger-text)'
                            : 'var(--text-primary)',
                      }}
                    >
                      {formatCurrency(memberDetail.eligibility.unpaidFineCents)}
                    </p>
                  </div>
                  <div className="rounded-lg p-2" style={{ backgroundColor: 'var(--bg-surface)' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Overdue</span>
                    <p
                      className="font-code font-semibold"
                      style={{
                        color:
                          memberDetail.eligibility.overdueLoanCount > 0
                            ? 'var(--status-danger-text)'
                            : 'var(--text-primary)',
                      }}
                    >
                      {memberDetail.eligibility.overdueLoanCount}
                    </p>
                  </div>
                </div>

                <ul className="mt-3 space-y-1.5">
                  {memberDetail.eligibility.checks.map((chk) => (
                    <li key={chk.rule} className="flex items-start gap-2 text-xs">
                      {chk.passed ? (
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
                      <span
                        style={{
                          color: chk.passed
                            ? 'var(--text-secondary)'
                            : 'var(--status-danger-text)',
                        }}
                      >
                        {chk.message}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Barcode OR Book Selector */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="desk-checkout-barcode"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Copy Barcode
                </label>
                <input
                  id="desk-checkout-barcode"
                  type="text"
                  value={checkoutBarcode}
                  onChange={(e) => setCheckoutBarcode(e.target.value.toUpperCase())}
                  placeholder="e.g. BC-0001"
                  className="archival-input font-code"
                />
              </div>
              <div>
                <label
                  htmlFor="desk-checkout-book"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Or Pick Available Book
                </label>
                <select
                  id="desk-checkout-book"
                  value={checkoutBookId}
                  onChange={(e) => {
                    setCheckoutBookId(e.target.value);
                    if (e.target.value) setCheckoutBarcode('');
                  }}
                  className="archival-input"
                >
                  <option value="">Select title...</option>
                  {(availableBooksQuery.data?.items ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} ({b.availableCopies} avail)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={checkoutMutation.isPending}
              onClick={() => checkoutMutation.mutate()}
              className="btn-primary w-full !py-2.5"
            >
              {checkoutMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUpRight className="h-4 w-4" />
              )}
              Complete Checkout
            </button>

            {lastCheckoutReceipt && (
              <div
                className="rounded-xl border p-4 text-xs"
                style={{
                  backgroundColor: 'var(--status-success-bg)',
                  borderColor: 'var(--status-success-border)',
                  color: 'var(--status-success-text)',
                }}
              >
                <p className="font-semibold">Checkout Confirmed</p>
                <p className="mt-1">
                  <strong>{lastCheckoutReceipt.bookTitle}</strong> (
                  <span className="font-code">{lastCheckoutReceipt.barcode}</span>) issued to{' '}
                  {lastCheckoutReceipt.memberName} (
                  <span className="font-code">{lastCheckoutReceipt.cardNumber}</span>). Due{' '}
                  <strong>{formatDate(lastCheckoutReceipt.dueAt)}</strong>.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANE: Quick Return */}
        <section className="archival-card flex flex-col p-6">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--brand-accent-soft)',
                color: 'var(--brand-accent-text)',
              }}
            >
              <ArrowDownLeft className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-editorial text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
                Quick Return
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Scan barcode or return directly from the active loans ledger below
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="desk-return-barcode"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Copy Barcode to Return
                </label>
                <input
                  id="desk-return-barcode"
                  type="text"
                  value={returnBarcode}
                  onChange={(e) => setReturnBarcode(e.target.value.toUpperCase())}
                  placeholder="Scan or type e.g. BC-0010"
                  className="archival-input font-code"
                />
              </div>
              <div>
                <label
                  htmlFor="desk-return-condition"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Condition (Opt)
                </label>
                <select
                  id="desk-return-condition"
                  value={returnCondition}
                  onChange={(e) => setReturnCondition(e.target.value as CopyCondition | '')}
                  className="archival-input"
                >
                  <option value="">Unchanged</option>
                  {COPY_CONDITIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={returnMutation.isPending || !returnBarcode.trim()}
              onClick={() =>
                returnMutation.mutate({
                  barcode: returnBarcode.trim(),
                  condition: returnCondition || undefined,
                })
              }
              className="btn-accent w-full !py-2.5"
            >
              {returnMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowDownLeft className="h-4 w-4" />
              )}
              Process Return
            </button>

            {/* Structured Return Result Card */}
            {lastReturnResult ? (
              <div
                className="space-y-3 rounded-xl border p-4"
                style={{
                  borderColor: 'var(--border-strong)',
                  backgroundColor: 'var(--bg-subtle)',
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p
                      className="font-code text-[11px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--status-success-text)' }}
                    >
                      Return Processed
                    </p>
                    <h3 className="font-editorial text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {lastReturnResult.loan.book.title}
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Copy <span className="font-code font-semibold">{lastReturnResult.copy.barcode}</span>{' '}
                      returned by {lastReturnResult.loan.user.fullName} (
                      <span className="font-code">{lastReturnResult.loan.user.cardNumber}</span>)
                    </p>
                  </div>
                  <CopyStatusBadge status={lastReturnResult.copy.status} />
                </div>

                {/* Overdue Fine Alert */}
                {lastReturnResult.fine && (
                  <div
                    className="flex items-start gap-2.5 rounded-lg border p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--status-danger-bg)',
                      borderColor: 'var(--status-danger-border)',
                      color: 'var(--status-danger-text)',
                    }}
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-bold">
                        Overdue Fine Assessed:{' '}
                        <span className="font-code">
                          {formatCurrency(lastReturnResult.fine.amountCents)}
                        </span>
                      </p>
                      <p className="mt-0.5">
                        A fine record has been added to {lastReturnResult.loan.user.fullName}&apos;s
                        account and a notification was dispatched.
                      </p>
                    </div>
                  </div>
                )}

                {/* Hold Shelf Alert */}
                {lastReturnResult.assignedReservation ? (
                  <div
                    className="flex items-start gap-2.5 rounded-lg border-2 p-3.5 text-xs"
                    style={{
                      backgroundColor: 'var(--status-warning-bg)',
                      borderColor: 'var(--brand-accent)',
                      color: 'var(--status-warning-text)',
                    }}
                    role="alert"
                  >
                    <BookmarkCheck className="mt-0.5 h-5 w-5 shrink-0" />
                    <div>
                      <p className="text-sm font-bold uppercase tracking-wide">
                        Hold Shelf Alert — Route to Pickup Shelf!
                      </p>
                      <p className="mt-1">
                        Copy{' '}
                        <span className="font-code font-bold">
                          {lastReturnResult.copy.barcode}
                        </span>{' '}
                        has been automatically reserved for{' '}
                        <strong>{lastReturnResult.assignedReservation.userFullName}</strong> (
                        <span className="font-code">
                          {lastReturnResult.assignedReservation.userCardNumber}
                        </span>
                        ). Hold expires{' '}
                        <strong>{formatDate(lastReturnResult.assignedReservation.holdExpiresAt)}</strong>.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div
                    className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--status-success-bg)',
                      borderColor: 'var(--status-success-border)',
                      color: 'var(--status-success-text)',
                    }}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    No queued reservations — return copy directly to general stacks.
                  </div>
                )}
              </div>
            ) : (
              <div
                className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Return results, automatic overdue fine calculations, and Hold Shelf routing
                  alerts will appear here immediately upon check-in.
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Active & Overdue Circulation Ledger */}
      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-editorial text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
              Circulation Ledger
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Filter active, overdue, or historical loans with one-click Return, Renew, and Report
              Lost actions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              value={loanSearch}
              onChange={(e) => {
                setLoanSearch(e.target.value);
                setLoanPage(1);
              }}
              placeholder="Search title, patron, barcode..."
              aria-label="Search loans"
              className="archival-input !w-56 !py-1.5 text-xs"
            />
            <select
              value={loanStatusFilter}
              onChange={(e) => {
                setLoanStatusFilter(e.target.value as LoanStatus | '');
                setLoanPage(1);
              }}
              aria-label="Filter by loan status"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Statuses</option>
              {LOAN_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <label
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium"
              style={{
                borderColor: overdueOnly ? 'var(--status-danger-border)' : 'var(--border-subtle)',
                backgroundColor: overdueOnly ? 'var(--status-danger-bg)' : 'var(--bg-surface)',
                color: overdueOnly ? 'var(--status-danger-text)' : 'var(--text-secondary)',
              }}
            >
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => {
                  setOverdueOnly(e.target.checked);
                  setLoanPage(1);
                }}
              />
              Overdue Only
            </label>
          </div>
        </div>

        {loansQuery.isLoading ? (
          <TableSkeleton rows={6} cols={6} />
        ) : loans.length === 0 ? (
          <EmptyState
            title="No loans match the current filters"
            description="Adjust your search or status filter to view other circulation records."
          />
        ) : (
          <>
            <div tabIndex={0} role="region" aria-label="Circulation loans ledger" className="table-wrapper">
              <table className="archival-table">
                <thead>
                  <tr>
                    <th scope="col">Book / Barcode</th>
                    <th scope="col">Patron</th>
                    <th scope="col">Borrowed / Due</th>
                    <th scope="col">Status</th>
                    <th scope="col">Renewals</th>
                    <th scope="col" className="text-right">
                      Desk Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {loans.map((loan) => {
                    const isOpen = loan.status === 'ACTIVE' || loan.status === 'OVERDUE';
                    const countdown = formatDueCountdown(loan.dueAt);
                    return (
                      <tr key={loan.id}>
                        <td>
                          <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {loan.book.title}
                          </p>
                          <p className="font-code text-xs" style={{ color: 'var(--text-muted)' }}>
                            {loan.copy.barcode}
                          </p>
                        </td>
                        <td>
                          <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {loan.user.fullName}
                          </p>
                          <p className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {loan.user.cardNumber}
                          </p>
                        </td>
                        <td className="text-xs">
                          <p style={{ color: 'var(--text-secondary)' }}>
                            Due{' '}
                            <span
                              className="font-semibold"
                              style={{
                                color:
                                  isOpen && (loan.isOverdue || countdown.isOverdue)
                                    ? 'var(--status-danger-text)'
                                    : 'var(--text-primary)',
                              }}
                            >
                              {formatDate(loan.dueAt)}
                            </span>
                          </p>
                          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {isOpen
                              ? countdown.label
                              : loan.returnedAt
                                ? `Returned ${formatDate(loan.returnedAt)}`
                                : 'Closed'}
                          </p>
                        </td>
                        <td>
                          <LoanStatusBadge status={loan.status} />
                        </td>
                        <td className="font-code text-xs">{loan.renewalCount}</td>
                        <td className="text-right">
                          {isOpen ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={returnMutation.isPending}
                                onClick={() => returnMutation.mutate({ loanId: loan.id })}
                                className="btn-primary !px-2.5 !py-1 text-xs"
                              >
                                Return
                              </button>
                              <button
                                type="button"
                                disabled={renewMutation.isPending}
                                onClick={() => renewMutation.mutate(loan.id)}
                                className="btn-secondary !px-2.5 !py-1 text-xs"
                                title="Renew loan"
                              >
                                <RefreshCw className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReportLostLoan(loan);
                                  setLostFineCentsInput('5000');
                                  setLostNotes('');
                                }}
                                className="btn-danger !px-2.5 !py-1 text-xs"
                              >
                                Lost
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                              —
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {loanMeta && (
              <Pagination
                page={loanMeta.page}
                totalPages={loanMeta.totalPages}
                total={loanMeta.total}
                onPageChange={setLoanPage}
              />
            )}
          </>
        )}
      </section>

      {/* Report Lost Modal */}
      <Modal
        open={Boolean(reportLostLoan)}
        onClose={() => setReportLostLoan(null)}
        title="Report Copy Lost"
        subtitle={
          reportLostLoan
            ? `${reportLostLoan.book.title} (${reportLostLoan.copy.barcode}) · ${reportLostLoan.user.fullName}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setReportLostLoan(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={reportLostMutation.isPending}
              onClick={() => reportLostMutation.mutate()}
              className="btn-danger"
            >
              {reportLostMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm Lost &amp; Assess Fine
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Marking this loan as lost transitions the physical copy to <span className="font-code">LOST</span>{' '}
            and assesses a replacement fine on the patron&apos;s account.
          </p>
          <div>
            <label
              htmlFor="lost-fine-cents"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--text-secondary)' }}
            >
              Replacement Fine (in cents)
            </label>
            <input
              id="lost-fine-cents"
              type="number"
              min={0}
              max={500000}
              value={lostFineCentsInput}
              onChange={(e) => setLostFineCentsInput(e.target.value)}
              className="archival-input font-code"
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Equivalent to{' '}
              <span className="font-code font-semibold">
                {formatCurrency(Math.max(0, Number.parseInt(lostFineCentsInput || '0', 10) || 0))}
              </span>{' '}
              (default $50.00).
            </p>
          </div>
          <div>
            <label
              htmlFor="lost-notes"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--text-secondary)' }}
            >
              Notes (Optional)
            </label>
            <textarea
              id="lost-notes"
              rows={3}
              value={lostNotes}
              onChange={(e) => setLostNotes(e.target.value)}
              placeholder="Patron reported copy lost during travel..."
              className="archival-input"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
