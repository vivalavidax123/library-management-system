import type { UpdateLibraryPolicyRequest } from '@lms/shared';
import type { LibraryPolicy as PrismaLibraryPolicy, PrismaClient } from '@prisma/client';
import type { PrismaDbClient } from '../lib/prisma.js';
import { recordAudit } from './audit.service.js';

const DEFAULT_POLICY_ID = 'default';

const DEFAULT_POLICY_VALUES = {
  maxConcurrentLoans: 5,
  loanPeriodDays: 14,
  maxRenewals: 2,
  renewalPeriodDays: 7,
  dailyOverdueFineCents: 50,
  maxUnpaidFineCents: 2000,
  reservationHoldDays: 3,
  blockLoanOnOverdue: true,
};

export async function getPolicy(client: PrismaDbClient): Promise<PrismaLibraryPolicy> {
  const existing = await client.libraryPolicy.findUnique({
    where: { id: DEFAULT_POLICY_ID },
  });
  if (existing) {
    return existing;
  }
  return client.libraryPolicy.upsert({
    where: { id: DEFAULT_POLICY_ID },
    update: {},
    create: {
      id: DEFAULT_POLICY_ID,
      ...DEFAULT_POLICY_VALUES,
    },
  });
}

export async function updatePolicy(
  prisma: PrismaClient,
  actorId: string,
  updates: UpdateLibraryPolicyRequest,
): Promise<PrismaLibraryPolicy> {
  return prisma.$transaction(async (tx) => {
    const before = await getPolicy(tx);

    const updated = await tx.libraryPolicy.update({
      where: { id: DEFAULT_POLICY_ID },
      data: updates,
    });

    const diff: Record<string, { before: unknown; after: unknown }> = {};
    for (const [key, nextVal] of Object.entries(updates)) {
      if (nextVal !== undefined) {
        const prevVal = before[key as keyof PrismaLibraryPolicy];
        if (prevVal !== nextVal) {
          diff[key] = { before: prevVal, after: nextVal };
        }
      }
    }

    await recordAudit(tx, {
      actorId,
      action: 'POLICY_UPDATED',
      targetType: 'LibraryPolicy',
      targetId: DEFAULT_POLICY_ID,
      metadata: { diff },
    });

    return updated;
  });
}
