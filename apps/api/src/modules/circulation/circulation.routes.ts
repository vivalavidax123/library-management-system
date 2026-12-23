import {
  CheckoutRequestSchema,
  CheckoutResponseSchema,
  LoanIdParamSchema,
  LoanListQuerySchema,
  LoanListResponseSchema,
  RenewResponseSchema,
  ReportLostRequestSchema,
  ReportLostResponseSchema,
  ReturnRequestSchema,
  ReturnResponseSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { buildPaginationMeta, serializeLoanDetail } from '../../lib/serializers.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import {
  checkoutBook,
  renewLoan,
  reportLoanLost,
  returnBook,
} from '../../services/circulation.service.js';
import { getPolicy } from '../../services/policy.service.js';

export const circulationRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/circulation/checkout',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Circulation'],
        summary: 'Check out a book copy (self-checkout or staff proxy checkout)',
        body: CheckoutRequestSchema,
        response: {
          201: CheckoutResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await checkoutBook(app.prisma, request.user, request.body);
      return reply.status(201).send(result);
    },
  );

  app.post(
    '/circulation/return',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Circulation'],
        summary: 'Return a checked-out book copy, assess overdue fine, and allocate holds',
        body: ReturnRequestSchema,
        response: {
          200: ReturnResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await returnBook(app.prisma, request.user, request.body);
      return reply.status(200).send(result);
    },
  );

  app.post(
    '/circulation/loans/:loanId/renew',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Circulation'],
        summary: 'Renew an active loan',
        params: LoanIdParamSchema,
        response: {
          200: RenewResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await renewLoan(app.prisma, request.user, request.params.loanId);
      return reply.status(200).send(result);
    },
  );

  app.get(
    '/circulation/loans',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Circulation'],
        summary: 'List loans (members see only own loans; staff can filter all)',
        querystring: LoanListQuerySchema,
        response: {
          200: LoanListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, status, userId, memberCardNumber, bookId, overdueOnly, q } =
        request.query;
      const now = new Date();

      const andConditions: Prisma.LoanWhereInput[] = [];

      // Strict server-side scoping for MEMBER role
      if (request.user.role === 'MEMBER') {
        andConditions.push({ userId: request.user.id });
      } else {
        if (userId) {
          andConditions.push({ userId });
        }
        if (memberCardNumber) {
          andConditions.push({ user: { cardNumber: memberCardNumber } });
        }
      }

      if (status) {
        andConditions.push({ status });
      }
      if (bookId) {
        andConditions.push({ copy: { bookId } });
      }
      if (overdueOnly === true) {
        andConditions.push({
          OR: [
            { status: 'OVERDUE' },
            { status: 'ACTIVE', dueAt: { lt: now } },
          ],
        });
      }
      if (q && q.length > 0) {
        andConditions.push({
          OR: [
            { copy: { barcode: { contains: q } } },
            { copy: { book: { title: { contains: q } } } },
            { copy: { book: { isbn: { contains: q } } } },
            { user: { fullName: { contains: q } } },
            { user: { cardNumber: { contains: q } } },
          ],
        });
      }

      const where: Prisma.LoanWhereInput =
        andConditions.length > 0 ? { AND: andConditions } : {};

      const [total, loans, policy] = await Promise.all([
        app.prisma.loan.count({ where }),
        app.prisma.loan.findMany({
          where,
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
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        getPolicy(app.prisma),
      ]);

      const activeLoanBookIds = Array.from(
        new Set(loans.filter((l) => l.status === 'ACTIVE').map((l) => l.copy.bookId)),
      );
      const queuedReservations =
        activeLoanBookIds.length > 0
          ? await app.prisma.reservation.findMany({
              where: { bookId: { in: activeLoanBookIds }, status: 'QUEUED' },
              select: { bookId: true },
              distinct: ['bookId'],
            })
          : [];
      const queuedBookIds = new Set(queuedReservations.map((r) => r.bookId));

      return reply.status(200).send({
        items: loans.map((l) => serializeLoanDetail(l, policy.maxRenewals, queuedBookIds, now)),
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.post(
    '/circulation/loans/:loanId/report-lost',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Circulation'],
        summary: 'Report an active or overdue loan as lost and assess replacement fine',
        params: LoanIdParamSchema,
        body: ReportLostRequestSchema,
        response: {
          200: ReportLostResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await reportLoanLost(
        app.prisma,
        request.user,
        request.params.loanId,
        request.body,
      );
      return reply.status(200).send(result);
    },
  );
};
