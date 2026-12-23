import { PrismaClient, type Prisma } from '@prisma/client';
import { env } from '../config/env.js';

export type PrismaTx = Prisma.TransactionClient;
export type PrismaDbClient = PrismaClient | PrismaTx;

let singletonPrisma: PrismaClient | null = null;

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  const url = databaseUrl ?? env.DATABASE_URL;
  return new PrismaClient({
    datasources: {
      db: { url },
    },
  });
}

export function getPrisma(): PrismaClient {
  if (!singletonPrisma) {
    singletonPrisma = createPrismaClient();
  }
  return singletonPrisma;
}

/**
 * Configures SQLite PRAGMAs on the connection via $queryRawUnsafe
 * (SQLite PRAGMA statements return rows, so $executeRawUnsafe would fail).
 * Safe no-op when DATABASE_URL targets PostgreSQL.
 */
export async function initSqlitePragmas(
  prisma: PrismaClient,
  databaseUrl: string = env.DATABASE_URL,
): Promise<void> {
  if (!databaseUrl.startsWith('file:')) {
    return;
  }
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
}
