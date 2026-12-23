import {
  BookDetailSchema,
  BookListQuerySchema,
  BookListResponseSchema,
  type BookUserContext,
  CreateBookRequestSchema,
  DeleteBookResponseSchema,
  IdParamSchema,
  type ReservationStatus,
  UpdateBookRequestSchema,
} from '@lms/shared';
import type { Prisma } from '@prisma/client';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { generateNextBarcodes } from '../../lib/generators.js';
import {
  buildPaginationMeta,
  serializeBookDetail,
  serializeBookListItem,
} from '../../lib/serializers.js';
import { optionalAuth, requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { computeLiveQueuePosition } from '../../services/reservation.service.js';
import { loadBookAggregateCounts } from './book-aggregates.js';

const BOOK_INCLUDE = {
  category: {
    select: { id: true, name: true, code: true },
  },
  copies: true,
} as const;

export const booksRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/books',
    {
      schema: {
        tags: ['Books'],
        summary: 'Search and filter books in the catalog',
        querystring: BookListQuerySchema,
        response: {
          200: BookListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { page, pageSize, q, categoryId, availableOnly, sort } = request.query;

      const where: Prisma.BookWhereInput = {};
      if (categoryId) {
        where.categoryId = categoryId;
      }
      if (q && q.length > 0) {
        where.OR = [
          { title: { contains: q } },
          { author: { contains: q } },
          { isbn: { contains: q } },
          { callNumber: { contains: q } },
        ];
      }
      if (availableOnly === true) {
        where.copies = {
          some: { status: 'AVAILABLE' },
        };
      }

      if (sort === 'popular') {
        const allMatching = await app.prisma.book.findMany({
          where,
          include: {
            category: { select: { id: true, name: true, code: true } },
            copies: {
              include: {
                _count: { select: { loans: true } },
              },
            },
          },
        });

        allMatching.sort((a, b) => {
          const loansA = a.copies.reduce((sum, c) => sum + c._count.loans, 0);
          const loansB = b.copies.reduce((sum, c) => sum + c._count.loans, 0);
          if (loansB !== loansA) return loansB - loansA;
          return b.createdAt.getTime() - a.createdAt.getTime();
        });

        const total = allMatching.length;
        const start = (page - 1) * pageSize;
        const pageBooks = allMatching.slice(start, start + pageSize);
        const countsMap = await loadBookAggregateCounts(
          app.prisma,
          pageBooks.map((b) => b.id),
        );

        return reply.status(200).send({
          items: pageBooks.map((b) =>
            serializeBookListItem(
              b,
              countsMap.get(b.id) ?? { activeReservationCount: 0, activeLoanCount: 0 },
            ),
          ),
          meta: buildPaginationMeta(page, pageSize, total),
        });
      }

      const orderBy: Prisma.BookOrderByWithRelationInput =
        sort === 'title_asc'
          ? { title: 'asc' }
          : sort === 'title_desc'
            ? { title: 'desc' }
            : sort === 'year_desc'
              ? { publishYear: 'desc' }
              : { createdAt: 'desc' };

      const [total, books] = await Promise.all([
        app.prisma.book.count({ where }),
        app.prisma.book.findMany({
          where,
          include: BOOK_INCLUDE,
          orderBy,
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
      ]);

      const countsMap = await loadBookAggregateCounts(
        app.prisma,
        books.map((b) => b.id),
      );

      return reply.status(200).send({
        items: books.map((b) =>
          serializeBookListItem(
            b,
            countsMap.get(b.id) ?? { activeReservationCount: 0, activeLoanCount: 0 },
          ),
        ),
        meta: buildPaginationMeta(page, pageSize, total),
      });
    },
  );

  app.get(
    '/books/:id',
    {
      preHandler: [optionalAuth],
      schema: {
        tags: ['Books'],
        summary: 'Get detailed book info including physical copies and optional user context',
        params: IdParamSchema,
        response: {
          200: BookDetailSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const book = await app.prisma.book.findUnique({
        where: { id },
        include: BOOK_INCLUDE,
      });

      if (!book) {
        throw AppError.notFound('Book not found');
      }

      const countsMap = await loadBookAggregateCounts(app.prisma, [book.id]);
      const counts = countsMap.get(book.id) ?? {
        activeReservationCount: 0,
        activeLoanCount: 0,
      };

      let userContext: BookUserContext | undefined;

      if (request.user) {
        const userId = request.user.id;
        const [favorite, activeLoan, activeReservation] = await Promise.all([
          app.prisma.favorite.findUnique({
            where: { userId_bookId: { userId, bookId: book.id } },
            select: { id: true },
          }),
          app.prisma.loan.findFirst({
            where: {
              userId,
              status: { in: ['ACTIVE', 'OVERDUE'] },
              copy: { bookId: book.id },
            },
            select: { id: true },
          }),
          app.prisma.reservation.findFirst({
            where: {
              userId,
              bookId: book.id,
              status: { in: ['QUEUED', 'READY_FOR_PICKUP'] },
            },
            orderBy: { createdAt: 'desc' },
          }),
        ]);

        let queuePosition: number | null = null;
        if (activeReservation) {
          if (activeReservation.status === 'QUEUED') {
            queuePosition = await computeLiveQueuePosition(app.prisma, activeReservation);
          } else {
            queuePosition = 1;
          }
        }

        userContext = {
          isFavorited: Boolean(favorite),
          activeLoanId: activeLoan?.id ?? null,
          activeReservationId: activeReservation?.id ?? null,
          reservationStatus: activeReservation
            ? (activeReservation.status as ReservationStatus)
            : null,
          queuePosition,
        };
      }

      return reply.status(200).send(serializeBookDetail(book, counts, userContext));
    },
  );

  app.post(
    '/books',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Books'],
        summary: 'Catalog a new book and optionally create initial barcoded copies',
        body: CreateBookRequestSchema,
        response: {
          201: BookDetailSchema,
        },
      },
    },
    async (request, reply) => {
      const { initialCopyCount, coverUrl, ...bookData } = request.body;

      const created = await app.prisma.$transaction(async (tx) => {
        const category = await tx.category.findUnique({
          where: { id: bookData.categoryId },
          select: { id: true },
        });
        if (!category) {
          throw AppError.notFound('Category not found');
        }

        const existingIsbn = await tx.book.findUnique({
          where: { isbn: bookData.isbn },
          select: { id: true },
        });
        if (existingIsbn) {
          throw AppError.conflict('ISBN_ALREADY_EXISTS', 'A book with this ISBN already exists');
        }

        const book = await tx.book.create({
          data: {
            ...bookData,
            coverUrl: coverUrl ?? null,
          },
        });

        const createdBarcodes: string[] = [];
        if (initialCopyCount > 0) {
          const barcodes = await generateNextBarcodes(tx, initialCopyCount);
          for (const barcode of barcodes) {
            await tx.bookCopy.create({
              data: {
                bookId: book.id,
                barcode,
                status: 'AVAILABLE',
                condition: 'NEW',
                version: 1,
              },
            });
            createdBarcodes.push(barcode);
          }
        }

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'BOOK_CREATED',
          targetType: 'Book',
          targetId: book.id,
          metadata: {
            isbn: book.isbn,
            title: book.title,
            initialCopyCount,
            barcodes: createdBarcodes,
          },
        });

        return tx.book.findUniqueOrThrow({
          where: { id: book.id },
          include: BOOK_INCLUDE,
        });
      });

      return reply
        .status(201)
        .send(
          serializeBookDetail(created, { activeReservationCount: 0, activeLoanCount: 0 }),
        );
    },
  );

  app.patch(
    '/books/:id',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Books'],
        summary: 'Update book catalog metadata',
        params: IdParamSchema,
        body: UpdateBookRequestSchema,
        response: {
          200: BookDetailSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const updates = request.body;

      const updated = await app.prisma.$transaction(async (tx) => {
        const existing = await tx.book.findUnique({
          where: { id },
          select: { id: true, isbn: true },
        });
        if (!existing) {
          throw AppError.notFound('Book not found');
        }

        if (updates.categoryId) {
          const category = await tx.category.findUnique({
            where: { id: updates.categoryId },
            select: { id: true },
          });
          if (!category) {
            throw AppError.notFound('Category not found');
          }
        }

        if (updates.isbn && updates.isbn !== existing.isbn) {
          const dup = await tx.book.findUnique({
            where: { isbn: updates.isbn },
            select: { id: true },
          });
          if (dup) {
            throw AppError.conflict('ISBN_ALREADY_EXISTS', 'A book with this ISBN already exists');
          }
        }

        const book = await tx.book.update({
          where: { id },
          data: updates,
          include: BOOK_INCLUDE,
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'BOOK_UPDATED',
          targetType: 'Book',
          targetId: book.id,
          metadata: { updatedFields: Object.keys(updates) },
        });

        return book;
      });

      const countsMap = await loadBookAggregateCounts(app.prisma, [updated.id]);
      const counts = countsMap.get(updated.id) ?? {
        activeReservationCount: 0,
        activeLoanCount: 0,
      };

      return reply.status(200).send(serializeBookDetail(updated, counts));
    },
  );

  app.delete(
    '/books/:id',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Books'],
        summary: 'Delete a book with no active loans, holds, or historical loan records',
        params: IdParamSchema,
        response: {
          200: DeleteBookResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id } = request.params;

      await app.prisma.$transaction(async (tx) => {
        const book = await tx.book.findUnique({
          where: { id },
          include: { copies: { select: { id: true, status: true } } },
        });

        if (!book) {
          throw AppError.notFound('Book not found');
        }

        const hasActiveCopy = book.copies.some(
          (c) => c.status === 'CHECKED_OUT' || c.status === 'RESERVED_HOLD',
        );
        if (hasActiveCopy) {
          throw AppError.conflict(
            'BOOK_HAS_ACTIVE_LOANS',
            'Cannot delete book while copies are checked out or held for pickup',
          );
        }

        const historicalLoanCount = await tx.loan.count({
          where: { copy: { bookId: id } },
        });
        if (historicalLoanCount > 0) {
          throw AppError.conflict(
            'BOOK_HAS_LOAN_HISTORY',
            'Cannot delete book with historical loan records; retire its physical copies instead',
          );
        }

        await tx.book.delete({ where: { id } });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'BOOK_DELETED',
          targetType: 'Book',
          targetId: id,
          metadata: {
            isbn: book.isbn,
            title: book.title,
          },
        });
      });

      return reply.status(200).send({
        deleted: true,
        id,
      });
    },
  );
};
