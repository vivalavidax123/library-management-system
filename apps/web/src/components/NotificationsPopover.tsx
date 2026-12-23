import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { notificationsApi } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { useToast } from './ToastProvider';

export function NotificationsPopover() {
  const { isAuthenticated } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { data } = useQuery({
    queryKey: ['notifications', 'header'],
    queryFn: () => notificationsApi.list({ page: 1, pageSize: 8 }),
    enabled: isAuthenticated,
    refetchInterval: 45_000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: (err) => toast.fromError(err, 'Could not mark notification as read'),
  });

  const markAllMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('All notifications marked as read');
    },
    onError: (err) => toast.fromError(err, 'Could not clear notifications'),
  });

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  if (!isAuthenticated) return null;

  const unreadCount = data?.unreadCount ?? 0;
  const items = data?.items ?? [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border transition-colors"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: open ? 'var(--bg-subtle)' : 'var(--bg-surface)',
          color: 'var(--text-primary)',
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span
            className="font-code absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold"
            style={{
              backgroundColor: 'var(--brand-accent)',
              color: '#1c1917',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border sm:w-96"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-elevated)',
          }}
        >
          <div
            className="flex items-center justify-between border-b px-4 py-3"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Notifications
              </h2>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {unreadCount} unread
              </p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllMutation.mutate()}
                disabled={markAllMutation.isPending}
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
                style={{ color: 'var(--brand-primary-text)' }}
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-80 divide-y overflow-y-auto" style={{ borderColor: 'var(--border-subtle)' }}>
            {items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                You are all caught up. No notifications yet.
              </p>
            ) : (
              items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3 px-4 py-3 text-xs transition-colors"
                  style={{
                    backgroundColor: item.isRead
                      ? 'transparent'
                      : 'color-mix(in srgb, var(--brand-primary-soft) 45%, transparent)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: item.isRead ? 'transparent' : 'var(--brand-accent)',
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {item.title}
                    </p>
                    <p className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {item.content}
                    </p>
                    <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {formatRelativeTime(item.createdAt)}
                    </p>
                  </div>
                  {!item.isRead && (
                    <button
                      type="button"
                      onClick={() => markReadMutation.mutate(item.id)}
                      className="rounded p-1 hover:opacity-80"
                      style={{ color: 'var(--brand-primary-text)' }}
                      title="Mark as read"
                      aria-label="Mark notification as read"
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div
            className="border-t px-4 py-2.5 text-center"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-subtle)',
            }}
          >
            <Link
              to="/my?tab=notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--brand-primary-text)' }}
            >
              View full inbox in My Library
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
