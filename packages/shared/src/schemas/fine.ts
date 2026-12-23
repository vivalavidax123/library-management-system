import { z } from 'zod';
import { FineReasonSchema, FineStatusSchema } from '../enums.js';
import {
  createPaginatedResponseSchema,
  IdSchema,
  IsoDateTimeSchema,
  PaginationQuerySchema,
} from './common.js';

export const FineSummarySchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  loanId: IdSchema,
  amountCents: z.number().int().nonnegative(),
  reason: FineReasonSchema,
  status: FineStatusSchema,
  waivedById: IdSchema.nullable(),
  waiveReason: z.string().nullable(),
  paidAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
});
export type FineSummary = z.infer<typeof FineSummarySchema>;

export const FineDetailSchema = FineSummarySchema.extend({
  user: z.object({
    id: IdSchema,
    fullName: z.string(),
    email: z.string(),
    cardNumber: z.string(),
  }),
  loan: z.object({
    id: IdSchema,
    dueAt: IsoDateTimeSchema,
    returnedAt: IsoDateTimeSchema.nullable(),
    bookTitle: z.string(),
    copyBarcode: z.string(),
  }),
});
export type FineDetail = z.infer<typeof FineDetailSchema>;

export const FineListQuerySchema = PaginationQuerySchema.extend({
  status: FineStatusSchema.optional(),
  userId: IdSchema.optional(),
  reason: FineReasonSchema.optional(),
});
export type FineListQuery = z.infer<typeof FineListQuerySchema>;

export const FineListResponseSchema = createPaginatedResponseSchema(FineDetailSchema);
export type FineListResponse = z.infer<typeof FineListResponseSchema>;

export const WaiveFineRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Waive reason must be at least 3 characters').max(500),
});
export type WaiveFineRequest = z.infer<typeof WaiveFineRequestSchema>;

export const FineActionResponseSchema = z.object({
  fine: FineDetailSchema,
});
export type FineActionResponse = z.infer<typeof FineActionResponseSchema>;
