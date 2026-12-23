import type {
  CopyCondition,
  CopyStatus,
  FineReason,
  FineStatus,
  LoanStatus,
  ReservationStatus,
  UserRole,
  UserStatus,
} from '@lms/shared';
import type { ReactNode } from 'react';
import { cn } from '../lib/format';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_STYLES: Record<BadgeTone, { bg: string; text: string; border: string }> = {
  success: {
    bg: 'var(--status-success-bg)',
    text: 'var(--status-success-text)',
    border: 'var(--status-success-border)',
  },
  warning: {
    bg: 'var(--status-warning-bg)',
    text: 'var(--status-warning-text)',
    border: 'var(--status-warning-border)',
  },
  danger: {
    bg: 'var(--status-danger-bg)',
    text: 'var(--status-danger-text)',
    border: 'var(--status-danger-border)',
  },
  info: {
    bg: 'var(--status-info-bg)',
    text: 'var(--status-info-text)',
    border: 'var(--status-info-border)',
  },
  neutral: {
    bg: 'var(--status-neutral-bg)',
    text: 'var(--status-neutral-text)',
    border: 'var(--status-neutral-border)',
  },
  brand: {
    bg: 'var(--brand-primary-soft)',
    text: 'var(--brand-primary-text)',
    border: 'var(--status-success-border)',
  },
};

export function Badge({ tone = 'neutral', children, className }: BadgeProps) {
  const s = TONE_STYLES[tone];
  return (
    <span
      style={{
        backgroundColor: s.bg,
        color: s.text,
        borderColor: s.border,
      }}
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CopyStatusBadge({ status }: { status: CopyStatus }) {
  const map: Record<CopyStatus, { label: string; tone: BadgeTone }> = {
    AVAILABLE: { label: 'Available', tone: 'success' },
    CHECKED_OUT: { label: 'Checked Out', tone: 'info' },
    RESERVED_HOLD: { label: 'On Hold Shelf', tone: 'warning' },
    MAINTENANCE: { label: 'Maintenance', tone: 'neutral' },
    LOST: { label: 'Lost', tone: 'danger' },
    RETIRED: { label: 'Retired', tone: 'neutral' },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function CopyConditionBadge({ condition }: { condition: CopyCondition }) {
  const map: Record<CopyCondition, { label: string; tone: BadgeTone }> = {
    NEW: { label: 'New', tone: 'success' },
    GOOD: { label: 'Good', tone: 'brand' },
    FAIR: { label: 'Fair', tone: 'warning' },
    DAMAGED: { label: 'Damaged', tone: 'danger' },
  };
  const cfg = map[condition];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function LoanStatusBadge({ status }: { status: LoanStatus }) {
  const map: Record<LoanStatus, { label: string; tone: BadgeTone }> = {
    ACTIVE: { label: 'Active', tone: 'info' },
    OVERDUE: { label: 'Overdue', tone: 'danger' },
    RETURNED: { label: 'Returned', tone: 'success' },
    LOST: { label: 'Lost', tone: 'danger' },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function ReservationStatusBadge({ status }: { status: ReservationStatus }) {
  const map: Record<ReservationStatus, { label: string; tone: BadgeTone }> = {
    QUEUED: { label: 'Queued', tone: 'info' },
    READY_FOR_PICKUP: { label: 'Ready for Pickup', tone: 'warning' },
    FULFILLED: { label: 'Fulfilled', tone: 'success' },
    EXPIRED: { label: 'Expired', tone: 'neutral' },
    CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function FineStatusBadge({ status }: { status: FineStatus }) {
  const map: Record<FineStatus, { label: string; tone: BadgeTone }> = {
    UNPAID: { label: 'Unpaid', tone: 'danger' },
    PAID: { label: 'Paid', tone: 'success' },
    WAIVED: { label: 'Waived', tone: 'info' },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function FineReasonLabel({ reason }: { reason: FineReason }) {
  const map: Record<FineReason, string> = {
    OVERDUE: 'Overdue Return',
    LOST_BOOK: 'Lost Book Replacement',
    DAMAGED_BOOK: 'Damaged Copy',
  };
  return <span>{map[reason]}</span>;
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  const map: Record<UserStatus, { label: string; tone: BadgeTone }> = {
    ACTIVE: { label: 'Active', tone: 'success' },
    FROZEN: { label: 'Frozen', tone: 'warning' },
    SUSPENDED: { label: 'Suspended', tone: 'danger' },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function UserRoleBadge({ role }: { role: UserRole }) {
  const map: Record<UserRole, { label: string; tone: BadgeTone }> = {
    ADMIN: { label: 'Admin', tone: 'warning' },
    LIBRARIAN: { label: 'Librarian', tone: 'brand' },
    MEMBER: { label: 'Member', tone: 'neutral' },
  };
  const cfg = map[role];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
