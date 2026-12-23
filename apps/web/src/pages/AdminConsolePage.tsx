import { zodResolver } from '@hookform/resolvers/zod';
import {
  AUDIT_ACTIONS,
  CreateStaffUserRequestSchema,
  UpdateLibraryPolicyRequestSchema,
  type AuditAction,
  type CreateStaffUserRequest,
  type UpdateLibraryPolicyRequest,
} from '@lms/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Loader2,
  Save,
  Shield,
  TrendingUp,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge, UserRoleBadge } from '../components/Badge';
import { EmptyState, LoadingSpinner, Pagination, TableSkeleton } from '../components/Feedback';
import { Modal } from '../components/Modal';
import { useToast } from '../components/ToastProvider';
import { useTheme } from '../contexts/ThemeContext';
import { adminApi } from '../lib/api';
import { formatCurrency, formatDateTime } from '../lib/format';

export function AdminConsolePage() {
  const { resolvedTheme } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [auditActionFilter, setAuditActionFilter] = useState<AuditAction | ''>('');
  const [auditTargetFilter, setAuditTargetFilter] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  const analyticsQuery = useQuery({
    queryKey: ['admin', 'analytics'],
    queryFn: () => adminApi.getAnalytics(),
  });

  const policyQuery = useQuery({
    queryKey: ['policy'],
    queryFn: () => adminApi.getPolicy(),
  });

  const auditQuery = useQuery({
    queryKey: [
      'admin',
      'audit-logs',
      { action: auditActionFilter, targetType: auditTargetFilter.trim(), page: auditPage },
    ],
    queryFn: () =>
      adminApi.getAuditLogs({
        action: auditActionFilter || undefined,
        targetType: auditTargetFilter.trim() || undefined,
        page: auditPage,
        pageSize: 15,
      }),
  });

  // Policy Form (strict numeric inputs via valueAsNumber: true)
  const policyForm = useForm<UpdateLibraryPolicyRequest>({
    resolver: zodResolver(UpdateLibraryPolicyRequestSchema),
    defaultValues: {
      maxConcurrentLoans: 5,
      loanPeriodDays: 14,
      maxRenewals: 2,
      renewalPeriodDays: 7,
      dailyOverdueFineCents: 50,
      maxUnpaidFineCents: 2000,
      reservationHoldDays: 3,
      blockLoanOnOverdue: true,
    },
  });

  useEffect(() => {
    const p = policyQuery.data?.policy;
    if (!p) return;
    policyForm.reset({
      maxConcurrentLoans: p.maxConcurrentLoans,
      loanPeriodDays: p.loanPeriodDays,
      maxRenewals: p.maxRenewals,
      renewalPeriodDays: p.renewalPeriodDays,
      dailyOverdueFineCents: p.dailyOverdueFineCents,
      maxUnpaidFineCents: p.maxUnpaidFineCents,
      reservationHoldDays: p.reservationHoldDays,
      blockLoanOnOverdue: p.blockLoanOnOverdue,
    });
  }, [policyQuery.data, policyForm]);

  const onPolicySubmit = async (values: UpdateLibraryPolicyRequest) => {
    try {
      await adminApi.updatePolicy(values);
      toast.success('Library policy saved', 'Updated circulation rules are now active.');
      void queryClient.invalidateQueries({ queryKey: ['policy'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    } catch (err) {
      toast.fromError(err, 'Could not update policy');
    }
  };

  const dailyFinePreview = policyForm.watch('dailyOverdueFineCents') ?? 0;
  const maxFinePreview = policyForm.watch('maxUnpaidFineCents') ?? 0;

  const isDark = resolvedTheme === 'dark';
  const chartColors = {
    primary: isDark ? '#34D399' : '#1B4332',
    accent: isDark ? '#E0A44B' : '#C88A2E',
    grid: isDark ? '#293730' : '#E7E2D9',
    text: isDark ? '#C8C2B7' : '#57534E',
    tooltipBg: isDark ? '#18201C' : '#FFFFFF',
    tooltipBorder: isDark ? '#3A4C43' : '#D4CDC0',
  };

  const analytics = analyticsQuery.data;
  const kpis = analytics?.kpis;
  const auditLogs = auditQuery.data?.items ?? [];
  const auditMeta = auditQuery.data?.meta;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p
            className="font-code text-xs font-semibold tracking-widest uppercase"
            style={{ color: 'var(--brand-accent-text)' }}
          >
            Administration &amp; Governance
          </p>
          <h1
            className="font-editorial mt-1 text-3xl font-semibold"
            style={{ color: 'var(--text-primary)' }}
          >
            Admin Console
          </h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Executive circulation analytics, dynamic borrowing policy controls, staff provisioning,
            and immutable audit logs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setStaffModalOpen(true)}
          className="btn-primary"
        >
          <UserPlus className="h-4 w-4" />
          Create Staff Account
        </button>
      </div>

      {/* 4 Executive KPI Cards */}
      {analyticsQuery.isLoading ? (
        <LoadingSpinner label="Compiling library analytics..." />
      ) : kpis ? (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="archival-card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Collection Holdings
                </span>
                <BookOpen className="h-4 w-4" style={{ color: 'var(--brand-primary-text)' }} />
              </div>
              <p className="font-code mt-2 text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
                {kpis.totalCopies}
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span className="font-code font-semibold">{kpis.totalBooks}</span> titles ·{' '}
                <span className="font-code font-semibold">{kpis.availableCopies}</span> available
              </p>
            </div>

            <div className="archival-card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Active Circulation
                </span>
                <TrendingUp className="h-4 w-4" style={{ color: 'var(--brand-primary-text)' }} />
              </div>
              <p className="font-code mt-2 text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
                {kpis.activeLoans}
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Utilization rate:{' '}
                <span className="font-code font-semibold" style={{ color: 'var(--brand-primary-text)' }}>
                  {kpis.utilizationRate.toFixed(1)}%
                </span>{' '}
                ({kpis.totalMembers} patrons)
              </p>
            </div>

            <div className="archival-card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Overdue Loans
                </span>
                <AlertTriangle className="h-4 w-4" style={{ color: 'var(--status-danger-text)' }} />
              </div>
              <p
                className="font-code mt-2 text-3xl font-bold"
                style={{
                  color:
                    kpis.overdueLoans > 0
                      ? 'var(--status-danger-text)'
                      : 'var(--text-primary)',
                }}
              >
                {kpis.overdueLoans}
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                Overdue rate:{' '}
                <span className="font-code font-semibold">{kpis.overdueRate.toFixed(1)}%</span>
              </p>
            </div>

            <div className="archival-card p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Queue &amp; Unpaid Fines
                </span>
                <CalendarClock className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
              </div>
              <p className="font-code mt-2 text-3xl font-bold" style={{ color: 'var(--text-primary)' }}>
                {kpis.activeReservations}
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span className="font-code font-semibold">{kpis.readyForPickupCount}</span> ready ·{' '}
                <span className="font-code font-semibold" style={{ color: 'var(--status-danger-text)' }}>
                  {formatCurrency(kpis.unpaidFinesCents)}
                </span>{' '}
                unpaid
              </p>
            </div>
          </section>

          {/* Charts Row */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* 30-Day Circulation Trend AreaChart */}
            <div className="archival-card p-5 lg:col-span-7">
              <h2 className="font-editorial text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                30-Day Borrow vs. Return Trend
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Daily circulation activity across all patron checkouts and desk returns
              </p>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={analytics.circulationTrend}
                    margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: chartColors.text }}
                      tickFormatter={(val: string) => val.slice(5)}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chartColors.text }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Area
                      type="monotone"
                      dataKey="checkouts"
                      name="Checkouts"
                      stroke={chartColors.primary}
                      fill={chartColors.primary}
                      fillOpacity={0.2}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="returns"
                      name="Returns"
                      stroke={chartColors.accent}
                      fill={chartColors.accent}
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Category Distribution BarChart */}
            <div className="archival-card p-5 lg:col-span-5">
              <h2 className="font-editorial text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                Holdings by Category
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Physical copies vs. active loans per collection
              </p>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={analytics.categoryDistribution}
                    margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={chartColors.grid} />
                    <XAxis
                      dataKey="categoryCode"
                      tick={{ fontSize: 11, fill: chartColors.text }}
                    />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chartColors.text }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: chartColors.tooltipBg,
                        borderColor: chartColors.tooltipBorder,
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      dataKey="copyCount"
                      name="Copies"
                      fill={chartColors.primary}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="activeLoanCount"
                      name="Active Loans"
                      fill={chartColors.accent}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>

          {/* Top Borrowed Books Leaderboard + Editable Policy Form */}
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            {/* Top Borrowed Books */}
            <div className="archival-card p-5 lg:col-span-5">
              <h2 className="font-editorial text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                Top Borrowed Titles
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Highest circulating volumes in the collection
              </p>
              <div className="mt-4 divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {analytics.topBooks.length === 0 ? (
                  <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    No circulation history yet.
                  </p>
                ) : (
                  analytics.topBooks.slice(0, 8).map((book, idx) => (
                    <div
                      key={book.bookId}
                      className="flex items-center justify-between gap-3 py-2.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="font-code flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold"
                          style={{
                            backgroundColor:
                              idx < 3 ? 'var(--brand-accent-soft)' : 'var(--bg-subtle)',
                            color:
                              idx < 3 ? 'var(--brand-accent-text)' : 'var(--text-muted)',
                          }}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>
                            {book.title}
                          </p>
                          <p className="truncate" style={{ color: 'var(--text-muted)' }}>
                            {book.author} · {book.categoryName}
                          </p>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <Badge tone="brand">
                          <span className="font-code">{book.loanCount}</span> loans
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Editable Library Policy Form */}
            <div className="archival-card p-5 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-editorial text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Global Circulation Policy
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Changes take effect immediately across checkout, renewal, hold, and fine engines.
                  </p>
                </div>
                {policyQuery.data?.policy.updatedAt && (
                  <span className="font-code text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Updated {formatDateTime(policyQuery.data.policy.updatedAt)}
                  </span>
                )}
              </div>

              <form
                onSubmit={policyForm.handleSubmit(onPolicySubmit)}
                className="mt-5 grid gap-4 sm:grid-cols-2"
                noValidate
              >
                <div>
                  <label htmlFor="pol-max-loans" className="mb-1 block text-xs font-semibold">
                    Max Concurrent Loans (1–50)
                  </label>
                  <input
                    id="pol-max-loans"
                    type="number"
                    min={1}
                    max={50}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.maxConcurrentLoans)}
                    {...policyForm.register('maxConcurrentLoans', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.maxConcurrentLoans && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.maxConcurrentLoans.message}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-loan-days" className="mb-1 block text-xs font-semibold">
                    Loan Period Days (1–180)
                  </label>
                  <input
                    id="pol-loan-days"
                    type="number"
                    min={1}
                    max={180}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.loanPeriodDays)}
                    {...policyForm.register('loanPeriodDays', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.loanPeriodDays && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.loanPeriodDays.message}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-max-renew" className="mb-1 block text-xs font-semibold">
                    Max Renewals (0–10)
                  </label>
                  <input
                    id="pol-max-renew"
                    type="number"
                    min={0}
                    max={10}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.maxRenewals)}
                    {...policyForm.register('maxRenewals', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.maxRenewals && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.maxRenewals.message}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-renew-days" className="mb-1 block text-xs font-semibold">
                    Renewal Extension Days (1–60)
                  </label>
                  <input
                    id="pol-renew-days"
                    type="number"
                    min={1}
                    max={60}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.renewalPeriodDays)}
                    {...policyForm.register('renewalPeriodDays', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.renewalPeriodDays && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.renewalPeriodDays.message}
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-daily-fine" className="mb-1 block text-xs font-semibold">
                    Daily Overdue Fine (cents)
                  </label>
                  <input
                    id="pol-daily-fine"
                    type="number"
                    min={0}
                    max={10000}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.dailyOverdueFineCents)}
                    {...policyForm.register('dailyOverdueFineCents', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.dailyOverdueFineCents ? (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.dailyOverdueFineCents.message}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Rate:{' '}
                      <span className="font-code">
                        {formatCurrency(Number(dailyFinePreview) || 0)}
                      </span>{' '}
                      / day
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-max-fine" className="mb-1 block text-xs font-semibold">
                    Max Unpaid Fine Threshold (cents)
                  </label>
                  <input
                    id="pol-max-fine"
                    type="number"
                    min={0}
                    max={100000}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.maxUnpaidFineCents)}
                    {...policyForm.register('maxUnpaidFineCents', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.maxUnpaidFineCents ? (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.maxUnpaidFineCents.message}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      Blocks checkout above{' '}
                      <span className="font-code">
                        {formatCurrency(Number(maxFinePreview) || 0)}
                      </span>
                    </p>
                  )}
                </div>

                <div>
                  <label htmlFor="pol-hold-days" className="mb-1 block text-xs font-semibold">
                    Reservation Hold Shelf Days (1–30)
                  </label>
                  <input
                    id="pol-hold-days"
                    type="number"
                    min={1}
                    max={30}
                    className="archival-input font-code"
                    aria-invalid={Boolean(policyForm.formState.errors.reservationHoldDays)}
                    {...policyForm.register('reservationHoldDays', { valueAsNumber: true })}
                  />
                  {policyForm.formState.errors.reservationHoldDays && (
                    <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                      {policyForm.formState.errors.reservationHoldDays.message}
                    </p>
                  )}
                </div>

                <div className="flex items-center pt-5">
                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-emerald-700"
                      {...policyForm.register('blockLoanOnOverdue')}
                    />
                    Block checkout when overdue loans exist
                  </label>
                </div>

                <div className="sm:col-span-2 flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={policyForm.formState.isSubmitting}
                    className="btn-primary"
                  >
                    {policyForm.formState.isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save Policy Configuration
                  </button>
                </div>
              </form>
            </div>
          </section>
        </>
      ) : null}

      {/* Audit Logs Section */}
      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5" style={{ color: 'var(--brand-primary-text)' }} />
            <div>
              <h2 className="font-editorial text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
                Audit Trail
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Immutable ledger of catalog, circulation, fine, account, and policy mutations
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={auditActionFilter}
              onChange={(e) => {
                setAuditActionFilter(e.target.value as AuditAction | '');
                setAuditPage(1);
              }}
              aria-label="Filter audit logs by action"
              className="archival-input !w-auto !py-1.5 text-xs"
            >
              <option value="">All Actions</option>
              {AUDIT_ACTIONS.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>
            <input
              type="search"
              value={auditTargetFilter}
              onChange={(e) => {
                setAuditTargetFilter(e.target.value);
                setAuditPage(1);
              }}
              placeholder="Target type (Book, Loan, Fine...)"
              aria-label="Filter audit logs by target type"
              className="archival-input !w-52 !py-1.5 text-xs"
            />
          </div>
        </div>

        {auditQuery.isLoading ? (
          <TableSkeleton rows={5} cols={5} />
        ) : auditLogs.length === 0 ? (
          <EmptyState title="No audit logs found" description="Try broadening your action filter." />
        ) : (
          <>
            <div tabIndex={0} role="region" aria-label="Audit logs table" className="table-wrapper">
              <table className="archival-table">
                <thead>
                  <tr>
                    <th scope="col">Timestamp</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Target</th>
                    <th scope="col" className="text-right">
                      Metadata
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => {
                    const isExpanded = expandedAuditId === log.id;
                    let prettyMeta = log.metadataJson;
                    try {
                      prettyMeta = JSON.stringify(JSON.parse(log.metadataJson), null, 2);
                    } catch {
                      // keep raw string
                    }
                    return (
                      <tr key={log.id}>
                        <td className="font-code text-xs whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-medium" style={{ color: 'var(--text-primary)' }}>
                              {log.actorName ?? 'System'}
                            </span>
                            {log.actorRole && <UserRoleBadge role={log.actorRole} />}
                          </div>
                        </td>
                        <td>
                          <Badge tone="neutral">
                            <span className="font-code text-[11px]">{log.action}</span>
                          </Badge>
                        </td>
                        <td className="font-code text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {log.targetType}:{log.targetId.slice(0, 12)}
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedAuditId(isExpanded ? null : log.id)}
                            className="btn-secondary !px-2.5 !py-1 text-xs"
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? (
                              <>
                                Hide <ChevronUp className="h-3.5 w-3.5" />
                              </>
                            ) : (
                              <>
                                Inspect <ChevronDown className="h-3.5 w-3.5" />
                              </>
                            )}
                          </button>
                          {isExpanded && (
                            <pre
                              className="font-code mt-2 max-w-md overflow-x-auto rounded-lg border p-2.5 text-left text-[11px]"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {prettyMeta}
                            </pre>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {auditMeta && (
              <Pagination
                page={auditMeta.page}
                totalPages={auditMeta.totalPages}
                total={auditMeta.total}
                onPageChange={setAuditPage}
              />
            )}
          </>
        )}
      </section>

      {/* Staff Account Provisioning Modal */}
      <CreateStaffModal
        open={staffModalOpen}
        onClose={() => setStaffModalOpen(false)}
        onCreated={() => {
          void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
          void queryClient.invalidateQueries({ queryKey: ['staff', 'members'] });
        }}
      />
    </div>
  );
}

function CreateStaffModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const toast = useToast();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateStaffUserRequest>({
    resolver: zodResolver(CreateStaffUserRequestSchema),
    defaultValues: { fullName: '', email: '', password: '', role: 'LIBRARIAN' },
  });

  const onSubmit = async (values: CreateStaffUserRequest) => {
    try {
      const res = await adminApi.createStaffUser(values);
      toast.success(
        'Staff account provisioned',
        `${res.user.fullName} (${res.user.role}) assigned card ${res.user.cardNumber}.`,
      );
      reset();
      onCreated();
      onClose();
    } catch (err) {
      toast.fromError(err, 'Could not create staff account');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Provision Staff Account"
      subtitle="Create a Librarian or Administrator account with automatic staff card numbering."
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="create-staff-form"
            disabled={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Account
          </button>
        </>
      }
    >
      <form
        id="create-staff-form"
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4"
        noValidate
      >
        <div>
          <label htmlFor="staff-fullname" className="mb-1 block text-xs font-semibold uppercase">
            Full Name
          </label>
          <input
            id="staff-fullname"
            placeholder="Clara Oswald"
            className="archival-input"
            aria-invalid={Boolean(errors.fullName)}
            {...register('fullName')}
          />
          {errors.fullName && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.fullName.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="staff-email" className="mb-1 block text-xs font-semibold uppercase">
            Email Address
          </label>
          <input
            id="staff-email"
            type="email"
            placeholder="clara@library.local"
            className="archival-input"
            aria-invalid={Boolean(errors.email)}
            {...register('email')}
          />
          {errors.email && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.email.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="staff-password" className="mb-1 block text-xs font-semibold uppercase">
            Initial Password
          </label>
          <input
            id="staff-password"
            type="password"
            placeholder="At least 8 characters"
            className="archival-input"
            aria-invalid={Boolean(errors.password)}
            {...register('password')}
          />
          {errors.password && (
            <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
              {errors.password.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="staff-role" className="mb-1 block text-xs font-semibold uppercase">
            Assigned Role
          </label>
          <select id="staff-role" className="archival-input" {...register('role')}>
            <option value="LIBRARIAN">Librarian (LIB-XXXX)</option>
            <option value="ADMIN">System Administrator (ADM-XXXX)</option>
          </select>
        </div>
      </form>
    </Modal>
  );
}
