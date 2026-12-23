import {
  CopyDetailSchema,
  CopyIdParamSchema,
  type CopyStatus,
  CreateCopiesRequestSchema,
  CreateCopiesResponseSchema,
  IdParamSchema,
  STAFF_MANUAL_COPY_TRANSITIONS,
  UpdateCopyRequestSchema,
} from '@lms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { generateNextBarcodes } from '../../lib/generators.js';
import { serializeCopyDetail, serializeCopySummary } from '../../lib/serializers.js';
import { requireRole } from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';
import { allocateHoldOrRelease } from '../../services/hold-allocator.service.js';
import { getPolicy } from '../../services/policy.service.js';

export const copiesRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post(
    '/books/:id/copies',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Copies'],
        summary: 'Add one or more physical copies to a book (auto-allocates queued holds)',
        params: IdParamSchema,
        body: CreateCopiesRequestSchema,
        response: {
          201: CreateCopiesResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { id: bookId } = request.params;
      const { barcode, count, condition } = request.body;

      const createdCopies = await app.prisma.$transaction(async (tx) => {
        const book = await tx.book.findUnique({
          where: { id: bookId },
          select: { id: true, title: true },
        });
        if (!book) {
          throw AppError.notFound('Book not found');
        }

        let barcodesToCreate: string[];
        if (barcode) {
          const dup = await tx.bookCopy.findUnique({
            where: { barcode },
            select: { id: true },
          });
          if (dup) {
            throw AppError.conflict(
              'BARCODE_ALREADY_EXISTS',
              `Copy with barcode "${barcode}" already exists`,
            );
          }
          barcodesToCreate = [barcode];
        } else {
          barcodesToCreate = await generateNextBarcodes(tx, count);
        }

        const policy = await getPolicy(tx);
        const results = [];

        for (const nextBarcode of barcodesToCreate) {
          const initialCopy = await tx.bookCopy.create({
            data: {
              bookId,
              barcode: nextBarcode,
              status: 'AVAILABLE',
              condition,
              version: 1,
            },
          });

          // Canonical hold allocator: if a waitlist exists, immediately allocate copy
          const allocation = await allocateHoldOrRelease(tx, initialCopy, bookId, policy, {
            skipNoopIfAlreadyAvailable: true,
          });
          results.push(allocation.copy);
        }

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'COPY_CREATED',
          targetType: 'Book',
          targetId: bookId,
          metadata: {
            count: results.length,
            barcodes: results.map((c) => c.barcode),
            statuses: results.map((c) => c.status),
          },
        });

        return results;
      });

      return reply.status(201).send({
        items: createdCopies.map(serializeCopySummary),
      });
    },
  );

  app.patch(
    '/copies/:copyId',
    {
      preHandler: [requireRole('LIBRARIAN', 'ADMIN')],
      schema: {
        tags: ['Copies'],
        summary: 'Update physical copy status or condition with OCC guard and hold allocation',
        params: CopyIdParamSchema,
        body: UpdateCopyRequestSchema,
        response: {
          200: CopyDetailSchema,
        },
      },
    },
    async (request, reply) => {
      const { copyId } = request.params;
      const { status: targetStatus, condition: targetCondition, notes } = request.body;

      const updatedCopy = await app.prisma.$transaction(async (tx) => {
        const existing = await tx.bookCopy.findUnique({
          where: { id: copyId },
          include: {
            book: { select: { id: true, title: true, isbn: true, author: true } },
          },
        });

        if (!existing) {
          throw AppError.notFound('Physical copy not found');
        }

        const currentStatus = existing.status as CopyStatus;

        // Copies in circulation/hold cannot be manually mutated via catalog endpoint (arch §3.1)
        if (currentStatus === 'CHECKED_OUT' || currentStatus === 'RESERVED_HOLD') {
          throw AppError.conflict(
            'INVALID_STATUS_TRANSITION',
            `Copies in ${currentStatus} status cannot be manually modified; use circulation or reservation endpoints`,
          );
        }

        if (targetStatus !== undefined && targetStatus !== currentStatus) {
          const allowed = STAFF_MANUAL_COPY_TRANSITIONS[currentStatus];
          if (!allowed.includes(targetStatus)) {
            throw AppError.conflict(
              'INVALID_STATUS_TRANSITION',
              `Cannot manually transition copy from ${currentStatus} to ${targetStatus}`,
            );
          }
        }

        let finalCopy;
        let assignedReservationId: string | null = null;

        // Restoring from MAINTENANCE or LOST -> AVAILABLE must run through allocateHoldOrRelease
        if (
          targetStatus === 'AVAILABLE' &&
          (currentStatus === 'MAINTENANCE' || currentStatus === 'LOST')
        ) {
          const policy = await getPolicy(tx);
          const allocation = await allocateHoldOrRelease(tx, existing, existing.bookId, policy, {
            nextCondition: targetCondition,
          });
          finalCopy = allocation.copy;
          assignedReservationId = allocation.assignedReservation?.id ?? null;
        } else {
          const updated = await tx.bookCopy.updateMany({
            where: {
              id: existing.id,
              status: existing.status,
              version: existing.version,
            },
            data: {
              ...(targetStatus !== undefined ? { status: targetStatus } : {}),
              ...(targetCondition !== undefined ? { condition: targetCondition } : {}),
              version: { increment: 1 },
            },
          });

          if (updated.count !== 1) {
            throw AppError.conflict(
              'CONCURRENCY_CONFLICT',
              'Physical copy was modified concurrently. Please retry.',
            );
          }

          finalCopy = await tx.bookCopy.findUniqueOrThrow({
            where: { id: existing.id },
          });
        }

        await recordAudit(tx, {
          actorId: request.user.id,
          action: 'COPY_UPDATED',
          targetType: 'BookCopy',
          targetId: existing.id,
          metadata: {
            barcode: existing.barcode,
            previousStatus: existing.status,
            newStatus: finalCopy.status,
            previousCondition: existing.condition,
            newCondition: finalCopy.condition,
            ...(assignedReservationId ? { assignedReservationId } : {}),
            ...(notes ? { notes } : {}),
          },
        });

        return {
          ...finalCopy,
          book: existing.book,
        };
      });

      return reply.status(200).send(serializeCopyDetail(updatedCopy));
    },
  );
};
