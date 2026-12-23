import type { SweepExpiredResponse } from '@lms/shared';
import type { PrismaClient } from '@prisma/client';
import { recordAudit } from './audit.service.js';
import { allocateHoldOrRelease } from './hold-allocator.service.js';
import { createNotification } from './notification.service.js';
import { getPolicy } from './policy.service.js';

export interface SweepOptions {
  actorId?: string | null;
  recordSweepAudit?: boolean;
  now?: Date;
}

/**
 * Marks past-due ACTIVE loans as OVERDUE and expires past-deadline READY_FOR_PICKUP
 * reservations, rolling their held copies through allocateHoldOrRelease.
 *
 * Uses a fast read-only pre-check so lazy sweeps during normal operations incur
 * zero write transactions when nothing is past due.
 */
export async function sweepExpiredAndOverdue(
  prisma: PrismaClient,
  options: SweepOptions = {},
): Promise<SweepExpiredResponse> {
  const now = options.now ?? new Date();
  const actorId = options.actorId ?? null;

  const [pastDueLoans, expiredHolds] = await Promise.all([
    prisma.loan.findMany({
      where: {
        status: 'ACTIVE',
        dueAt: { lt: now },
      },
      include: {
        copy: {
          include: {
            book: { select: { title: true } },
          },
        },
      },
    }),
    prisma.reservation.findMany({
      where: {
        status: 'READY_FOR_PICKUP',
        holdExpiresAt: { lt: now },
      },
      include: {
        book: { select: { title: true } },
      },
    }),
  ]);

  let markedOverdueLoansCount = 0;
  let expiredReservationsCount = 0;
  let reassignedReservationsCount = 0;
  let releasedCopiesCount = 0;

  // 1. Transition past-due ACTIVE loans -> OVERDUE with guarded updateMany
  for (const loan of pastDueLoans) {
    const transitioned = await prisma.$transaction(async (tx) => {
      const updated = await tx.loan.updateMany({
        where: {
          id: loan.id,
          status: 'ACTIVE',
          dueAt: { lt: now },
        },
        data: {
          status: 'OVERDUE',
        },
      });
      if (updated.count !== 1) {
        return false;
      }

      await createNotification(tx, {
        userId: loan.userId,
        type: 'OVERDUE_ALERT',
        title: `Overdue Notice: ${loan.copy.book.title}`,
        content: `Your loan for "${loan.copy.book.title}" (${loan.copy.barcode}) is now overdue. Please return it promptly to minimize overdue fines.`,
      });
      return true;
    });

    if (transitioned) {
      markedOverdueLoansCount += 1;
    }
  }

  // 2. Expire past-deadline READY_FOR_PICKUP holds & roll copies via allocateHoldOrRelease
  if (expiredHolds.length > 0) {
    const policy = await getPolicy(prisma);

    for (const hold of expiredHolds) {
      const outcome = await prisma.$transaction(async (tx) => {
        const updated = await tx.reservation.updateMany({
          where: {
            id: hold.id,
            status: 'READY_FOR_PICKUP',
            holdExpiresAt: { lt: now },
          },
          data: {
            status: 'EXPIRED',
          },
        });

        if (updated.count !== 1) {
          return { expired: false, reassigned: false, released: false };
        }

        await createNotification(tx, {
          userId: hold.userId,
          type: 'RESERVATION_EXPIRED',
          title: `Hold Expired: ${hold.book.title}`,
          content: `Your pickup window for "${hold.book.title}" has expired and the copy has been returned to the queue.`,
        });

        await recordAudit(tx, {
          actorId,
          action: 'RESERVATION_EXPIRED',
          targetType: 'Reservation',
          targetId: hold.id,
          metadata: {
            bookId: hold.bookId,
            assignedCopyId: hold.assignedCopyId,
          },
        });

        let reassigned = false;
        let released = false;

        if (hold.assignedCopyId) {
          const heldCopy = await tx.bookCopy.findUnique({
            where: { id: hold.assignedCopyId },
          });

          if (heldCopy && heldCopy.status === 'RESERVED_HOLD') {
            const allocation = await allocateHoldOrRelease(tx, heldCopy, hold.bookId, policy, {
              now,
            });
            if (allocation.assignedReservation) {
              reassigned = true;
            } else {
              released = true;
            }
          }
        }

        return { expired: true, reassigned, released };
      });

      if (outcome.expired) {
        expiredReservationsCount += 1;
        if (outcome.reassigned) reassignedReservationsCount += 1;
        if (outcome.released) releasedCopiesCount += 1;
      }
    }
  }

  const summary: SweepExpiredResponse = {
    expiredReservationsCount,
    reassignedReservationsCount,
    releasedCopiesCount,
    markedOverdueLoansCount,
  };

  if (options.recordSweepAudit) {
    await recordAudit(prisma, {
      actorId,
      action: 'RESERVATION_SWEEP',
      targetType: 'System',
      targetId: 'sweep-expired',
      metadata: { ...summary },
    });
  }

  return summary;
}
