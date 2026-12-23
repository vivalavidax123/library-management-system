import type { AuditAction } from '@lms/shared';
import type { PrismaDbClient } from '../lib/prisma.js';

export interface RecordAuditInput {
  actorId: string | null;
  action: AuditAction;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
}

/**
 * Records a structured audit log entry inside or outside a Prisma transaction.
 * Any contextual notes (e.g. copy update notes, report-lost notes, status reasons)
 * are preserved in metadataJson.
 */
export async function recordAudit(
  client: PrismaDbClient,
  input: RecordAuditInput,
): Promise<void> {
  await client.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      metadataJson: JSON.stringify(input.metadata ?? {}),
    },
  });
}
