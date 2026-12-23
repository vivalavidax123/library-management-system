import type { ErrorCode } from '@lms/shared';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details?: unknown;

  constructor(statusCode: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Error.captureStackTrace?.(this, AppError);
  }

  static badRequest(code: ErrorCode, message: string, details?: unknown): AppError {
    return new AppError(400, code, message, details);
  }

  static unauthorized(code: ErrorCode, message: string, details?: unknown): AppError {
    return new AppError(401, code, message, details);
  }

  static forbidden(code: ErrorCode, message: string, details?: unknown): AppError {
    return new AppError(403, code, message, details);
  }

  static notFound(message = 'Resource not found', details?: unknown): AppError {
    return new AppError(404, 'NOT_FOUND', message, details);
  }

  static conflict(code: ErrorCode, message: string, details?: unknown): AppError {
    return new AppError(409, code, message, details);
  }

  static internal(message = 'An unexpected internal error occurred'): AppError {
    return new AppError(500, 'INTERNAL_ERROR', message);
  }
}
