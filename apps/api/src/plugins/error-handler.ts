import type { ApiErrorResponse, ErrorCode } from '@lms/shared';
import { Prisma } from '@prisma/client';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
} from 'fastify-type-provider-zod';
import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';

function mapUniqueConstraintError(meta: Record<string, unknown> | undefined): {
  code: ErrorCode;
  message: string;
} {
  const target = meta?.target;
  const fields = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : [];
  const joined = fields.join(',').toLowerCase();

  if (joined.includes('email')) {
    return { code: 'EMAIL_ALREADY_EXISTS', message: 'An account with this email already exists' };
  }
  if (joined.includes('isbn')) {
    return { code: 'ISBN_ALREADY_EXISTS', message: 'A book with this ISBN already exists' };
  }
  if (joined.includes('barcode')) {
    return {
      code: 'BARCODE_ALREADY_EXISTS',
      message: 'A physical copy with this barcode already exists',
    };
  }
  if (joined.includes('name') || joined.includes('code')) {
    return {
      code: 'CATEGORY_ALREADY_EXISTS',
      message: 'A category with this name or code already exists',
    };
  }

  return { code: 'CONFLICT', message: 'A conflicting resource already exists' };
}

function isConcurrencyPrismaError(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return err.code === 'P2028' || err.code === 'P2034' || err.code === 'P1008';
  }
  if (err && typeof err === 'object') {
    const code = 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
    if (code === 'P2028' || code === 'P2034' || code === 'P1008') {
      return true;
    }
    const msg = 'message' in err ? String((err as { message?: unknown }).message ?? '') : '';
    if (
      msg.includes('SQLITE_BUSY') ||
      msg.includes('database is locked') ||
      msg.includes('Transaction API error') ||
      msg.includes('Timed out')
    ) {
      return true;
    }
  }
  return false;
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: ErrorCode,
  message: string,
  details?: unknown,
): FastifyReply {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
  return reply.status(statusCode).send(body);
}

export function registerErrorHandlers(app: FastifyInstance): void {
  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    return sendError(
      reply,
      404,
      'NOT_FOUND',
      `Route ${request.method} ${request.url} not found`,
    );
  });

  app.setErrorHandler(
    (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) => {
      if (error instanceof AppError) {
        return sendError(reply, error.statusCode, error.code, error.message, error.details);
      }

      if (hasZodFastifySchemaValidationErrors(error)) {
        const issues = error.validation.map((v) => ({
          path: v.instancePath || String(v.params?.issue?.path ?? ''),
          message: v.message ?? 'Invalid value',
        }));
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Request validation failed', issues);
      }

      if (error instanceof ZodError) {
        const issues = error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        }));
        return sendError(reply, 400, 'VALIDATION_ERROR', 'Request validation failed', issues);
      }

      if (isResponseSerializationError(error)) {
        request.log.error({ err: error }, 'Response serialization failed');
        return sendError(reply, 500, 'INTERNAL_ERROR', 'An unexpected internal error occurred');
      }

      if (isConcurrencyPrismaError(error)) {
        request.log.warn({ err: error }, 'Database concurrency conflict');
        return sendError(
          reply,
          409,
          'CONCURRENCY_CONFLICT',
          'The operation conflicted with a concurrent update. Please retry.',
        );
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          const mapped = mapUniqueConstraintError(error.meta);
          return sendError(reply, 409, mapped.code, mapped.message);
        }
        if (error.code === 'P2025') {
          return sendError(reply, 404, 'NOT_FOUND', 'Requested record was not found');
        }
        if (error.code === 'P2003') {
          return sendError(
            reply,
            409,
            'CONFLICT',
            'Operation violates a relational integrity constraint',
          );
        }
      }

      const fastifyErr = error as FastifyError;
      if (fastifyErr.statusCode === 429) {
        return sendError(
          reply,
          429,
          'RATE_LIMITED',
          'Too many requests. Please slow down and try again shortly.',
        );
      }

      if (fastifyErr.validation || fastifyErr.statusCode === 400) {
        return sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          fastifyErr.message || 'Invalid request payload',
        );
      }

      request.log.error({ err: error }, 'Unhandled API error');
      return sendError(reply, 500, 'INTERNAL_ERROR', 'An unexpected internal error occurred');
    },
  );
}
