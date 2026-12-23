import { z } from 'zod';
import { ReservationStatusSchema } from '../enums.js';
import { LoanDetailSchema } from './circulation.js';
import {
  createPaginatedResponseSchema,
  IdSchema,
  IsoDateTimeSchema,
  PaginationQuerySchema,
} from './common.js';

export const CreateReservationRequestSchema = z.object({
  bookId: IdSchema,
});
export type CreateReservationRequest = z.infer<typeof CreateReservationRequestSchema>;

export const ReservationListQuerySchema = PaginationQuerySchema.extend({
  status: ReservationStatusSchema.optional(),
  userId: IdSchema.optional(),
  bookId: IdSchema.optional(),
  q: z.string().trim().max(200).optional(),
});
export type ReservationListQuery = z.infer<typeof ReservationListQuerySchema>;

export const ReservationDetailSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  bookId: IdSchema,
  assignedCopyId: IdSchema.nullable(),
  status: ReservationStatusSchema,
  queuePosition: z.number().int().positive(),
  holdExpiresAt: IsoDateTimeSchema.nullable(),
  createdAt: IsoDateTimeSchema,
  book: z.object({
    id: IdSchema,
    title: z.string(),
    author: z.string(),
    isbn: z.string(),
    callNumber: z.string(),
    coverColor: z.string(),
  }),
  user: z.object({
    id: IdSchema,
    fullName: z.string(),
    email: z.string(),
    cardNumber: z.string(),
  }),
  assignedCopy: z
    .object({
      id: IdSchema,
      barcode: z.string(),
    })
    .nullable(),
});
export type ReservationDetail = z.infer<typeof ReservationDetailSchema>;

export const ReservationListResponseSchema =
  createPaginatedResponseSchema(ReservationDetailSchema);
export type ReservationListResponse = z.infer<typeof ReservationListResponseSchema>;

export const ReservationMutationResponseSchema = z.object({
  reservation: ReservationDetailSchema,
});
export type ReservationMutationResponse = z.infer<typeof ReservationMutationResponseSchema>;

export const FulfillReservationResponseSchema = z.object({
  reservation: ReservationDetailSchema,
  loan: LoanDetailSchema,
});
export type FulfillReservationResponse = z.infer<typeof FulfillReservationResponseSchema>;

export const SweepExpiredResponseSchema = z.object({
  expiredReservationsCount: z.number().int().nonnegative(),
  reassignedReservationsCount: z.number().int().nonnegative(),
  releasedCopiesCount: z.number().int().nonnegative(),
  markedOverdueLoansCount: z.number().int().nonnegative(),
});
export type SweepExpiredResponse = z.infer<typeof SweepExpiredResponseSchema>;
