import type {
  FulfillReservationResponse,
  ReservationMutationResponse,
} from '@lms/shared';
import type { PrismaClient } from '@prisma/client';
import { addDays } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import type { PrismaDbClient } from '../lib/prisma.js';
import {
  serializeLoanDetail,
  serializeReservationDetail,
} from '../lib/serializers.js';
import type { AuthenticatedUser } from '../plugins/auth.js';
import { recordAudit } from './audit.service.js';
import { assertBorrowerEligible } from './eligibility.service.js';
import { allocateHoldOrRelease } from './hold-allocator.service.js';
import { createNotification } from './notification.service.js';
import { getPolicy } from './policy.service.js';
import { sweepExpiredAndOverdue } from './sweep.service.js';

export const RESERVATION_INCLUDE = {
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
  user: {
    select: {
      id: true,
      fullName: true,
      email: true,
      cardNumber: true,
    },
  },
  assignedCopy: {
    select: {
      id: true,
      barcode: true,
    },
  },
} as const;

const LOAN_INCLUDE = {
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
} as const;

/**
 * Computes live 1-based queue rank for a QUEUED reservation:
 * 1 + count of QUEUED reservations for the same book strictly ahead of it.
 */
export async function computeLiveQueuePosition(
  client: PrismaDbClient,
  reservation: { id: string; bookId: string; status: string; queuePosition: number; createdAt: Date },
): Promise<number> {
  if (reservation.status !== 'QUEUED') {
    return Math.max(1, reservation.queuePosition);
  }

  const aheadCount = await client.reservation.count({
    where: {
      bookId: reservation.bookId,
      status: 'QUEUED',
      OR: [
        { queuePosition: { lt: reservation.queuePosition } },
        {
          queuePosition: reservation.queuePosition,
          createdAt: { lt: reservation.createdAt },
        },
        {
          queuePosition: reservation.queuePosition,
          createdAt: reservation.createdAt,
          id: { lt: reservation.id },
        },
      ],
    },
  });

  return aheadCount + 1;
}

/**
 * Batch-computes live 1-based queue ranks for a list of reservations in a single query.
 */
