import { z } from 'zod';
import { CopyConditionSchema, CopyStatusSchema, LoanStatusSchema } from '../enums.js';
import { BookCopySummarySchema } from './book.js';
import {
  createPaginatedResponseSchema,
  IdSchema,
  IsoDateTimeSchema,
  PaginationQuerySchema,
  QueryBooleanSchema,
} from './common.js';
import { FineSummarySchema } from './fine.js';

export const LoanIdParamSchema = z.object({
  loanId: IdSchema,
});
export type LoanIdParam = z.infer<typeof LoanIdParamSchema>;

export const CheckoutRequestSchema = z
  .object({
    bookId: IdSchema.optional(),
    barcode: z.string().trim().min(1).max(40).optional(),
    memberCardNumber: z.string().trim().min(1).max(40).optional(),
  })
  .refine((data) => Boolean(data.bookId || data.barcode), {
    message: 'Either bookId or barcode must be provided',
    path: ['bookId'],
  });
export type CheckoutRequest = z.infer<typeof CheckoutRequestSchema>;

export const ReturnRequestSchema = z
  .object({
    barcode: z.string().trim().min(1).max(40).optional(),
    loanId: IdSchema.optional(),
    condition: CopyConditionSchema.optional(),
  })
  .refine((data) => Boolean(data.barcode || data.loanId), {
    message: 'Either barcode or loanId must be provided',
    path: ['barcode'],
  });
export type ReturnRequest = z.infer<typeof ReturnRequestSchema>;

export const ReportLostRequestSchema = z.object({
  replacementFineCents: z.coerce.number().int().min(0).max(500000).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type ReportLostRequest = z.infer<typeof ReportLostRequestSchema>;

export const LoanListQuerySchema = PaginationQuerySchema.extend({
  status: LoanStatusSchema.optional(),
  userId: IdSchema.optional(),
  memberCardNumber: z.string().trim().max(40).optional(),
  bookId: IdSchema.optional(),
  overdueOnly: QueryBooleanSchema.optional(),
  q: z.string().trim().max(200).optional(),
});
export type LoanListQuery = z.infer<typeof LoanListQuerySchema>;

export const LoanDetailSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  copyId: IdSchema,
  status: LoanStatusSchema,
  borrowedAt: IsoDateTimeSchema,
  dueAt: IsoDateTimeSchema,
  returnedAt: IsoDateTimeSchema.nullable(),
  renewalCount: z.number().int().nonnegative(),
  processedById: IdSchema.nullable(),
  book: z.object({
    id: IdSchema,
    title: z.string(),
    author: z.string(),
    isbn: z.string(),
    callNumber: z.string(),
    coverColor: z.string(),
  }),
  copy: z.object({
    id: IdSchema,
    barcode: z.string(),
    status: CopyStatusSchema,
    condition: CopyConditionSchema,
  }),
  user: z.object({
    id: IdSchema,
    fullName: z.string(),
    email: z.string(),
    cardNumber: z.string(),
  }),
  isOverdue: z.boolean(),
  overdueDays: z.number().int().nonnegative(),
  canRenew: z.boolean(),
});
export type LoanDetail = z.infer<typeof LoanDetailSchema>;

export const LoanListResponseSchema = createPaginatedResponseSchema(LoanDetailSchema);
export type LoanListResponse = z.infer<typeof LoanListResponseSchema>;

export const CheckoutResponseSchema = z.object({
  loan: LoanDetailSchema,
  copy: BookCopySummarySchema,
});
export type CheckoutResponse = z.infer<typeof CheckoutResponseSchema>;

export const AssignedReservationInfoSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  userFullName: z.string(),
  userCardNumber: z.string(),
  holdExpiresAt: IsoDateTimeSchema,
});
export type AssignedReservationInfo = z.infer<typeof AssignedReservationInfoSchema>;

export const ReturnResponseSchema = z.object({
  loan: LoanDetailSchema,
  copy: BookCopySummarySchema,
  fine: FineSummarySchema.nullable(),
  assignedReservation: AssignedReservationInfoSchema.nullable(),
});
export type ReturnResponse = z.infer<typeof ReturnResponseSchema>;

export const RenewResponseSchema = z.object({
  loan: LoanDetailSchema,
});
export type RenewResponse = z.infer<typeof RenewResponseSchema>;

export const ReportLostResponseSchema = z.object({
  loan: LoanDetailSchema,
  copy: BookCopySummarySchema,
  fine: FineSummarySchema,
});
export type ReportLostResponse = z.infer<typeof ReportLostResponseSchema>;

export const EligibilityCheckItemSchema = z.object({
  rule: z.string(),
  passed: z.boolean(),
  message: z.string(),
});
export type EligibilityCheckItem = z.infer<typeof EligibilityCheckItemSchema>;

export const MemberEligibilitySchema = z.object({
  eligible: z.boolean(),
  checks: z.array(EligibilityCheckItemSchema),
  activeLoanCount: z.number().int().nonnegative(),
  maxConcurrentLoans: z.number().int().positive(),
  unpaidFineCents: z.number().int().nonnegative(),
  maxUnpaidFineCents: z.number().int().nonnegative(),
  overdueLoanCount: z.number().int().nonnegative(),
});
export type MemberEligibility = z.infer<typeof MemberEligibilitySchema>;
