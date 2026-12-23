import { z } from 'zod';

/**
 * Standardized API error codes returned in `{ error: { code, message, details } }`.
 */
export const ERROR_CODES = [
  // Authentication & Authorization
  'UNAUTHORIZED',
  'INVALID_CREDENTIALS',
  'TOKEN_EXPIRED',
  'TOKEN_INVALID',
  'FORBIDDEN',
  'ACCOUNT_FROZEN',
  'ACCOUNT_SUSPENDED',

  // Generic HTTP & Validation
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',

  // Catalog & Copies
  'EMAIL_ALREADY_EXISTS',
  'ISBN_ALREADY_EXISTS',
  'BARCODE_ALREADY_EXISTS',
  'CATEGORY_ALREADY_EXISTS',
  'BOOK_HAS_ACTIVE_LOANS',
  'BOOK_HAS_LOAN_HISTORY',
  'INVALID_STATUS_TRANSITION',
  'COPY_NOT_AVAILABLE',

  // Circulation & Eligibility
  'CONCURRENCY_CONFLICT',
  'MAX_LOANS_REACHED',
  'UNPAID_FINES_EXCEEDED',
  'OVERDUE_LOANS_EXIST',
  'DUPLICATE_BOOK_LOAN',
  'LOAN_ALREADY_RETURNED',
  'LOAN_NOT_ACTIVE',
  'MAX_RENEWALS_REACHED',
  'RENEWAL_BLOCKED_OVERDUE',
  'RENEWAL_BLOCKED_RESERVATION',

  // Reservations
  'COPIES_AVAILABLE_NO_RESERVATION_NEEDED',
  'RESERVATION_ALREADY_EXISTS',
  'RESERVATION_NOT_READY',
  'RESERVATION_EXPIRED',
  'RESERVATION_NOT_CANCELLABLE',
  'BOOK_ALREADY_BORROWED',

  // Fines
  'FINE_ALREADY_SETTLED',
  'WAIVE_REASON_REQUIRED',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ApiErrorBodySchema = z.object({
  code: ErrorCodeSchema,
  message: z.string(),
  details: z.unknown().optional(),
});

export const ApiErrorResponseSchema = z.object({
  error: ApiErrorBodySchema,
});

export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
