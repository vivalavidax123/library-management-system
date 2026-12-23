import {
  BookIdParamSchema,
  FavoriteListResponseSchema,
  FavoriteMutationResponseSchema,
} from '@lms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { serializeBookListItem } from '../../lib/serializers.js';
import { requireAuth } from '../../plugins/auth.js';
import { loadBookAggregateCounts } from '../books/book-aggregates.js';

export const favoritesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/favorites',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Favorites'],
        summary: 'List authenticated user bookmarked books with live availability',
        response: {
          200: FavoriteListResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const favorites = await app.prisma.favorite.findMany({
        where: { userId: request.user.id },
        orderBy: { createdAt: 'desc' },
        include: {
          book: {
            include: {
              category: { select: { id: true, name: true, code: true } },
              copies: true,
            },
          },
        },
      });

      const countsMap = await loadBookAggregateCounts(
        app.prisma,
        favorites.map((f) => f.bookId),
      );

      return reply.status(200).send({
        items: favorites.map((fav) => ({
          id: fav.id,
          userId: fav.userId,
          bookId: fav.bookId,
          createdAt: fav.createdAt.toISOString(),
          book: serializeBookListItem(
            fav.book,
            countsMap.get(fav.bookId) ?? { activeReservationCount: 0, activeLoanCount: 0 },
          ),
        })),
      });
    },
  );

  app.post(
    '/favorites/:bookId',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Favorites'],
        summary: 'Bookmark a book (idempotent)',
        params: BookIdParamSchema,
        response: {
          201: FavoriteMutationResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { bookId } = request.params;
      const book = await app.prisma.book.findUnique({
        where: { id: bookId },
        select: { id: true },
      });

      if (!book) {
        throw AppError.notFound('Book not found');
      }

      await app.prisma.favorite.upsert({
        where: {
          userId_bookId: {
            userId: request.user.id,
            bookId,
          },
        },
        update: {},
        create: {
          userId: request.user.id,
          bookId,
        },
      });

      return reply.status(201).send({
        bookId,
        isFavorited: true,
      });
    },
  );

  app.delete(
    '/favorites/:bookId',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Favorites'],
        summary: 'Remove a book bookmark (idempotent)',
        params: BookIdParamSchema,
        response: {
          200: FavoriteMutationResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { bookId } = request.params;

      await app.prisma.favorite.deleteMany({
        where: {
          userId: request.user.id,
          bookId,
        },
      });

      return reply.status(200).send({
        bookId,
        isFavorited: false,
      });
    },
  );
};
