import type { NotificationType } from '@lms/shared';
import type { PrismaDbClient } from '../lib/prisma.js';

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  content: string;
}

export async function createNotification(
  client: PrismaDbClient,
  input: CreateNotificationInput,
): Promise<void> {
  await client.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      content: input.content,
    },
  });
}
