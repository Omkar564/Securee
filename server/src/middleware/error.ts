import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

/**
 * Custom application error with HTTP status code and error code.
 */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

/**
 * Maps Zod validation errors into field-level detail objects.
 */
function formatZodErrors(error: ZodError): Array<{ field: string; message: string }> {
  return error.errors.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

/**
 * Checks whether a Postgres error is a unique constraint violation (code 23505).
 */
function isUniqueConstraintError(err: unknown): err is { code: string; detail?: string; constraint?: string } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: string }).code === '23505'
  );
}

/**
 * Checks whether the error is a JWT-related error from jsonwebtoken.
 */
function isJwtError(err: unknown): err is Error & { name: string } {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'JsonWebTokenError' ||
    err.name === 'TokenExpiredError' ||
    err.name === 'NotBeforeError'
  );
}

/**
 * Global Express error handler.
 * Catches all errors, logs them, and returns a consistent JSON error shape.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  // ---------- Zod validation errors ----------
  if (err instanceof ZodError) {
    const details = formatZodErrors(err);
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details,
      },
    });
    return;
  }

  // ---------- Known application errors (AppError or statusCode errors) ----------
  const errAny = err as { statusCode?: number; code?: string; message?: string; details?: unknown };
  if (err instanceof AppError || (typeof errAny?.statusCode === 'number' && errAny.statusCode >= 400 && errAny.statusCode < 600)) {
    const payload: { code: string; message: string; details?: unknown } = {
      code: errAny.code || 'APP_ERROR',
      message: errAny.message || 'Request error',
    };
    if (errAny.details !== undefined) {
      payload.details = errAny.details;
    }
    res.status(errAny.statusCode!).json({ error: payload });
    return;
  }

  // ---------- Postgres unique constraint (23505) ----------
  if (isUniqueConstraintError(err)) {
    const constraintName = err.constraint || 'unknown';
    res.status(409).json({
      error: {
        code: 'DUPLICATE_ENTRY',
        message: `A record with the given value already exists (constraint: ${constraintName})`,
        details: err.detail || undefined,
      },
    });
    return;
  }

  // ---------- JWT errors ----------
  if (isJwtError(err)) {
    const codeMap: Record<string, { status: number; code: string; message: string }> = {
      JsonWebTokenError: { status: 401, code: 'INVALID_TOKEN', message: 'Invalid authentication token' },
      TokenExpiredError: { status: 401, code: 'TOKEN_EXPIRED', message: 'Authentication token has expired' },
      NotBeforeError: { status: 401, code: 'TOKEN_NOT_ACTIVE', message: 'Authentication token is not yet active' },
    };
    const mapped = codeMap[err.name] ?? { status: 401, code: 'AUTH_ERROR', message: 'Authentication error' };
    res.status(mapped.status).json({
      error: {
        code: mapped.code,
        message: mapped.message,
      },
    });
    return;
  }

  // ---------- Fallback: unexpected / internal errors ----------
  const message = err instanceof Error ? err.message : 'An unexpected error occurred';
  console.error('[ERROR]', err);

  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: process.env.NODE_ENV === 'production' ? 'Internal server error' : message,
    },
  });
}
