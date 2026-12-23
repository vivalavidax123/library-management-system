import {
  AuthResponseSchema,
  LoginRequestSchema,
  LogoutResponseSchema,
  MeResponseSchema,
  RefreshResponseSchema,
  RegisterRequestSchema,
  type UserRole,
  type UserStatus,
} from '@lms/shared';
import bcrypt from 'bcryptjs';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { AppError } from '../../lib/errors.js';
import { generateCardNumber } from '../../lib/generators.js';
import { serializeUserSummary } from '../../lib/serializers.js';
import {
  clearRefreshCookie,
  extractBearerToken,
  loadFreshAuthenticatedUser,
  REFRESH_COOKIE_NAME,
  requireAuth,
  setRefreshCookie,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from '../../plugins/auth.js';
import { recordAudit } from '../../services/audit.service.js';

const BCRYPT_ROUNDS = 10;

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const authRateLimit =
    app.env.NODE_ENV === 'test'
      ? { max: 1000, timeWindow: '1 minute' }
      : { max: 20, timeWindow: '1 minute' };

  app.post(
    '/auth/register',
    {
      config: {
        rateLimit: authRateLimit,
      },
      schema: {
        tags: ['Auth'],
        summary: 'Register a new library member account',
        body: RegisterRequestSchema,
        response: {
          201: AuthResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { email, password, fullName } = request.body;

      const existing = await app.prisma.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing) {
        throw AppError.conflict('EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

      const user = await app.prisma.$transaction(async (tx) => {
        const cardNumber = await generateCardNumber(tx, 'MEMBER');
        const created = await tx.user.create({
          data: {
            email,
            passwordHash,
            fullName,
            cardNumber,
            role: 'MEMBER',
            status: 'ACTIVE',
            tokenVersion: 0,
          },
        });

        await recordAudit(tx, {
          actorId: created.id,
          action: 'USER_REGISTERED',
          targetType: 'User',
          targetId: created.id,
          metadata: {
            cardNumber: created.cardNumber,
            role: created.role,
          },
        });

        return created;
      });

      const accessToken = signAccessToken(app, {
        id: user.id,
        role: user.role as UserRole,
        tokenVersion: user.tokenVersion,
      });
      const refreshToken = signRefreshToken(app, {
        id: user.id,
        tokenVersion: user.tokenVersion,
      });

      setRefreshCookie(reply, refreshToken, app.env);

      return reply.status(201).send({
        accessToken,
        user: serializeUserSummary(user),
      });
    },
  );

  app.post(
    '/auth/login',
    {
      config: {
        rateLimit: authRateLimit,
      },
      schema: {
        tags: ['Auth'],
        summary: 'Authenticate with email and password',
        body: LoginRequestSchema,
        response: {
          200: AuthResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;

      const user = await app.prisma.user.findUnique({
        where: { email },
      });

      if (!user) {
        throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      const passwordMatches = await bcrypt.compare(password, user.passwordHash);
      if (!passwordMatches) {
        throw AppError.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
      }

      if (user.status === 'SUSPENDED') {
        throw AppError.forbidden(
          'ACCOUNT_SUSPENDED',
          'Your account has been suspended. Please contact library administration.',
        );
      }

      const accessToken = signAccessToken(app, {
        id: user.id,
        role: user.role as UserRole,
        tokenVersion: user.tokenVersion,
      });
      const refreshToken = signRefreshToken(app, {
        id: user.id,
        tokenVersion: user.tokenVersion,
      });

      setRefreshCookie(reply, refreshToken, app.env);

      return reply.status(200).send({
        accessToken,
        user: serializeUserSummary(user),
      });
    },
  );

  app.post(
    '/auth/refresh',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Refresh access token using HttpOnly refresh cookie',
        response: {
          200: RefreshResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const refreshCookie = request.cookies[REFRESH_COOKIE_NAME];
      if (!refreshCookie) {
        throw AppError.unauthorized('UNAUTHORIZED', 'Refresh token cookie is missing');
      }

      const payload = verifyRefreshToken(app, refreshCookie);
      const user = await loadFreshAuthenticatedUser(app, payload.sub, payload.tokenVersion);

      const accessToken = signAccessToken(app, {
        id: user.id,
        role: user.role,
        tokenVersion: user.tokenVersion,
      });
      const nextRefreshToken = signRefreshToken(app, {
        id: user.id,
        tokenVersion: user.tokenVersion,
      });

      setRefreshCookie(reply, nextRefreshToken, app.env);

      return reply.status(200).send({
        accessToken,
        user: serializeUserSummary(user),
      });
    },
  );

  app.post(
    '/auth/logout',
    {
      schema: {
        tags: ['Auth'],
        summary: 'Revoke active sessions (bumps tokenVersion across all devices) and clear refresh cookie',
        response: {
          200: LogoutResponseSchema,
        },
      },
    },
    async (request, reply) => {
      let revoked = false;

      const bearerToken = extractBearerToken(request);
      if (bearerToken) {
        try {
          const payload = verifyAccessToken(app, bearerToken);
          const result = await app.prisma.user.updateMany({
            where: { id: payload.sub, tokenVersion: payload.tokenVersion },
            data: { tokenVersion: { increment: 1 } },
          });
          revoked = result.count > 0;
        } catch {
          // Fall back to refresh cookie if access token is expired/invalid
        }
      }

      if (!revoked) {
        const refreshCookie = request.cookies[REFRESH_COOKIE_NAME];
        if (refreshCookie) {
          try {
            const payload = verifyRefreshToken(app, refreshCookie);
            await app.prisma.user.updateMany({
              where: { id: payload.sub, tokenVersion: payload.tokenVersion },
              data: { tokenVersion: { increment: 1 } },
            });
          } catch {
            // Invalid/expired cookie — still clear it cleanly
          }
        }
      }

      clearRefreshCookie(reply, app.env);

      return reply.status(200).send({ success: true });
    },
  );

  app.get(
    '/auth/me',
    {
      preHandler: [requireAuth],
      schema: {
        tags: ['Auth'],
        summary: 'Get currently authenticated user profile',
        response: {
          200: MeResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const user = request.user;
      return reply.status(200).send({
        user: serializeUserSummary({
          ...user,
          role: user.role as UserRole,
          status: user.status as UserStatus,
        }),
      });
    },
  );
};
