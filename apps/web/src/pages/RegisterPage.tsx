import { zodResolver } from '@hookform/resolvers/zod';
import { RegisterRequestSchema, type RegisterRequest } from '@lms/shared';
import { ArrowRight, CheckCircle2, Library, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { useToast } from '../components/ToastProvider';
import { useAuth } from '../contexts/AuthContext';
import { ApiClientError } from '../lib/api';

export function RegisterPage() {
  const { register: registerUser } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterRequest>({
    resolver: zodResolver(RegisterRequestSchema),
    defaultValues: { fullName: '', email: '', password: '' },
  });

  const onSubmit = async (data: RegisterRequest) => {
    setServerError(null);
    try {
      const user = await registerUser(data);
      toast.success(
        'Library card issued!',
        `Welcome, ${user.fullName}. Your card number is ${user.cardNumber}.`,
      );
      navigate('/my', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.friendlyMessage);
      } else {
        setServerError('Registration failed. Please try again.');
      }
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="archival-card grid overflow-hidden lg:grid-cols-12">
        {/* Left Editorial Panel */}
        <div
          className="flex flex-col justify-between p-8 lg:col-span-5 lg:p-10"
          style={{
            backgroundColor: 'var(--brand-primary)',
            color: 'var(--brand-primary-fg)',
          }}
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium">
              <Library className="h-3.5 w-3.5" style={{ color: '#e0a44b' }} />
              Patron Membership
            </div>
            <h1 className="font-editorial mt-6 text-3xl leading-tight font-semibold">
              Claim your Athenaeum library card.
            </h1>
            <p className="mt-3 text-sm leading-relaxed opacity-85">
              Membership is instant and complimentary. A unique archival card number (
              <span className="font-code">MEM-XXXX</span>) is generated automatically upon
              registration.
            </p>
            <ul className="mt-6 space-y-2.5 text-xs opacity-90">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: '#e0a44b' }} />
                Borrow up to 5 physical volumes concurrently
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: '#e0a44b' }} />
                Automatic hold-shelf notifications when reserved titles return
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: '#e0a44b' }} />
                Curate personal reading lists and renew online
              </li>
            </ul>
          </div>

          <p className="mt-10 text-xs opacity-80">
            Already hold a card?{' '}
            <Link to="/login" className="font-semibold underline underline-offset-2">
              Sign in here
            </Link>
          </p>
        </div>

        {/* Right Form */}
        <div className="p-8 lg:col-span-7 lg:p-10">
          <div className="max-w-md">
            <h2
              className="font-editorial text-2xl font-semibold"
              style={{ color: 'var(--text-primary)' }}
            >
              Create patron account
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Fill in your details to receive an active membership card.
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
                  htmlFor="reg-fullname"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Full Name
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  autoComplete="name"
                  placeholder="Eleanor Vance"
                  aria-invalid={Boolean(errors.fullName)}
                  className="archival-input"
                  {...register('fullName')}
                />
                {errors.fullName && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-email"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  placeholder="eleanor@reader.local"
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
                  htmlFor="reg-password"
                  className="mb-1.5 block text-xs font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Password
                </label>
                <input
                  id="reg-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  aria-invalid={Boolean(errors.password)}
                  className="archival-input"
                  {...register('password')}
                />
                {errors.password ? (
                  <p className="mt-1 text-xs" style={{ color: 'var(--status-danger-text)' }}>
                    {errors.password.message}
                  </p>
                ) : (
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                    Use at least 8 characters for account security.
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="btn-primary mt-2 w-full !py-2.5"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Issuing card...
                  </>
                ) : (
                  <>
                    Register &amp; Get Library Card
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
