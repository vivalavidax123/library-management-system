import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiClientError } from '../lib/api';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContextValue {
  notify: (opts: {
    variant: ToastVariant;
    title: string;
    description?: string;
    durationMs?: number;
  }) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  fromError: (err: unknown, fallbackTitle?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextIdRef = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    ({
      variant,
      title,
      description,
      durationMs = variant === 'error' ? 6000 : 4200,
    }: {
      variant: ToastVariant;
      title: string;
      description?: string;
      durationMs?: number;
    }) => {
      const id = nextIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, variant, title, description }]);
      window.setTimeout(() => {
        dismiss(id);
      }, durationMs);
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      notify,
      success: (title, description) => notify({ variant: 'success', title, description }),
      error: (title, description) => notify({ variant: 'error', title, description }),
      warning: (title, description) => notify({ variant: 'warning', title, description }),
      info: (title, description) => notify({ variant: 'info', title, description }),
      fromError: (err, fallbackTitle = 'Action could not be completed') => {
        if (err instanceof ApiClientError) {
          notify({
            variant: 'error',
            title: fallbackTitle,
            description: err.friendlyMessage,
          });
        } else if (err instanceof Error) {
          notify({
            variant: 'error',
            title: fallbackTitle,
            description: err.message,
          });
        } else {
          notify({
            variant: 'error',
            title: fallbackTitle,
            description: 'An unexpected error occurred.',
          });
        }
      },
    }),
    [notify],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-2 sm:px-0"
      >
        {toasts.map((toast) => {
          const styles: Record<
            ToastVariant,
            { bg: string; border: string; iconColor: string; Icon: typeof CheckCircle2 }
          > = {
            success: {
              bg: 'var(--bg-surface)',
              border: 'var(--status-success-border)',
              iconColor: 'var(--status-success-text)',
              Icon: CheckCircle2,
            },
            error: {
              bg: 'var(--bg-surface)',
              border: 'var(--status-danger-border)',
              iconColor: 'var(--status-danger-text)',
              Icon: AlertCircle,
            },
            warning: {
              bg: 'var(--bg-surface)',
              border: 'var(--status-warning-border)',
              iconColor: 'var(--status-warning-text)',
              Icon: AlertTriangle,
            },
            info: {
              bg: 'var(--bg-surface)',
              border: 'var(--status-info-border)',
              iconColor: 'var(--status-info-text)',
              Icon: Info,
            },
          };

          const { bg, border, iconColor, Icon } = styles[toast.variant];

          return (
            <div
              key={toast.id}
              role={toast.variant === 'error' ? 'alert' : 'status'}
              style={{
                backgroundColor: bg,
                borderColor: border,
                boxShadow: 'var(--shadow-elevated)',
              }}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 transition-all"
            >
              <Icon
                className="mt-0.5 h-5 w-5 shrink-0"
                style={{ color: iconColor }}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {toast.title}
                </p>
                {toast.description && (
                  <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {toast.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="rounded-md p-1 transition-colors hover:opacity-75"
                style={{ color: 'var(--text-muted)' }}
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
