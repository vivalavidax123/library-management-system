import {
  CategoryListResponseSchema,
  CategorySchema,
  CreateCategoryRequestSchema,
} from '@lms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';

export const categoriesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/categories',
    {
      schema: {
        tags: ['Categories'],
        summary: 'List all library categories with book counts',
        response: {
          200: CategoryListResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const categories = await app.prisma.category.findMany({
        orderBy: { name: 'asc' },
        include: {
          _count: {
            select: { books: true },
          },
        },
      });

      return reply.status(200).send({
        items: categories.map((cat) => ({
          id: cat.id,
          name: cat.name,
          code: cat.code,
          description: cat.description,
          bookCount: cat._count.books,
          createdAt: cat.createdAt.toISOString(),
        })),
      });
    },
  );

  app.post(
    '/categories',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Categories'],
        summary: 'Create a new book category',
        body: CreateCategoryRequestSchema,
        response: {
          201: CategorySchema,
        },
      },
    },
    async (request, reply) => {
      const { name, code, description } = request.body;

      const existing = await app.prisma.category.findFirst({
        where: {
          OR: [{ name }, { code }],
        },
        select: { id: true },
      });

      if (existing) {
        throw AppError.conflict(
          'CATEGORY_ALREADY_EXISTS',
          'A category with this name or code already exists',
        );
      }

      const created = await app.prisma.$transaction(async (tx) => {
        const category = await tx.category.create({
          data: {
            name,
            code,
            description,
          },
        });

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'CATEGORY_CREATED',
          targetType: 'Category',
          targetId: category.id,
          metadata: { name: category.name, code: category.code },
        });

        return category;
      });

      return reply.status(201).send({
        id: created.id,
        name: created.name,
        code: created.code,
        description: created.description,
        bookCount: 0,
        createdAt: created.createdAt.toISOString(),
      });
    },
  );
};
