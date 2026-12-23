import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/format';

export function LoadingSpinner({
  label = 'Loading...',
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={cn('flex items-center justify-center gap-2.5 py-12 text-sm', className)}
      style={{ color: 'var(--text-secondary)' }}
      role="status"
    >
      <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--brand-primary-text)' }} />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'archival-card flex flex-col items-center justify-center px-6 py-14 text-center',
        className,
      )}
    >
      {icon && (
        <div
          className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--brand-primary-text)',
          }}
        >
          {icon}
        </div>
      )}
      <h3 className="font-editorial text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
        {title}
      </h3>
      {description && (
        <p className="mt-1.5 max-w-md text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function BookGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="archival-card animate-pulse overflow-hidden p-4">
          <div
            className="aspect-[2/3] w-full rounded-lg"
            style={{ backgroundColor: 'var(--bg-muted)' }}
          />
          <div
            className="mt-4 h-4 w-3/4 rounded"
            style={{ backgroundColor: 'var(--bg-muted)' }}
          />
          <div
            className="mt-2 h-3 w-1/2 rounded"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
          />
          <div className="mt-4 flex items-center justify-between">
            <div
              className="h-5 w-24 rounded-full"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            />
            <div
              className="h-4 w-14 rounded"
              style={{ backgroundColor: 'var(--bg-subtle)' }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="archival-card animate-pulse overflow-hidden p-4">
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="grid gap-4" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {Array.from({ length: cols }).map((__, c) => (
              <div
                key={c}
                className="h-4 rounded"
                style={{ backgroundColor: c === 0 ? 'var(--bg-muted)' : 'var(--bg-subtle)' }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="Pagination"
      className="mt-6 flex flex-wrap items-center justify-between gap-3 pt-2"
    >
      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
        Showing page <span className="font-code font-semibold">{page}</span> of{' '}
        <span className="font-code font-semibold">{totalPages}</span> ({total} total)
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary !px-3 !py-1.5 text-xs"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </button>
        <button
          type="button"
          className="btn-secondary !px-3 !py-1.5 text-xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </nav>
  );
}