export async function computeLiveQueuePositionMap(
  client: PrismaDbClient,
  reservations: Array<{ id: string; bookId: string; status: string; queuePosition: number }>,
): Promise<Map<string, number>> {
  const queuedBookIds = Array.from(
    new Set(reservations.filter((r) => r.status === 'QUEUED').map((r) => r.bookId)),
  );
  const rankMap = new Map<string, number>();

  if (queuedBookIds.length === 0) {
    return rankMap;
  }

  const allQueued = await client.reservation.findMany({
    where: {
      bookId: { in: queuedBookIds },
      status: 'QUEUED',
    },
    select: {
      id: true,
      bookId: true,
      queuePosition: true,
      createdAt: true,
    },
    orderBy: [{ queuePosition: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  });

  const counterByBook = new Map<string, number>();
  for (const row of allQueued) {
    const nextRank = (counterByBook.get(row.bookId) ?? 0) + 1;
    counterByBook.set(row.bookId, nextRank);
    rankMap.set(row.id, nextRank);
  }

  return rankMap;
}

export async function createReservation(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  bookId: string,
): Promise<ReservationMutationResponse> {
  await sweepExpiredAndOverdue(prisma);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: actor.id } });
    if (!user) {
      throw AppError.unauthorized('TOKEN_INVALID', 'Authenticated user not found');
    }
    if (user.status === 'SUSPENDED') {
      throw AppError.forbidden('ACCOUNT_SUSPENDED', 'Account is suspended');
    }
    if (user.status === 'FROZEN') {
      throw AppError.forbidden(
        'ACCOUNT_FROZEN',
        'Frozen accounts cannot place new reservations',
      );
    }

    const book = await tx.book.findUnique({
      where: { id: bookId },
      include: { copies: true },
    });

    if (!book) {
      throw AppError.notFound('Book not found');
    }

    const availableCopies = book.copies.filter((c) => c.status === 'AVAILABLE').length;
    if (availableCopies > 0) {
      throw AppError.conflict(
        'COPIES_AVAILABLE_NO_RESERVATION_NEEDED',
        'This book currently has available copies on the shelf and can be checked out directly',
      );
    }

    const circulatingCopies = book.copies.filter(
      (c) => c.status === 'CHECKED_OUT' || c.status === 'RESERVED_HOLD',
    ).length;
    if (circulatingCopies === 0) {
      throw AppError.conflict(
        'COPY_NOT_AVAILABLE',
        'This book has no circulating copies available to join a reservation waitlist',
      );
    }

    const existingLoan = await tx.loan.findFirst({
      where: {
        userId: actor.id,
        status: { in: ['ACTIVE', 'OVERDUE'] },
        copy: { bookId },
      },
      select: { id: true },
    });

    if (existingLoan) {
      throw AppError.conflict(
        'BOOK_ALREADY_BORROWED',
        'You already have an active loan for this book',
      );
    }

    const existingReservation = await tx.reservation.findFirst({
      where: {
        userId: actor.id,
        bookId,
        status: { in: ['QUEUED', 'READY_FOR_PICKUP'] },
      },
      select: { id: true },
    });

    if (existingReservation) {
      throw AppError.conflict(
        'RESERVATION_ALREADY_EXISTS',
        'You already have an active reservation for this book',
      );
    }

    const maxQueueAgg = await tx.reservation.aggregate({
      where: { bookId, status: 'QUEUED' },
      _max: { queuePosition: true },
    });
    const nextQueuePosition = (maxQueueAgg._max.queuePosition ?? 0) + 1;

    const created = await tx.reservation.create({
      data: {
        userId: actor.id,
        bookId,
        status: 'QUEUED',
        queuePosition: nextQueuePosition,
      },
      include: RESERVATION_INCLUDE,
    });

    const liveRank = await computeLiveQueuePosition(tx, created);

    await createNotification(tx, {
      userId: actor.id,
      type: 'SYSTEM',
      title: `Reservation Confirmed (#${liveRank} in Queue)`,
      content: `You are #${liveRank} in the waitlist for "${book.title}". We will notify you as soon as a copy is held for pickup.`,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'RESERVATION_CREATED',
      targetType: 'Reservation',
      targetId: created.id,
      metadata: {
        bookId,
        queuePosition: liveRank,
      },
    });

    return {
      reservation: serializeReservationDetail(created, liveRank),
    };
  });
}

export async function cancelReservation(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  reservationId: string,
): Promise<ReservationMutationResponse> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.reservation.findUnique({
      where: { id: reservationId },
      include: {
        ...RESERVATION_INCLUDE,
        assignedCopy: true,
      },
    });

    if (!existing) {
      throw AppError.notFound('Reservation not found');
    }

    if (actor.role === 'MEMBER' && existing.userId !== actor.id) {
      throw AppError.forbidden('FORBIDDEN', 'You may only cancel your own reservations');
    }

    if (existing.status !== 'QUEUED' && existing.status !== 'READY_FOR_PICKUP') {
      throw AppError.conflict(
        'RESERVATION_NOT_CANCELLABLE',
        `Reservation in status ${existing.status} cannot be cancelled`,
      );
    }

    const updated = await tx.reservation.updateMany({
      where: {
        id: existing.id,
        status: { in: ['QUEUED', 'READY_FOR_PICKUP'] },
      },
      data: {
        status: 'CANCELLED',
      },
    });

    if (updated.count !== 1) {
      throw AppError.conflict(
        'RESERVATION_NOT_CANCELLABLE',
        'Reservation was modified concurrently and cannot be cancelled',
      );
    }

    let reassignedToReservationId: string | null = null;

    if (existing.status === 'READY_FOR_PICKUP' && existing.assignedCopy) {
      const policy = await getPolicy(tx);
      if (existing.assignedCopy.status === 'RESERVED_HOLD') {
        const allocation = await allocateHoldOrRelease(
          tx,
          existing.assignedCopy,
          existing.bookId,
          policy,
          { now },
        );
        reassignedToReservationId = allocation.assignedReservation?.id ?? null;
      }
    }

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'RESERVATION_CANCELLED',
      targetType: 'Reservation',
      targetId: existing.id,
      metadata: {
        bookId: existing.bookId,
        previousStatus: existing.status,
        reassignedToReservationId,
      },
    });

    const refreshed = await tx.reservation.findUniqueOrThrow({
      where: { id: existing.id },
      include: RESERVATION_INCLUDE,
    });

    return {
      reservation: serializeReservationDetail(refreshed),
    };
  });
}

