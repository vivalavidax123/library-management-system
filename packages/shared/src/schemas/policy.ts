import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common.js';

export const LibraryPolicySchema = z.object({
  id: IdSchema,
  maxConcurrentLoans: z.number().int().min(1).max(50),
  loanPeriodDays: z.number().int().min(1).max(180),
  maxRenewals: z.number().int().min(0).max(10),
  renewalPeriodDays: z.number().int().min(1).max(60),
  dailyOverdueFineCents: z.number().int().min(0).max(10000),
  maxUnpaidFineCents: z.number().int().min(0).max(100000),
  reservationHoldDays: z.number().int().min(1).max(30),
  blockLoanOnOverdue: z.boolean(),
  updatedAt: IsoDateTimeSchema,
});
export type LibraryPolicy = z.infer<typeof LibraryPolicySchema>;

export const UpdateLibraryPolicyRequestSchema = z
  .object({
    maxConcurrentLoans: z.coerce.number().int().min(1).max(50).optional(),
    loanPeriodDays: z.coerce.number().int().min(1).max(180).optional(),
    maxRenewals: z.coerce.number().int().min(0).max(10).optional(),
    renewalPeriodDays: z.coerce.number().int().min(1).max(60).optional(),
    dailyOverdueFineCents: z.coerce.number().int().min(0).max(10000).optional(),
    maxUnpaidFineCents: z.coerce.number().int().min(0).max(100000).optional(),
    reservationHoldDays: z.coerce.number().int().min(1).max(30).optional(),
    blockLoanOnOverdue: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one policy field must be provided',
  });
export type UpdateLibraryPolicyRequest = z.infer<typeof UpdateLibraryPolicyRequestSchema>;

export const LibraryPolicyResponseSchema = z.object({
  policy: LibraryPolicySchema,
});
export type LibraryPolicyResponse = z.infer<typeof LibraryPolicyResponseSchema>;
