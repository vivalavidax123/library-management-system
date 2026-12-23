import type { UserRole } from '@lms/shared';
import type { PrismaDbClient } from './prisma.js';

const CARD_PREFIX_BY_ROLE: Record<UserRole, string> = {
  MEMBER: 'MEM',
  LIBRARIAN: 'LIB',
  ADMIN: 'ADM',
};

const CARD_START_BY_ROLE: Record<UserRole, number> = {
  MEMBER: 1001,
  LIBRARIAN: 1,
  ADMIN: 1,
};

/**
 * Generates the next sequential unique card number for the given role
 * (e.g. MEM-1004, LIB-0002, ADM-0002).
 */
export async function generateCardNumber(
  client: PrismaDbClient,
  role: UserRole,
): Promise<string> {
  const prefix = CARD_PREFIX_BY_ROLE[role];
  const existing = await client.user.findMany({
    where: { cardNumber: { startsWith: `${prefix}-` } },
    select: { cardNumber: true },
  });

  let maxNum = CARD_START_BY_ROLE[role] - 1;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  for (const row of existing) {
    const match = pattern.exec(row.cardNumber);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  const nextNum = maxNum + 1;
  return `${prefix}-${String(nextNum).padStart(4, '0')}`;
}

/**
 * Generates `count` sequential unique copy barcodes (BC-0089, BC-0090, ...).
 */
export async function generateNextBarcodes(
  client: PrismaDbClient,
  count: number,
): Promise<string[]> {
  if (count <= 0) return [];
  const existing = await client.bookCopy.findMany({
    where: { barcode: { startsWith: 'BC-' } },
    select: { barcode: true },
  });

  let maxNum = 0;
  const pattern = /^BC-(\d+)$/;
  for (const row of existing) {
    const match = pattern.exec(row.barcode);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  const barcodes: string[] = [];
  for (let i = 1; i <= count; i += 1) {
    barcodes.push(`BC-${String(maxNum + i).padStart(4, '0')}`);
  }
  return barcodes;
}
