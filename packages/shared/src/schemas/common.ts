import { z } from 'zod';

export const IdSchema = z.string().min(1);

export const IsoDateTimeSchema = z.string().datetime({ offset: true }).or(z.string().datetime());

/**
 * Safely parses boolean query parameters without JavaScript's `Boolean("false") === true` pitfall.
 */
export const QueryBooleanSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((val) => val === true || val === 'true' || val === '1');

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PaginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type PaginationMeta = z.infer<typeof PaginationMetaSchema>;

export function createPaginatedResponseSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    meta: PaginationMetaSchema,
  });
}

export const IdParamSchema = z.object({
  id: IdSchema,
});
export type IdParam = z.infer<typeof IdParamSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  timestamp: IsoDateTimeSchema,
  database: z.enum(['up', 'down']),
  uptimeSeconds: z.number().nonnegative(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
