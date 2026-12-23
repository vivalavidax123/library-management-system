import { z } from 'zod';
import { NotificationTypeSchema } from '../enums.js';
import {
  IdSchema,
  IsoDateTimeSchema,
  PaginationMetaSchema,
  PaginationQuerySchema,
  QueryBooleanSchema,
} from './common.js';

export const NotificationSchema = z.object({
  id: IdSchema,
  userId: IdSchema,
  type: NotificationTypeSchema,
  title: z.string(),
  content: z.string(),
  isRead: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type NotificationItem = z.infer<typeof NotificationSchema>;

export const NotificationListQuerySchema = PaginationQuerySchema.extend({
  unreadOnly: QueryBooleanSchema.optional(),
});
export type NotificationListQuery = z.infer<typeof NotificationListQuerySchema>;

export const NotificationListResponseSchema = z.object({
  items: z.array(NotificationSchema),
  meta: PaginationMetaSchema,
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationListResponse = z.infer<typeof NotificationListResponseSchema>;

export const MarkNotificationReadResponseSchema = z.object({
  notification: NotificationSchema,
});
export type MarkNotificationReadResponse = z.infer<typeof MarkNotificationReadResponseSchema>;

export const MarkAllReadResponseSchema = z.object({
  updatedCount: z.number().int().nonnegative(),
});
export type MarkAllReadResponse = z.infer<typeof MarkAllReadResponseSchema>;
