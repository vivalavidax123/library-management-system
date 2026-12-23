import fastifyJwt from '@fastify/jwt';
import type { UserRole, UserStatus } from '@lms/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

export const REFRESH_COOKIE_NAME = 'lms_refresh_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
const REFRESH_COOKIE_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export interface AuthenticatedUser {
  id: string;
  email: string;
  cardNumber: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  tokenVersion: number;
  createdAt: Date;
}

export interface AccessTokenPayload {
  sub: string;
  role: UserRole;
  tokenVersion: number;
}

export interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  type: 'refresh';
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    namespaces: 'access' | 'refresh';
    user: AuthenticatedUser;
  }
}

export async function registerAuthPlugin(app: FastifyInstance, config: Env): Promise<void> {
  await app.register(fastifyJwt, {
    secret: config.JWT_SECRET,
    namespace: 'access',
    sign: {
      expiresIn: config.JWT_ACCESS_EXPIRES_IN,
    },
  });

  await app.register(fastifyJwt, {
    secret: config.JWT_REFRESH_SECRET,
    namespace: 'refresh',
    sign: {
      expiresIn: config.JWT_REFRESH_EXPIRES_IN,
    },
  });
}

export function extractBearerToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

function isJwtExpiredError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const message = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
  return code === 'FAST_JWT_EXPIRED' || message.toLowerCase().includes('expired');
}

export function verifyAccessToken(app: FastifyInstance, token: string): AccessTokenPayload {
  try {
    const decoded = app.jwt.access.verify<AccessTokenPayload>(token);
    if (
      !decoded ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.tokenVersion !== 'number'
    ) {
      throw AppError.unauthorized('TOKEN_INVALID', 'Invalid authentication token');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isJwtExpiredError(err)) {
      throw AppError.unauthorized('TOKEN_EXPIRED', 'Authentication token has expired');
    }
    throw AppError.unauthorized('TOKEN_INVALID', 'Invalid authentication token');
  }
}

export function verifyRefreshToken(app: FastifyInstance, token: string): RefreshTokenPayload {
  try {
    const decoded = app.jwt.refresh.verify<RefreshTokenPayload>(token);
    if (
      !decoded ||
      typeof decoded.sub !== 'string' ||
      typeof decoded.tokenVersion !== 'number' ||
      decoded.type !== 'refresh'
    ) {
      throw AppError.unauthorized('TOKEN_INVALID', 'Invalid refresh token');
    }
    return decoded;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isJwtExpiredError(err)) {
      throw AppError.unauthorized('TOKEN_EXPIRED', 'Refresh token has expired');
    }
    throw AppError.unauthorized('TOKEN_INVALID', 'Invalid refresh token');
  }
}

export function signAccessToken(
  app: FastifyInstance,
  user: Pick<AuthenticatedUser, 'id' | 'role' | 'tokenVersion'>,
): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
  return app.jwt.access.sign(payload);
}

export function signRefreshToken(
  app: FastifyInstance,
  user: Pick<AuthenticatedUser, 'id' | 'tokenVersion'>,
): string {
  const payload: RefreshTokenPayload = {
    sub: user.id,
    tokenVersion: user.tokenVersion,
    type: 'refresh',
  };
  return app.jwt.refresh.sign(payload);
}

export function setRefreshCookie(
  reply: FastifyReply,
  refreshToken: string,
  config: Env,
): void {
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    secure: config.NODE_ENV === 'production',
    maxAge: REFRESH_COOKIE_MAX_AGE_SECONDS,
  });
}

export function clearRefreshCookie(reply: FastifyReply, config: Env): void {
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: REFRESH_COOKIE_PATH,
    secure: config.NODE_ENV === 'production',
  });
}

/**
 * Loads the user from DB on every authenticated request to guarantee immediate
 * enforcement of tokenVersion revocations, role updates, and SUSPENDED status.
 */
export async function loadFreshAuthenticatedUser(
  app: FastifyInstance,
  userId: string,
  tokenVersion: number,
): Promise<AuthenticatedUser> {
  const user = await app.prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      cardNumber: true,
      fullName: true,
      role: true,
      status: true,
      tokenVersion: true,
      createdAt: true,
    },
  });

  if (!user || user.tokenVersion !== tokenVersion) {
    throw AppError.unauthorized('TOKEN_INVALID', 'Session has been revoked or is invalid');
  }

  if (user.status === 'SUSPENDED') {
    throw AppError.forbidden(
      'ACCOUNT_SUSPENDED',
      'Your account has been suspended. Please contact library administration.',
    );
  }

  return {
    ...user,
    role: user.role as UserRole,
    status: user.status as UserStatus,
  };
}

export async function requireAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  const token = extractBearerToken(request);
  if (!token) {
    throw AppError.unauthorized('UNAUTHORIZED', 'Authentication required');
  }

  const payload = verifyAccessToken(request.server, token);
  const freshUser = await loadFreshAuthenticatedUser(
    request.server,
    payload.sub,
    payload.tokenVersion,
  );
  request.user = freshUser;
}

export async function optionalAuth(
  request: FastifyRequest,
  _reply: FastifyReply,
): Promise<void> {
  const token = extractBearerToken(request);
  if (!token) {
    return;
  }

  try {
    const payload = verifyAccessToken(request.server, token);
    const freshUser = await loadFreshAuthenticatedUser(
      request.server,
      payload.sub,
      payload.tokenVersion,
    );
    request.user = freshUser;
  } catch {
    // Public route: ignore invalid/expired optional tokens so anonymous browsing never breaks.
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return async function roleGuard(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (!request.user) {
      await requireAuth(request, reply);
    }
    if (!allowedRoles.includes(request.user.role)) {
      throw AppError.forbidden(
        'FORBIDDEN',
        'You do not have permission to perform this action',
      );
    }
  };
}
