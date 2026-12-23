import {
  IdParamSchema,
  MemberDetailSchema,
  MemberListQuerySchema,
  MemberListResponseSchema,
  UpdateMemberStatusRequestSchema,
  UpdateMemberStatusResponseSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import {
  buildPaginationMeta,
  serializeFineDetail,
  serializeLoanDetail,
  serializeReservationDetail,
  serializeUserSummary,
} from '../../lib/serializers.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { evaluateBorrowerEligibility } from '../../services/eligibility.service.js';
import { createNotification } from '../../services/notification.service.js';
import { getPolicy } from '../../services/policy.service.js';
import {
  computeLiveQueuePositionMap,
  RESERVATION_INCLUDE,
} from '../../services/reservation.service.js';

export const membersRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/members',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Members'],
        summary: 'Search and list library users with live circulation metrics',
        querystring: MemberListQuerySchema,
        response: {
          200: MemberListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, q, role, status } = request.query;
      const now = new Date();

      const where: Prisma.UserWhereInput = {};
      if (role) {
        where.role = role;
      }
      if (status) {
        where.status = status;
      }
      if (q && q.length > 0) {
        where.OR = [
          { fullName: { contains: q } },
          { email: { contains: q } },
          { cardNumber: { contains: q } },
        ];
      }

      const [total, users] = await Promise.all([
        app.prisma.user.count({ where }),
        app.prisma.user.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            email: true,
            cardNumber: true,
            fullName: true,
            role: true,
            status: true,
            createdAt: true,
            loans: {
              where: { status: { in: ['ACTIVE', 'OVERDUE'] } },
              select: { status: true, dueAt: true },
            },
            fines: {
              where: { status: 'UNPAID' },
              select: { amountCents: true },
            },
            reservations: {
              where: { status: { in: ['QUEUED', 'READY_FOR_PICKUP'] } },
              select: { id: true },
            },
          },
        }),
      ]);

      const items = users.map((u) => {
        const activeLoanCount = u.loans.length;
        const overdueLoanCount = u.loans.filter(
          (l) => l.status === 'OVERDUE' || l.dueAt.getTime() < now.getTime(),
        ).length;
        const unpaidFineCents = u.fines.reduce((sum, f) => sum + f.amountCents, 0);
        const activeReservationCount = u.reservations.length;

        return {
          ...serializeUserSummary(u),
          activeLoanCount,
          overdueLoanCount,
          unpaidFineCents,
          activeReservationCount,
        };
      });

      return reply.status(200).send({
        items,
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.get(
    '/members/:id',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Members'],
        summary: 'Get member detail with 5-point eligibility breakdown, recent loans, reservations, and fines',
        params: IdParamSchema,
        response: {
          200: MemberDetailSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;

      if (request.user.role === 'MEMBER' && request.user.id !== id) {
        throw AppError.forbidden(
          'FORBIDDEN',
          'Members may only view their own account profile',
        );
      }

      const user = await app.prisma.user.findUnique({
        where: { id },
        select: {
          id: true,
          email: true,
          cardNumber: true,
          fullName: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });

      if (!user) {
        throw AppError.notFound('Member not found');
      }

      const now = new Date();
      const policy = await getPolicy(app.prisma);

      const [{ eligibility }, recentLoans, activeReservations, unpaidFines] = await Promise.all([
        evaluateBorrowerEligibility(app.prisma, user, policy, undefined, now),
        app.prisma.loan.findMany({
          where: { userId: user.id },
          include: {
            copy: {
              include: {
                book: {
                  select: {
                    id: true,
                    title: true,
                    author: true,
                    isbn: true,
                    callNumber: true,
                    coverColor: true,
                  },
                },
              },
            },
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
                cardNumber: true,
              },
            },
          },
          orderBy: { borrowedAt: 'desc' },
          take: 15,
        }),
        app.prisma.reservation.findMany({
          where: {
            userId: user.id,
            status: { in: ['QUEUED', 'READY_FOR_PICKUP'] },
          },
          include: RESERVATION_INCLUDE,
          orderBy: { createdAt: 'asc' },
        }),
        app.prisma.fine.findMany({
          where: {
            userId: user.id,
            status: 'UNPAID',
          },
          include: {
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
                    book: { select: { title: true } },
                  },
                },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      const activeLoanBookIds = Array.from(
        new Set(recentLoans.filter((l) => l.status === 'ACTIVE').map((l) => l.copy.bookId)),
      );
      const [queuedReservations, liveRankMap] = await Promise.all([
        activeLoanBookIds.length > 0
          ? app.prisma.reservation.findMany({
              where: { bookId: { in: activeLoanBookIds }, status: 'QUEUED' },
              select: { bookId: true },
              distinct: ['bookId'],
            })
          : Promise.resolve([]),
        computeLiveQueuePositionMap(app.prisma, activeReservations),
      ]);
      const queuedBookIds = new Set(queuedReservations.map((r) => r.bookId));

      return reply.status(200).send({
        ...serializeUserSummary(user),
        activeLoanCount: eligibility.activeLoanCount,
        overdueLoanCount: eligibility.overdueLoanCount,
        unpaidFineCents: eligibility.unpaidFineCents,
        activeReservationCount: activeReservations.length,
        eligibility,
        recentLoans: recentLoans.map((l) =>
          serializeLoanDetail(l, policy.maxRenewals, queuedBookIds, now),
        ),
        activeReservations: activeReservations.map((r) =>
          serializeReservationDetail(r, liveRankMap.get(r.id)),
        ),
        unpaidFines: unpaidFines.map(serializeFineDetail),
      });
    },
  );

  app.patch(
    '/members/:id/status',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Members'],
        summary: 'Update member account status (ACTIVE, FROZEN, SUSPENDED); bumps tokenVersion on SUSPENDED',
        params: IdParamSchema,
        body: UpdateMemberStatusRequestSchema,
        response: {
          200: UpdateMemberStatusResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const { status: nextStatus, reason } = request.body;

      if (id === request.user.id) {
        throw AppError.forbidden(
          'FORBIDDEN',
          'You cannot modify your own account status',
        );
      }

      const updatedUser = await app.prisma.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id },
        });

        if (!target) {
          throw AppError.notFound('Member account not found');
        }

        if (request.user.role === 'LIBRARIAN' && target.role !== 'MEMBER') {
          throw AppError.forbidden(
            'FORBIDDEN',
            'Librarians may only modify MEMBER accounts',
          );
        }

        const updated = await tx.user.update({
          where: { id: target.id },
          data: {
            status: nextStatus,
            ...(nextStatus === 'SUSPENDED' ? { tokenVersion: { increment: 1 } } : {}),
          },
        });

        await createNotification(tx, {
          userId: target.id,
          type: 'ACCOUNT_STATUS_CHANGED',
          title: `Account Status Updated: ${nextStatus}`,
          content: reason
            ? `Your library account status has been changed from ${target.status} to ${nextStatus}. Reason: ${reason}`
            : `Your library account status has been changed from ${target.status} to ${nextStatus}.`,
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'USER_STATUS_CHANGED',
          targetType: 'User',
          targetId: target.id,
          metadata: {
            previousStatus: target.status,
            newStatus: nextStatus,
            revokedSessions: nextStatus === 'SUSPENDED',
            ...(reason ? { reason } : {}),
          },
        });

        return updated;
      });

      return reply.status(200).send({
        user: serializeUserSummary(updatedUser),
      });
    },
  );
};
