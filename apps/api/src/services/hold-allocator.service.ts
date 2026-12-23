import type { AssignedReservationInfo, CopyCondition } from '@lms/shared';
import type { BookCopy, LibraryPolicy as PrismaLibraryPolicy } from '@prisma/client';
import { addDays } from '../lib/dates.js';
import { AppError } from '../lib/errors.js';
import type { PrismaTx } from '../lib/prisma.js';
import { createNotification } from './notification.service.js';

export interface HoldAllocationOptions {
  nextCondition?: CopyCondition;
  now?: Date;
  /**
   * For newly created AVAILABLE copies: if no QUEUED reservation exists,
   * leave version at 1 without a redundant update.
   */
  skipNoopIfAlreadyAvailable?: boolean;
}

export interface HoldAllocationResult {
  copy: BookCopy;
  assignedReservation: AssignedReservationInfo | null;
}

/**
 * Canonical Hold Allocator (Architecture §3.1 & §5.3).
 *
 * MUST be invoked inside a Prisma $transaction on EVERY code path where a physical
 * copy enters the available pool:
 * - Loan return (POST /api/v1/circulation/return)
 * - Hold cancellation (POST /api/v1/reservations/:id/cancel from READY_FOR_PICKUP)
 * - Hold expiration sweep (POST /api/v1/reservations/sweep-expired & lazy sweep)
 * - New copy cataloging (POST /api/v1/books/:id/copies)
 * - Staff copy restore (PATCH /api/v1/copies/:copyId from MAINTENANCE/LOST -> AVAILABLE)
 *
 * Intentionally does NOT validate against COPY_STATUS_TRANSITIONS because restoring
 * from MAINTENANCE/LOST directly to RESERVED_HOLD is a canonical allocator path.
 */
export async function allocateHoldOrRelease(
  tx: PrismaTx,
  copy: BookCopy,
  bookId: string,
  policy: PrismaLibraryPolicy,
  options: HoldAllocationOptions = {},
): Promise<HoldAllocationResult> {
  const now = options.now ?? new Date();
  const nextCondition = options.nextCondition ?? (copy.condition as CopyCondition);
  const attemptedIds: string[] = [];

  while (true) {
    const candidate = await tx.reservation.findFirst({
      where: {
        bookId,
        status: 'QUEUED',
        ...(attemptedIds.length > 0 ? { id: { notIn: attemptedIds } } : {}),
      },
      orderBy: [{ queuePosition: 'asc' }, { createdAt: 'asc' }],
      include: {
        user: {
          select: { id: true, fullName: true, cardNumber: true },
        },
        book: {
          select: { title: true },
        },
      },
    });

    if (!candidate) {
      break;
    }

    const holdExpiresAt = addDays(now, policy.reservationHoldDays);
    const promoted = await tx.reservation.updateMany({
      where: {
        id: candidate.id,
        status: 'QUEUED',
      },
      data: {
        status: 'READY_FOR_PICKUP',
        assignedCopyId: copy.id,
        holdExpiresAt,
      },
    });

    if (promoted.count === 0) {
      attemptedIds.push(candidate.id);
      continue;
    }

    const copyUpdate = await tx.bookCopy.updateMany({
      where: {
        id: copy.id,
        status: copy.status,
        version: copy.version,
      },
      data: {
        status: 'RESERVED_HOLD',
        condition: nextCondition,
        version: { increment: 1 },
      },
    });

    if (copyUpdate.count !== 1) {
      throw AppError.conflict(
        'CONCURRENCY_CONFLICT',
        'Physical copy state changed concurrently during hold allocation',
      );
    }

    const updatedCopy = await tx.bookCopy.findUniqueOrThrow({
      where: { id: copy.id },
    });

    await createNotification(tx, {
      userId: candidate.userId,
      type: 'RESERVATION_READY',
      title: `Hold Ready for Pickup: ${candidate.book.title}`,
      content: `Copy ${updatedCopy.barcode} of "${candidate.book.title}" is now on the hold shelf for you. Please pick it up before ${holdExpiresAt.toISOString().slice(0, 10)}.`,
    });

    return {
      copy: updatedCopy,
      assignedReservation: {
        id: candidate.id,
        userId: candidate.user.id,
        userFullName: candidate.user.fullName,
        userCardNumber: candidate.user.cardNumber,
        holdExpiresAt: holdExpiresAt.toISOString(),
      },
    };
  }

  // No queued reservation exists -> release copy to AVAILABLE
  if (
    options.skipNoopIfAlreadyAvailable &&
    copy.status === 'AVAILABLE' &&
    nextCondition === copy.condition
  ) {
    return {
      copy,
      assignedReservation: null,
    };
  }

  const copyUpdate = await tx.bookCopy.updateMany({
    where: {
      id: copy.id,
      status: copy.status,
      version: copy.version,
    },
    data: {
      status: 'AVAILABLE',
      condition: nextCondition,
      version: { increment: 1 },
    },
  });

  if (copyUpdate.count !== 1) {
    throw AppError.conflict(
      'CONCURRENCY_CONFLICT',
      'Physical copy state changed concurrently during copy release',
    );
  }

  const updatedCopy = await tx.bookCopy.findUniqueOrThrow({
    where: { id: copy.id },
  });

  return {
    copy: updatedCopy,
    assignedReservation: null,
  };
}