export async function fulfillReservation(
  prisma: PrismaClient,
  actor: AuthenticatedUser,
  reservationId: string,
): Promise<FulfillReservationResponse> {
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.reservation.findUnique({
      where: { id: reservationId },
      include: {
        ...RESERVATION_INCLUDE,
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            cardNumber: true,
            status: true,
          },
        },
        assignedCopy: true,
      },
    });

    if (!existing) {
      throw AppError.notFound('Reservation not found');
    }

    if (existing.status === 'EXPIRED') {
      throw AppError.conflict('RESERVATION_EXPIRED', 'This reservation hold has expired');
    }

    if (existing.status !== 'READY_FOR_PICKUP') {
      throw AppError.conflict(
        'RESERVATION_NOT_READY',
        `Reservation is in status ${existing.status} and is not ready for pickup`,
      );
    }

    if (existing.holdExpiresAt && existing.holdExpiresAt.getTime() < now.getTime()) {
      throw AppError.conflict(
        'RESERVATION_EXPIRED',
        'Hold pickup window has expired. Run expired-hold sweep to release the copy.',
      );
    }

    if (!existing.assignedCopy || existing.assignedCopy.status !== 'RESERVED_HOLD') {
      throw AppError.conflict(
        'CONCURRENCY_CONFLICT',
        'Assigned physical copy is no longer in RESERVED_HOLD status',
      );
    }

    const policy = await getPolicy(tx);
    await assertBorrowerEligible(tx, existing.user, policy, existing.bookId, now);

    // Guarded Reservation update: READY_FOR_PICKUP -> FULFILLED
    const resUpdate = await tx.reservation.updateMany({
      where: {
        id: existing.id,
        status: 'READY_FOR_PICKUP',
      },
      data: {
        status: 'FULFILLED',
      },
    });

    if (resUpdate.count !== 1) {
      throw AppError.conflict(
        'RESERVATION_NOT_READY',
        'Reservation was modified concurrently and cannot be fulfilled',
      );
    }

    // Guarded BookCopy update: RESERVED_HOLD -> CHECKED_OUT with OCC version increment
    const copyUpdate = await tx.bookCopy.updateMany({
      where: {
        id: existing.assignedCopy.id,
        status: 'RESERVED_HOLD',
        version: existing.assignedCopy.version,
      },
      data: {
        status: 'CHECKED_OUT',
        version: { increment: 1 },
      },
    });

    if (copyUpdate.count !== 1) {
      throw AppError.conflict(
        'CONCURRENCY_CONFLICT',
        'Held copy was modified concurrently',
      );
    }

    const dueAt = addDays(now, policy.loanPeriodDays);
    const createdLoan = await tx.loan.create({
      data: {
        userId: existing.userId,
        copyId: existing.assignedCopy.id,
        status: 'ACTIVE',
        borrowedAt: now,
        dueAt,
        renewalCount: 0,
        processedById: actor.id,
      },
      include: LOAN_INCLUDE,
    });

    await createNotification(tx, {
      userId: existing.userId,
      type: 'LOAN_CREATED',
      title: `Hold Picked Up: ${existing.book.title}`,
      content: `Your reserved copy (${existing.assignedCopy.barcode}) of "${existing.book.title}" has been checked out. Due date: ${dueAt.toISOString().slice(0, 10)}.`,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      action: 'RESERVATION_FULFILLED',
      targetType: 'Reservation',
      targetId: existing.id,
      metadata: {
        loanId: createdLoan.id,
        copyId: existing.assignedCopy.id,
        barcode: existing.assignedCopy.barcode,
        bookId: existing.bookId,
      },
    });

    const refreshedReservation = await tx.reservation.findUniqueOrThrow({
      where: { id: existing.id },
      include: RESERVATION_INCLUDE,
    });

    const queuedCount = await tx.reservation.count({
      where: { bookId: existing.bookId, status: 'QUEUED' },
    });
    const queuedSet = queuedCount > 0 ? new Set([existing.bookId]) : new Set<string>();

    return {
      reservation: serializeReservationDetail(refreshedReservation),
      loan: serializeLoanDetail(createdLoan, policy.maxRenewals, queuedSet, now),
    };
  });
}
