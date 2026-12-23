import {
  CreateReservationRequestSchema,
  FulfillReservationResponseSchema,
  IdParamSchema,
  ReservationListQuerySchema,
  ReservationListResponseSchema,
  ReservationMutationResponseSchema,
  SweepExpiredResponseSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { buildPaginationMeta, serializeReservationDetail } from '../../lib/serializers.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import {
  cancelReservation,
  computeLiveQueuePositionMap,
  createReservation,
  fulfillReservation,
  RESERVATION_INCLUDE,
} from '../../services/reservation.service.js';
import { sweepExpiredAndOverdue } from '../../services/sweep.service.js';

export const reservationsRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/reservations',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Reservations'],
        summary: 'Join the waitlist for a book with zero available copies',
        body: CreateReservationRequestSchema,
        response: {
          201: ReservationMutationResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await createReservation(app.prisma, request.user, request.body.bookId);
      return reply.status(201).send(result);
    },
  );

  app.get(
    '/reservations',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Reservations'],
        summary: 'List reservations (members see only own reservations; staff see all)',
        querystring: ReservationListQuerySchema,
        response: {
          200: ReservationListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, status, userId, bookId, q } = request.query;

      const andConditions: Prisma.ReservationWhereInput[] = [];

      if (request.user.role === 'MEMBER') {
        andConditions.push({ userId: request.user.id });
      } else if (userId) {
        andConditions.push({ userId });
      }

      if (status) {
        andConditions.push({ status });
      }
      if (bookId) {
        andConditions.push({ bookId });
      }
      if (q && q.length > 0) {
        andConditions.push({
          OR: [
            { book: { title: { contains: q } } },
            { book: { isbn: { contains: q } } },
            { user: { fullName: { contains: q } } },
            { user: { cardNumber: { contains: q } } },
          ],
        });
      }

      const where: Prisma.ReservationWhereInput =
        andConditions.length > 0 ? { AND: andConditions } : {};

      const [total, reservations] = await Promise.all([
        app.prisma.reservation.count({ where }),
        app.prisma.reservation.findMany({
          where,
          include: RESERVATION_INCLUDE,
          orderBy: [{ createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      const liveRankMap = await computeLiveQueuePositionMap(app.prisma, reservations);

      return reply.status(200).send({
        items: reservations.map((r) =>
          serializeReservationDetail(r, liveRankMap.get(r.id)),
        ),
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.post(
    '/reservations/:id/cancel',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Reservations'],
        summary: 'Cancel a queued or ready-for-pickup reservation (releases or rolls held copy)',
        params: IdParamSchema,
        response: {
          200: ReservationMutationResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await cancelReservation(app.prisma, request.user, request.params.id);
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/reservations/:id/fulfill',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Reservations'],
        summary: 'Confirm hold pickup and atomically create an active loan',
        params: IdParamSchema,
        response: {
          200: FulfillReservationResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await fulfillReservation(app.prisma, request.user, request.params.id);
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/reservations/sweep-expired',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Reservations'],
        summary: 'Sweep overdue loans and expired holds with automatic hold rollover',
        response: {
          200: SweepExpiredResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await sweepExpiredAndOverdue(app.prisma, {
        actorId: request.user.id,
        recordSweepAudit: true,
      });
      return reply.status(200).send(result);
    },
  );
};
