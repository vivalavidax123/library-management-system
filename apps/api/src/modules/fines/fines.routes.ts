import {
  FineActionResponseSchema,
  FineListQuerySchema,
  FineListResponseSchema,
  IdParamSchema,
  WaiveFineRequestSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { buildPaginationMeta, serializeFineDetail } from '../../lib/serializers.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { createNotification } from '../../services/notification.service.js';

const FINE_INCLUDE = {
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      cardNumber: true,
    },
  },
  loan: {
    select: {
      id: true,
      dueAt: true,
      returnedAt: true,
      copy: {
        select: {
          barcode: true,
          book: {
            select: { title: true },
          },
        },
      },
    },
  },
} as const;

export const finesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/fines',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Fines'],
        summary: 'List fines (members see only own fines; staff see all)',
        querystring: FineListQuerySchema,
        response: {
          200: FineListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, status, userId, reason } = request.query;

      const where: Prisma.FineWhereInput = {};
      if (request.user.role === 'MEMBER') {
        where.userId = request.user.id;
      } else if (userId) {
        where.userId = userId;
      }

      if (status) {
        where.status = status;
      }
      if (reason) {
        where.reason = reason;
      }

      const [total, fines] = await Promise.all([
        app.prisma.fine.count({ where }),
        app.prisma.fine.findMany({
          where,
          include: FINE_INCLUDE,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      return reply.status(200).send({
        items: fines.map(serializeFineDetail),
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.post(
    '/fines/:id/pay',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Fines'],
        summary: 'Pay an unpaid fine (owner or staff; permitted for FROZEN accounts)',
        params: IdParamSchema,
        response: {
          200: FineActionResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const now = new Date();

      const updatedFine = await app.prisma.$transaction(async (tx) => {
        const existing = await tx.fine.findUnique({
          where: { id },
          include: FINE_INCLUDE,
        });

        if (!existing) {
          throw AppError.notFound('Fine not found');
        }

        if (request.user.role === 'MEMBER' && existing.userId !== request.user.id) {
          throw AppError.forbidden('FORBIDDEN', 'You may only pay your own fines');
        }

        if (existing.status !== 'UNPAID') {
          throw AppError.conflict(
            'FINE_ALREADY_SETTLED',
            `This fine has already been ${existing.status.toLowerCase()}`,
          );
        }

        const updated = await tx.fine.updateMany({
          where: { id: existing.id, status: 'UNPAID' },
          data: { status: 'PAID', paidAt: now },
        });

        if (updated.count !== 1) {
          throw AppError.conflict(
            'FINE_ALREADY_SETTLED',
            'Fine was settled concurrently',
          );
        }

        await createNotification(tx, {
          userId: existing.userId,
          type: 'FINE_PAID',
          title: `Fine Paid: $${(existing.amountCents / 100).toFixed(2)}`,
          content: `Your payment of $${(existing.amountCents / 100).toFixed(2)} for "${existing.loan.copy.book.title}" has been recorded. Thank you.`,
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'FINE_PAID',
          targetType: 'Fine',
          targetId: existing.id,
          metadata: {
            userId: existing.userId,
            loanId: existing.loanId,
            amountCents: existing.amountCents,
          },
        });

        return tx.fine.findUniqueOrThrow({
          where: { id: existing.id },
          include: FINE_INCLUDE,
        });
      });

      return reply.status(200).send({
        fine: serializeFineDetail(updatedFine),
      });
    },
  );

  app.post(
    '/fines/:id/waive',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Fines'],
        summary: 'Waive an unpaid fine with an audited reason',
        params: IdParamSchema,
        body: WaiveFineRequestSchema,
        response: {
          200: FineActionResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { reason } = request.body;

      const updatedFine = await app.prisma.$transaction(async (tx) => {
        const existing = await tx.fine.findUnique({
          where: { id },
          include: FINE_INCLUDE,
        });

        if (!existing) {
          throw AppError.notFound('Fine not found');
        }

        if (existing.status !== 'UNPAID') {
          throw AppError.conflict(
            'FINE_ALREADY_SETTLED',
            `This fine has already been ${existing.status.toLowerCase()}`,
          );
        }

        const updated = await tx.fine.updateMany({
          where: { id: existing.id, status: 'UNPAID' },
          data: {
            status: 'WAIVED',
            waivedById: request.user.id,
            waiveReason: reason,
          },
        });

        if (updated.count !== 1) {
          throw AppError.conflict(
            'FINE_ALREADY_SETTLED',
            'Fine was settled concurrently',
          );
        }

        await createNotification(tx, {
          userId: existing.userId,
          type: 'FINE_WAIVED',
          title: `Fine Waived: $${(existing.amountCents / 100).toFixed(2)}`,
          content: `Your fine of $${(existing.amountCents / 100).toFixed(2)} for "${existing.loan.copy.book.title}" has been waived by staff. Reason: ${reason}`,
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'FINE_WAIVED',
          targetType: 'Fine',
          targetId: existing.id,
          metadata: {
            userId: existing.userId,
            loanId: existing.loanId,
            amountCents: existing.amountCents,
            waiveReason: reason,
          },
        });

        return tx.fine.findUniqueOrThrow({
          where: { id: existing.id },
          include: FINE_INCLUDE,
        });
      });

      return reply.status(200).send({
        fine: serializeFineDetail(updatedFine),
      });
    },
  );
};
