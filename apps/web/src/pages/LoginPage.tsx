import { zodResolver } from '@hookform/resolvers/zod';
import { LoginRequestSchema, type LoginRequest } from '@lms/shared';
import { ArrowRight, KeyRound, Library, Loader2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { UserRoleBadge } from '../components/Badge';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError } from '../lib/api';

const DEMO_ACCOUNTS = [
  {
    label: 'System Administrator',
    email: 'admin@library.local',
    password: 'Admin123!',
    card: 'ADM-0001',
    role: 'ADMIN' as const,
    note: 'Full analytics, policy & audit control',
  },
  {
    label: 'Head Librarian',
    email: 'librarian@library.local',
    password: 'Librarian123!',
    card: 'LIB-0001',
    role: 'LIBRARIAN' as const,
    note: 'Circulation desk, cataloging & operations',
  },
  {
    label: 'Alice Reader',
    email: 'alice@reader.local',
    password: 'Reader123!',
    card: 'MEM-1001',
    role: 'MEMBER' as const,
    note: 'Active loans, reservation #1 & favorites',
  },
  {
    label: 'Bob Reader (Overdue)',
    email: 'bob@reader.local',
    password: 'Reader123!',
    card: 'MEM-1002',
    role: 'MEMBER' as const,
    note: 'Has overdue loan & unpaid fine to settle',
  },
  {
    label: 'Charlie Reader (Queued)',
    email: 'charlie@reader.local',
    password: 'Reader123!',
    card: 'MEM-1003',
    role: 'MEMBER' as const,
    note: 'Reservation queue position #2 sample',
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = (location.state as { from?: string } | null)?.from;

  const [serverError, setServerError] = useState<string | null>(null);
  const [signingInDemo, setSigningInDemo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginRequest>({
    resolver: zodResolver(LoginRequestSchema),
    defaultValues: { email: '', password: '' },
  });

  const isFromPathAllowedForRole = (path: string, role: string): boolean => {
    if (!path.startsWith('/') || path.startsWith('//')) return false;
    if (path === '/login' || path === '/register') return false;
    if (path.startsWith('/admin') && role !== 'ADMIN') return false;
    if (path.startsWith('/staff') && role !== 'LIBRARIAN' && role !== 'ADMIN') return false;
    return true;
  };

  const redirectAfterLogin = (role: string, useDefaultRoute = false) => {
    if (!useDefaultRoute && fromPath && isFromPathAllowedForRole(fromPath, role)) {
      navigate(fromPath, { replace: true });
      return;
    }
    if (role === 'ADMIN') {
      navigate('/admin', { replace: true });
    } else if (role === 'LIBRARIAN') {
      navigate('/staff/circulation', { replace: true });
    } else {
      navigate('/my', { replace: true });
    }
  };

  const onSubmit = async (data: LoginRequest) => {
    setServerError(null);
    try {
      const user = await login(data);
      toast.success(`Welcome back, ${user.fullName}`, `Signed in with card ${user.cardNumber}`);
      redirectAfterLogin(user.role);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.friendlyMessage);
      } else {
        setServerError('Unable to sign in. Please try again.');
      }
    }
  };

  const handleDemoSignIn = async (demo: (typeof DEMO_ACCOUNTS)[number]) => {
    setServerError(null);
    setValue('email', demo.email, { shouldValidate: true });
    setValue('password', demo.password, { shouldValidate: true });
    setSigningInDemo(demo.email);
    try {
      const user = await login({ email: demo.email, password: demo.password });
      toast.success(`Signed in as ${user.fullName}`, `${user.role} · ${user.cardNumber}`);
      redirectAfterLogin(user.role, true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.friendlyMessage);
      } else {
        setServerError('Unable to sign in with demo account.');
      }
    } finally {
      setSigningInDemo(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="archival-card grid overflow-hidden lg:grid-cols-12">
        {/* Left Editorial Column */}
        <div
          className="relative flex flex-col justify-between p-8 lg:col-span-5 lg:p-10"
          style={{
            backgroundColor: 'var(--brand-primary)',
            color: 'var(--brand-primary-fg)',
          }}
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <Library className="h-3.5 w-3.5" style={{ color: '#e0a44b' }} />
              Athenaeum Patron &amp; Staff Portal
            </div>
            <h1 className="font-editorial mt-6 text-3xl leading-tight font-semibold">
              Enter the reading room.
            </h1>
            <p className="mt-3 text-sm leading-relaxed opacity-85">
              Access your personal borrowing card, renew active loans, monitor hold-shelf queues, or
              step behind the circulation desk.
            </p>
          </div>

          <div className="mt-10 space-y-4">
            <div className="rounded-xl border border-white/15 bg-black/15 p-4">
              <p className="font-editorial text-sm italic opacity-95">
                &ldquo;A library is not a luxury but one of the necessities of life.&rdquo;
              </p>
              <p className="font-code mt-2 text-[11px] tracking-widest uppercase opacity-75">
                — Henry Ward Beecher
              </p>
            </div>
            <p className="text-xs opacity-75">
              New patron?{' '}
              <Link to="/register" className="font-semibold underline underline-offset-2">
                Register for a library card
              </Link>
            </p>
          </div>
        </div>

        {/* Right Form & Quick Demo Accounts */}
        <div className="p-8 lg:col-span-7 lg:p-10">
          <div className="max-w-lg">
            <h2
              className="font-editorial text-2xl font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Sign in to your account
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Enter your registered email and password below.
            </p>

            {serverError && (
              <div
                role="alert"
                className="mt-5 rounded-xl border px-4 py-3 text-sm"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger-border)',
                  color: 'var(--status-danger-text)',
                }}
              >
                {serverError}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-email"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="alice@reader.local"
                  aria-invalid={Boolean(errors.email)}
                  className="archival-input"
                  {...register('email')}
                />
                {errors.email && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  aria-invalid={Boolean(errors.password)}
                  className="archival-input"
                  {...register('password')}
                />
                {errors.password && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.password.message}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting || Boolean(signingInDemo)}
                className="btn-primary w-full !py-2.5"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>

            {/* Quick Demo Accounts */}
            <div
              className="mt-8 border-t pt-6"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" style={{ color: 'var(--brand-accent)' }} />
                  <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Quick Demo Accounts
                  </h3>
                </div>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  One-click sign-in
                </span>
              </div>

              <div className="grid gap-2">
                {DEMO_ACCOUNTS.map((demo) => {
                  const busy = signingInDemo === demo.email;
                  return (
                    <button
                      key={demo.email}
                      type="button"
                      disabled={isSubmitting || Boolean(signingInDemo)}
                      onClick={() => void handleDemoSignIn(demo)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors hover:opacity-95 disabled:opacity-60"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        backgroundColor: 'var(--bg-subtle)',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="text-xs font-semibold"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {demo.label}
                          </span>
                          <UserRoleBadge role={demo.role} />
                          <span
                            className="font-code text-[11px]"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {demo.card}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-secondary)' }}>
                          {demo.email} · {demo.note}
                        </p>
                      </div>
                      <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium"
                        style={{
                          backgroundColor: 'var(--bg-surface)',
                          color: 'var(--brand-primary-text)',
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5" />
                        )}
                        Use
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
