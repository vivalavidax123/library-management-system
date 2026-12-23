import { z } from 'zod';
import { CopyConditionSchema, CopyStatusSchema } from '../enums.js';
import { BookCopySummarySchema } from './book.js';
import { IdSchema } from './common.js';

export const CopyIdParamSchema = z.object({
  copyId: IdSchema,
});
export type CopyIdParam = z.infer<typeof CopyIdParamSchema>;

export const CreateCopiesRequestSchema = z
  .object({
    barcode: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{3,40}$/, 'Barcode must be 3-40 uppercase letters, digits, or hyphens')
      .optional(),
    count: z.coerce.number().int().min(1).max(20).default(1),
    condition: CopyConditionSchema.default('NEW'),
  })
  .refine((data) => !(data.barcode && data.count > 1), {
    message: 'Custom barcode can only be provided when count is 1',
    path: ['barcode'],
  });
export type CreateCopiesRequest = z.infer<typeof CreateCopiesRequestSchema>;

export const CreateCopiesResponseSchema = z.object({
  items: z.array(BookCopySummarySchema),
});
export type CreateCopiesResponse = z.infer<typeof CreateCopiesResponseSchema>;

export const UpdateCopyRequestSchema = z
  .object({
    status: CopyStatusSchema.optional(),
    condition: CopyConditionSchema.optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((data) => data.status !== undefined || data.condition !== undefined, {
    message: 'At least one of status or condition must be provided',
  });
export type UpdateCopyRequest = z.infer<typeof UpdateCopyRequestSchema>;

export const CopyDetailSchema = BookCopySummarySchema.extend({
  bookTitle: z.string().optional(),
  bookIsbn: z.string().optional(),
  bookAuthor: z.string().optional(),
});
export type CopyDetail = z.infer<typeof CopyDetailSchema>;
