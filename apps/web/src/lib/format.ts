import type { ErrorCode } from '@lms/shared';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function formatCurrency(amountCents: number): string {
  const dollars = amountCents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatDueCountdown(dueAtIso: string): {
  label: string;
  isOverdue: boolean;
  isUrgent: boolean;
} {
  const now = Date.now();
  const target = new Date(dueAtIso).getTime();
  const diffMs = target - now;
  const diffDays = Math.ceil(diffMs / 86_400_000);

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(diffMs) / 86_400_000));
    return {
      label: `${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} overdue`,
      isOverdue: true,
      isUrgent: true,
    };
  }
  if (diffDays === 0) {
    return { label: 'Due today', isOverdue: false, isUrgent: true };
  }
  if (diffDays <= 3) {
    return {
      label: `${diffDays} ${diffDays === 1 ? 'day' : 'days'} left`,
      isOverdue: false,
      isUrgent: true,
    };
  }
  return {
    label: `${diffDays} days left`,
    isOverdue: false,
    isUrgent: false,
  };
}

export function formatHoldCountdown(holdExpiresAtIso: string | null): string {
  if (!holdExpiresAtIso) return '—';
  const diffMs = new Date(holdExpiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return 'Hold expired';
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 24) {
    return `${Math.max(1, hours)}h remaining`;
  }
  const days = Math.ceil(diffMs / 86_400_000);
  return `${days} ${days === 1 ? 'day' : 'days'} remaining`;
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDate(iso);
}

const FRIENDLY_ERROR_MESSAGES: Record<ErrorCode, string> = {
  UNAUTHORIZED: 'Please sign in to continue.',
  INVALID_CREDENTIALS: 'Invalid email or password. Please check your credentials and try again.',
  TOKEN_EXPIRED: 'Your session has expired. Please sign in again.',
  TOKEN_INVALID: 'Your session is no longer valid. Please sign in again.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  ACCOUNT_FROZEN:
    'Your account is currently frozen. You may pay fines or cancel reservations, but borrowing, renewing, and reserving are restricted.',
  ACCOUNT_SUSPENDED: 'This account has been suspended. Please contact library administration.',
  VALIDATION_ERROR: 'Please check the form fields for invalid or missing values.',
  NOT_FOUND: 'The requested record could not be found.',
  CONFLICT: 'This action conflicts with the current record state.',
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  INTERNAL_ERROR: 'An unexpected server error occurred. Please try again shortly.',
  EMAIL_ALREADY_EXISTS: 'An account with this email address already exists.',
  ISBN_ALREADY_EXISTS: 'A book with this ISBN is already in the catalog.',
  BARCODE_ALREADY_EXISTS: 'A physical copy with this barcode already exists.',
  CATEGORY_ALREADY_EXISTS: 'A category with this name or code already exists.',
  BOOK_HAS_ACTIVE_LOANS:
    'Cannot delete this book while copies are checked out or held on the reservation shelf.',
  BOOK_HAS_LOAN_HISTORY:
    'This book has historical loan records and cannot be deleted. Retire its copies instead to preserve audit history.',
  INVALID_STATUS_TRANSITION: 'That status transition is not permitted from the current state.',
  COPY_NOT_AVAILABLE:
    'No available copy could be claimed—another patron may have borrowed the last copy. You can join the reservation queue instead.',
  CONCURRENCY_CONFLICT:
    'The item was just updated by another request. Please refresh and try again.',
  MAX_LOANS_REACHED: 'Maximum concurrent loan limit reached. Return a book before borrowing more.',
  UNPAID_FINES_EXCEEDED:
    'Unpaid fines exceed the library threshold. Please settle fines to restore borrowing privileges.',
  OVERDUE_LOANS_EXIST: 'Borrowing is blocked while overdue loans remain unreturned.',
  DUPLICATE_BOOK_LOAN: 'You already have an active loan for another copy of this title.',
  LOAN_ALREADY_RETURNED: 'This loan has already been returned.',
  LOAN_NOT_ACTIVE: 'This loan is no longer active.',
  MAX_RENEWALS_REACHED: 'This loan has already reached the maximum number of renewals.',
  RENEWAL_BLOCKED_OVERDUE: 'Overdue loans cannot be renewed online. Please return the book first.',
  RENEWAL_BLOCKED_RESERVATION:
    'Renewal is blocked because another patron is waiting in the reservation queue for this title.',
  COPIES_AVAILABLE_NO_RESERVATION_NEEDED:
    'Copies are currently available on the shelf—you can borrow this book directly.',
  RESERVATION_ALREADY_EXISTS: 'You already have an active reservation for this book.',
  RESERVATION_NOT_READY: 'This reservation is not yet ready for pickup.',
  RESERVATION_EXPIRED: 'This hold has expired and can no longer be fulfilled.',
  RESERVATION_NOT_CANCELLABLE: 'This reservation can no longer be cancelled.',
  BOOK_ALREADY_BORROWED: 'You currently have this book checked out.',
  FINE_ALREADY_SETTLED: 'This fine has already been paid or waived.',
  WAIVE_REASON_REQUIRED: 'A clear reason is required to waive a fine.',
};

export function getFriendlyErrorMessage(code: string | undefined, fallback?: string): string {
  if (code && code in FRIENDLY_ERROR_MESSAGES) {
    return FRIENDLY_ERROR_MESSAGES[code as ErrorCode];
  }
  return fallback || 'Something went wrong. Please try again.';
}
