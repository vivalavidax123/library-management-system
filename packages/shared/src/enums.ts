import { z } from 'zod';

/**
 * Frozen domain enumerations for the Library Management System.
 * Because SQLite in Prisma stores enum columns as String, all runtime
 * validation and TypeScript narrowing rely on these canonical enums.
 */

export const USER_ROLES = ['MEMBER', 'LIBRARIAN', 'ADMIN'] as const;
export const UserRoleSchema = z.enum(USER_ROLES);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const USER_STATUSES = ['ACTIVE', 'FROZEN', 'SUSPENDED'] as const;
export const UserStatusSchema = z.enum(USER_STATUSES);
export type UserStatus = z.infer<typeof UserStatusSchema>;

export const COPY_STATUSES = [
  'AVAILABLE',
  'CHECKED_OUT',
  'RESERVED_HOLD',
  'MAINTENANCE',
  'LOST',
  'RETIRED',
] as const;
export const CopyStatusSchema = z.enum(COPY_STATUSES);
export type CopyStatus = z.infer<typeof CopyStatusSchema>;

export const COPY_CONDITIONS = ['NEW', 'GOOD', 'FAIR', 'DAMAGED'] as const;
export const CopyConditionSchema = z.enum(COPY_CONDITIONS);
export type CopyCondition = z.infer<typeof CopyConditionSchema>;

export const LOAN_STATUSES = ['ACTIVE', 'OVERDUE', 'RETURNED', 'LOST'] as const;
export const LoanStatusSchema = z.enum(LOAN_STATUSES);
export type LoanStatus = z.infer<typeof LoanStatusSchema>;

export const RESERVATION_STATUSES = [
  'QUEUED',
  'READY_FOR_PICKUP',
  'FULFILLED',
  'EXPIRED',
  'CANCELLED',
] as const;
export const ReservationStatusSchema = z.enum(RESERVATION_STATUSES);
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;

export const FINE_STATUSES = ['UNPAID', 'PAID', 'WAIVED'] as const;
export const FineStatusSchema = z.enum(FINE_STATUSES);
export type FineStatus = z.infer<typeof FineStatusSchema>;

export const FINE_REASONS = ['OVERDUE', 'LOST_BOOK', 'DAMAGED_BOOK'] as const;
export const FineReasonSchema = z.enum(FINE_REASONS);
export type FineReason = z.infer<typeof FineReasonSchema>;

export const NOTIFICATION_TYPES = [
  'LOAN_CREATED',
  'DUE_SOON',
  'OVERDUE_ALERT',
  'RESERVATION_READY',
  'RESERVATION_EXPIRED',
  'FINE_ASSESSED',
  'FINE_PAID',
  'FINE_WAIVED',
  'ACCOUNT_STATUS_CHANGED',
  'SYSTEM',
] as const;
export const NotificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const AUDIT_ACTIONS = [
  'USER_REGISTERED',
  'USER_CREATED',
  'USER_STATUS_CHANGED',
  'CATEGORY_CREATED',
  'BOOK_CREATED',
  'BOOK_UPDATED',
  'BOOK_DELETED',
  'COPY_CREATED',
  'COPY_UPDATED',
  'LOAN_CHECKOUT',
  'LOAN_RETURNED',
  'LOAN_RENEWED',
  'LOAN_REPORTED_LOST',
  'RESERVATION_CREATED',
  'RESERVATION_CANCELLED',
  'RESERVATION_FULFILLED',
  'RESERVATION_EXPIRED',
  'RESERVATION_SWEEP',
  'FINE_PAID',
  'FINE_WAIVED',
  'POLICY_UPDATED',
] as const;
export const AuditActionSchema = z.enum(AUDIT_ACTIONS);
export type AuditAction = z.infer<typeof AuditActionSchema>;

/**
 * Valid manual/automated state transitions for physical BookCopy entities.
 * Circulation transitions (CHECKED_OUT / RESERVED_HOLD) are driven by
 * domain services; staff catalog updates only permit safe maintenance transitions.
 */
export const COPY_STATUS_TRANSITIONS: Record<CopyStatus, readonly CopyStatus[]> = {
  AVAILABLE: ['CHECKED_OUT', 'RESERVED_HOLD', 'MAINTENANCE', 'RETIRED'],
  CHECKED_OUT: ['AVAILABLE', 'RESERVED_HOLD', 'LOST'],
  RESERVED_HOLD: ['CHECKED_OUT', 'AVAILABLE', 'RESERVED_HOLD'],
  MAINTENANCE: ['AVAILABLE', 'RETIRED'],
  LOST: ['AVAILABLE', 'RETIRED'],
  RETIRED: [],
} as const;

/**
 * Staff-permitted manual transitions via PATCH /api/v1/copies/:copyId.
 * Copies that are CHECKED_OUT or RESERVED_HOLD must go through circulation/reservation flows.
 */
export const STAFF_MANUAL_COPY_TRANSITIONS: Record<CopyStatus, readonly CopyStatus[]> = {
  AVAILABLE: ['MAINTENANCE', 'RETIRED'],
  CHECKED_OUT: [],
  RESERVED_HOLD: [],
  MAINTENANCE: ['AVAILABLE', 'RETIRED'],
  LOST: ['AVAILABLE', 'RETIRED'],
  RETIRED: [],
} as const;

export const RESERVATION_STATUS_TRANSITIONS: Record<
  ReservationStatus,
  readonly ReservationStatus[]
> = {
  QUEUED: ['READY_FOR_PICKUP', 'CANCELLED'],
  READY_FOR_PICKUP: ['FULFILLED', 'EXPIRED', 'CANCELLED'],
  FULFILLED: [],
  EXPIRED: [],
  CANCELLED: [],
} as const;
