import type { PrismaDbClient } from '../../lib/prisma.js';

export interface BookAggregateCount {
  activeReservationCount: number;
  activeLoanCount: number;
}

/**
 * Loads active reservation counts (QUEUED / READY_FOR_PICKUP) and active loan counts
 * (ACTIVE / OVERDUE) for a batch of bookIds in two indexed queries.
 */
export async function loadBookAggregateCounts(
  client: PrismaDbClient,
  bookIds: string[],
): Promise<Map<string, BookAggregateCount>> {
  const map = new Map<string, BookAggregateCount>();
  if (bookIds.length === 0) {
    return map;
  }

  for (const id of bookIds) {
    map.set(id, { activeReservationCount: 0, activeLoanCount: 0 });
  }

  const [reservationGroups, activeLoans] = await Promise.all([
    client.reservation.groupBy({
      by: ['bookId'],
      where: {
        bookId: { in: bookIds },
        status: { in: ['QUEUED', 'READY_FOR_PICKUP'] },
      },
      _count: { _all: true },
    }),
    client.loan.findMany({
      where: {
        status: { in: ['ACTIVE', 'OVERDUE'] },
        copy: {
          bookId: { in: bookIds },
        },
      },
      select: {
        copy: {
          select: { bookId: true },
        },
      },
    }),
  ]);

  for (const group of reservationGroups) {
    const entry = map.get(group.bookId);
    if (entry) {
      entry.activeReservationCount = group._count._all;
    }
  }

  for (const loan of activeLoans) {
    const entry = map.get(loan.copy.bookId);
    if (entry) {
      entry.activeLoanCount += 1;
    }
  }

  return map;
}
