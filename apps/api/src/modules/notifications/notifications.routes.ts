import {
  IdParamSchema,
  MarkAllReadResponseSchema,
  MarkNotificationReadResponseSchema,
  NotificationListQuerySchema,
  NotificationListResponseSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { buildPaginationMeta, serializeNotification } from '../../lib/serializers.js';
import { requireAuth } from '../../plugins/auth.js';

export const notificationsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/notifications',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Notifications'],
        summary: 'List authenticated user notifications with total unread count',
        querystring: NotificationListQuerySchema,
        response: {
          200: NotificationListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, unreadOnly } = request.query;
      const userId = request.user.id;

      const where: Prisma.NotificationWhereInput = {
        userId,
        ...(unreadOnly === true ? { isRead: false } : {}),
      };

      const [total, unreadCount, items] = await Promise.all([
        app.prisma.notification.count({ where }),
        app.prisma.notification.count({ where: { userId, isRead: false } }),
        app.prisma.notification.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      return reply.status(200).send({
        items: items.map(serializeNotification),
        meta: buildPaginationMeta(page, pageSize, total),
        unreadCount,
      });
    },
  );

  app.patch(
    '/notifications/:id/read',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Notifications'],
        summary: 'Mark a single owned notification as read',
        params: IdParamSchema,
        response: {
          200: MarkNotificationReadResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const existing = await app.prisma.notification.findFirst({
        where: { id, userId: request.user.id },
      });

      if (!existing) {
        throw AppError.notFound('Notification not found');
      }

      const updated = existing.isRead
        ? existing
        : await app.prisma.notification.update({
            where: { id: existing.id },
            data: { isRead: true },
          });

      return reply.status(200).send({
        notification: serializeNotification(updated),
      });
    },
  );

  app.post(
    '/notifications/read-all',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Notifications'],
        summary: 'Mark all unread notifications of the authenticated user as read',
        response: {
          200: MarkAllReadResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await app.prisma.notification.updateMany({
        where: { userId: request.user.id, isRead: false },
        data: { isRead: true },
      });

      return reply.status(200).send({
        updatedCount: result.count,
      });
    },
  );
};
