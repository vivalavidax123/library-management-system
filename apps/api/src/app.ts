import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import type { PrismaClient } from '@prisma/client';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { type Env, loadEnv } from './config/env.js';
import { createPrismaClient, initSqlitePragmas } from './lib/prisma.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { booksRoutes } from './modules/books/books.routes.js';
import { categoriesRoutes } from './modules/categories/categories.routes.js';
import { circulationRoutes } from './modules/circulation/circulation.routes.js';
import { copiesRoutes } from './modules/copies/copies.routes.js';
import { favoritesRoutes } from './modules/favorites/favorites.routes.js';
import { finesRoutes } from './modules/fines/fines.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { membersRoutes } from './modules/members/members.routes.js';
import { notificationsRoutes } from './modules/notifications/notifications.routes.js';
import { reservationsRoutes } from './modules/reservations/reservations.routes.js';
import { registerAuthPlugin } from './plugins/auth.js';
import { registerErrorHandlers } from './plugins/error-handler.js';

export interface BuildAppOptions {
  env?: Partial<Env>;
  prisma?: PrismaClient;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = loadEnv(options.env);
  const ownsPrisma = !options.prisma;
  const prisma = options.prisma ?? createPrismaClient(config.DATABASE_URL);

  await initSqlitePragmas(prisma, config.DATABASE_URL);

  const app = Fastify({
    logger:
      options.logger ??
      (config.NODE_ENV === 'test'
        ? false
        : {
            level: config.NODE_ENV === 'production' ? 'info' : 'debug',
          }),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('prisma', prisma);
  app.decorate('env', config);

  await app.register(fastifyHelmet, {
    contentSecurityPolicy: false,
  });

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  await app.register(fastifyCors, {
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  await app.register(fastifyCookie);

  await app.register(fastifyRateLimit, {
    max: config.NODE_ENV === 'test' ? 10000 : 300,
    timeWindow: '1 minute',
  });

  await registerAuthPlugin(app, config);

  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Athenaeum Library Management System API',
        description:
          'Production-grade RESTful API v1 for catalog, circulation, waitlist holds, fines, notifications, and analytics.',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(fastifySwaggerUi, {
    routePrefix: '/docs',
  });

  registerErrorHandlers(app);

  // Register all v1 API routes
  await app.register(
    async (v1) => {
      await v1.register(healthRoutes);
      await v1.register(authRoutes);
      await v1.register(categoriesRoutes);
      await v1.register(booksRoutes);
      await v1.register(copiesRoutes);
      await v1.register(circulationRoutes);
      await v1.register(reservationsRoutes);
      await v1.register(finesRoutes);
      await v1.register(notificationsRoutes);
      await v1.register(favoritesRoutes);
      await v1.register(membersRoutes);
      await v1.register(adminRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    if (ownsPrisma) {
      await prisma.$disconnect();
    }
  });

  return app;
}
