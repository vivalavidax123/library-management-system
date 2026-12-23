const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

/**
 * Computes whole overdue days using ceiling so any fraction of a day past dueAt
 * counts as 1 overdue day, returning 0 if not overdue.
 */
export function computeOverdueDays(dueAt: Date, referenceDate: Date = new Date()): number {
  const diffMs = referenceDate.getTime() - dueAt.getTime();
  if (diffMs <= 0) return 0;
  return Math.ceil(diffMs / MS_PER_DAY);
}

/**
 * Formats a Date as UTC YYYY-MM-DD for analytics trend buckets.
 */
export function formatDateYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}
