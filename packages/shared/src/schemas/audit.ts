import { z } from 'zod';
import { AuditActionSchema, UserRoleSchema } from '../enums.js';
import {
  createPaginatedResponseSchema,
  IdSchema,
  IsoDateTimeSchema,
  PaginationQuerySchema,
} from './common.js';

export const AuditLogQuerySchema = PaginationQuerySchema.extend({
  action: AuditActionSchema.optional(),
  actorId: IdSchema.optional(),
  targetType: z.string().trim().max(50).optional(),
  targetId: IdSchema.optional(),
  from: IsoDateTimeSchema.optional(),
  to: IsoDateTimeSchema.optional(),
});
export type AuditLogQuery = z.infer<typeof AuditLogQuerySchema>;

export const AuditLogItemSchema = z.object({
  id: IdSchema,
  actorId: IdSchema.nullable(),
  actorName: z.string().nullable(),
  actorRole: UserRoleSchema.nullable(),
  action: AuditActionSchema,
  targetType: z.string(),
  targetId: z.string(),
  metadataJson: z.string(),
  createdAt: IsoDateTimeSchema,
});
export type AuditLogItem = z.infer<typeof AuditLogItemSchema>;

export const AuditLogListResponseSchema = createPaginatedResponseSchema(AuditLogItemSchema);
export type AuditLogListResponse = z.infer<typeof AuditLogListResponseSchema>;
