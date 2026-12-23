import { z } from 'zod';
import { IdSchema, IsoDateTimeSchema } from './common.js';

export const CategorySchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(100),
  code: z.string().min(1).max(20),
  description: z.string().max(500),
  bookCount: z.number().int().nonnegative().optional(),
  createdAt: IsoDateTimeSchema.optional(),
});
export type Category = z.infer<typeof CategorySchema>;

export const CreateCategoryRequestSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, 'Code must be 2-20 uppercase letters, digits, or hyphens'),
  description: z.string().trim().max(500).default(''),
});
export type CreateCategoryRequest = z.infer<typeof CreateCategoryRequestSchema>;

export const CategoryListResponseSchema = z.object({
  items: z.array(CategorySchema),
});
export type CategoryListResponse = z.infer<typeof CategoryListResponseSchema>;
