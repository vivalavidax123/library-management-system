import { HealthResponseSchema } from '@lms/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      schema: {
        tags: ['Health'],
        summary: 'Service and database health check',
        response: {
          200: HealthResponseSchema,
          503: HealthResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const timestamp = new Date().toISOString();
      const uptimeSeconds = Math.floor(process.uptime());

      try {
        await app.prisma.$queryRawUnsafe('SELECT 1');
        return reply.status(200).send({
          status: 'ok',
          timestamp,
          database: 'up',
          uptimeSeconds,
        });
      } catch {
        return reply.status(503).send({
          status: 'degraded',
          timestamp,
          database: 'down',
          uptimeSeconds,
        });
      }
    },
  );
};
