import {
  AnalyticsOverviewSchema,
  AuditLogListResponseSchema,
  AuditLogQuerySchema,
  CreateStaffUserRequestSchema,
  CreateStaffUserResponseSchema,
  LibraryPolicyResponseSchema,
  UpdateLibraryPolicyRequestSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { addDays, formatDateYmd } from '../../lib/dates.js';
import { AppError } from '../../lib/errors.js';
import { generateCardNumber } from '../../lib/generators.js';
import {
  buildPaginationMeta,
  serializeAuditLog,
  serializePolicy,
  serializeUserSummary,
} from '../../lib/serializers.js';
import { requireAuth, requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { getPolicy, updatePolicy } from '../../services/policy.service.js';

const BCRYPT_ROUNDS = 10;

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/admin/policy',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Admin'],
        summary: 'Read active library circulation policy (accessible to authenticated members & staff)',
        response: {
          200: LibraryPolicyResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const policy = await getPolicy(app.prisma);
      return reply.status(200).send({
        policy: serializePolicy(policy),
      });
    },
  );

  app.patch(
    '/admin/policy',
    {
      preHandler: [requireRole('ADMIN')],
      schema: {
        tags: ['Admin'],
        summary: 'Update global library circulation policy (ADMIN only)',
        body: UpdateLibraryPolicyRequestSchema,
        response: {
          200: LibraryPolicyResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const updated = await updatePolicy(app.prisma, request.user.id, request.body);
      return reply.status(200).send({
        policy: serializePolicy(updated),
      });
    },
  );

  app.get(
    '/admin/analytics',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Admin'],
        summary: 'Get real-time KPIs, 30-day circulation trend, category distribution, and top 10 books',
        response: {
          200: AnalyticsOverviewSchema,
        },
      },
    },
    async (_request, reply) => {
      const now = new Date();
      const trendDays = 30;
      const startDate = addDays(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), -(trendDays - 1));

      const [
        totalBooks,
        copyStatusGroups,
        activeLoansList,
        reservationStatusGroups,
        totalMembers,
        unpaidFinesAgg,
        paidFinesAgg,
        recentLoansForTrend,
        categoriesWithBooks,
        booksWithLoanCounts,
      ] = await Promise.all([
        app.prisma.book.count(),
        app.prisma.bookCopy.groupBy({
          by: ['status'],
          _count: { _all: true },
        }),
        app.prisma.loan.findMany({
          where: { status: { in: ['ACTIVE', 'OVERDUE'] } },
          select: { status: true, dueAt: true },
        }),
        app.prisma.reservation.groupBy({
          by: ['status'],
          where: { status: { in: ['QUEUED', 'READY_FOR_PICKUP'] } },
          _count: { _all: true },
        }),
        app.prisma.user.count({ where: { role: 'MEMBER' } }),
        app.prisma.fine.aggregate({
          where: { status: 'UNPAID' },
          _sum: { amountCents: true },
        }),
        app.prisma.fine.aggregate({
          where: { status: 'PAID' },
          _sum: { amountCents: true },
        }),
        app.prisma.loan.findMany({
          where: {
            OR: [
              { borrowedAt: { gte: startDate } },
              { returnedAt: { gte: startDate } },
            ],
          },
          select: { borrowedAt: true, returnedAt: true },
        }),
        app.prisma.category.findMany({
          orderBy: { name: 'asc' },
          include: {
            books: {
              select: {
                id: true,
                copies: {
                  select: {
                    id: true,
                    loans: {
                      where: { status: { in: ['ACTIVE', 'OVERDUE'] } },
                      select: { id: true },
                    },
                  },
                },
              },
            },
          },
        }),
        app.prisma.book.findMany({
          include: {
            category: { select: { name: true } },
            copies: {
              select: {
                status: true,
                _count: { select: { loans: true } },
              },
            },
          },
        }),
      ]);

      let totalCopies = 0;
      let availableCopies = 0;
      let checkedOutCopies = 0;
      let reservedHoldCopies = 0;

      for (const group of copyStatusGroups) {
        const count = group._count._all;
        totalCopies += count;
        if (group.status === 'AVAILABLE') availableCopies = count;
        else if (group.status === 'CHECKED_OUT') checkedOutCopies = count;
        else if (group.status === 'RESERVED_HOLD') reservedHoldCopies = count;
      }

      const activeLoans = activeLoansList.length;
      const overdueLoans = activeLoansList.filter(
        (l) => l.status === 'OVERDUE' || l.dueAt.getTime() < now.getTime(),
      ).length;

      let activeReservations = 0;
      let readyForPickupCount = 0;
      for (const group of reservationStatusGroups) {
        activeReservations += group._count._all;
        if (group.status === 'READY_FOR_PICKUP') {
          readyForPickupCount = group._count._all;
        }
      }

      const utilizationRate =
        totalCopies > 0
          ? Math.min(100, Math.round(((checkedOutCopies + reservedHoldCopies) / totalCopies) * 1000) / 10)
          : 0;
      const overdueRate =
        activeLoans > 0
          ? Math.min(100, Math.round((overdueLoans / activeLoans) * 1000) / 10)
          : 0;

      // Build 30-day trend map
      const trendBuckets = new Map<string, { checkouts: number; returns: number }>();
      for (let i = 0; i < trendDays; i += 1) {
        const day = addDays(startDate, i);
        trendBuckets.set(formatDateYmd(day), { checkouts: 0, returns: 0 });
      }

      for (const loan of recentLoansForTrend) {
        const borrowDay = formatDateYmd(loan.borrowedAt);
        const borrowBucket = trendBuckets.get(borrowDay);
        if (borrowBucket) {
          borrowBucket.checkouts += 1;
        }
        if (loan.returnedAt) {
          const returnDay = formatDateYmd(loan.returnedAt);
          const returnBucket = trendBuckets.get(returnDay);
          if (returnBucket) {
            returnBucket.returns += 1;
          }
        }
      }

      const circulationTrend = Array.from(trendBuckets.entries()).map(([date, counts]) => ({
        date,
        checkouts: counts.checkouts,
        returns: counts.returns,
      }));

      const categoryDistribution = categoriesWithBooks.map((cat) => {
        const bookCount = cat.books.length;
        let copyCount = 0;
        let activeLoanCount = 0;
        for (const b of cat.books) {
          copyCount += b.copies.length;
          for (const c of b.copies) {
            activeLoanCount += c.loans.length;
          }
        }
        return {
          categoryId: cat.id,
          categoryName: cat.name,
          categoryCode: cat.code,
          bookCount,
          copyCount,
          activeLoanCount,
        };
      });

      const topBooks = booksWithLoanCounts
        .map((book) => {
          const loanCount = book.copies.reduce((sum, c) => sum + c._count.loans, 0);
          const avail = book.copies.filter((c) => c.status === 'AVAILABLE').length;
          return {
            bookId: book.id,
            title: book.title,
            author: book.author,
            isbn: book.isbn,
            categoryName: book.category.name,
            loanCount,
            availableCopies: avail,
            totalCopies: book.copies.length,
          };
        })
        .sort((a, b) => {
          if (b.loanCount !== a.loanCount) return b.loanCount - a.loanCount;
          return a.title.localeCompare(b.title);
        })
        .slice(0, 10);

      return reply.status(200).send({
        kpis: {
          totalBooks,
          totalCopies,
          availableCopies,
          checkedOutCopies,
          reservedHoldCopies,
          utilizationRate,
          activeLoans,
          overdueLoans,
          overdueRate,
          activeReservations,
          readyForPickupCount,
          totalMembers,
          unpaidFinesCents: unpaidFinesAgg._sum.amountCents ?? 0,
          collectedFinesCents: paidFinesAgg._sum.amountCents ?? 0,
        },
        circulationTrend,
        categoryDistribution,
        topBooks,
      });
    },
  );

  app.get(
    '/admin/audit-logs',
    {
      preHandler: [requireRole('ADMIN')],
      schema: {
        tags: ['Admin'],
        summary: 'Query paginated, filterable system audit trail (ADMIN only)',
        querystring: AuditLogQuerySchema,
        response: {
          200: AuditLogListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, action, actorId, targetType, targetId, from, to } = request.query;

      const where: Prisma.AuditLogWhereInput = {};
      if (action) where.action = action;
      if (actorId) where.actorId = actorId;
      if (targetType) where.targetType = targetType;
      if (targetId) where.targetId = targetId;

      if (from || to) {
        where.createdAt = {
          ...(from ? { gte: new Date(from) } : {}),
          ...(to ? { lte: new Date(to) } : {}),
        };
      }

      const [total, logs] = await Promise.all([
        app.prisma.auditLog.count({ where }),
        app.prisma.auditLog.findMany({
          where,
          include: {
            actor: {
              select: { fullName: true, role: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      return reply.status(200).send({
        items: logs.map(serializeAuditLog),
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.post(
    '/admin/users',
    {
      preHandler: [requireRole('ADMIN')],
      schema: {
        tags: ['Admin'],
        summary: 'Create a LIBRARIAN or ADMIN staff account (ADMIN only)',
        body: CreateStaffUserRequestSchema,
        response: {
          201: CreateStaffUserResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { email, password, fullName, role } = request.body;

      const existing = await app.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing) {
        throw AppError.conflict('EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

      const created = await app.prisma.$transaction(async (tx) => {
        const cardNumber = await generateCardNumber(tx, role);
        const user = await tx.user.create({
          data: {
            email,
            passwordHash,
            fullName,
            cardNumber,
            role,
            status: 'ACTIVE',
            tokenVersion: 0,
          },
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'USER_CREATED',
          targetType: 'User',
          targetId: user.id,
          metadata: {
            email: user.email,
            cardNumber: user.cardNumber,
            role: user.role,
          },
        });

        return user;
      });

      return reply.status(201).send({
        user: serializeUserSummary(created),
      });
    },
  );
};
