import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, code = 'APP_ERROR', details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

interface PgErrorLike {
  code?: string;
  constraint?: string;
  detail?: string;
}

function mapDatabaseError(err: PgErrorLike): AppError | null {
  switch (err.code) {
    case '23505':
      if (err.constraint === 'uq_products_sku_lower' || err.constraint === 'products_sku_unique') {
        return new AppError(409, 'Product with this SKU already exists', 'DUPLICATE_SKU', {
          constraint: err.constraint,
        });
      }
      return new AppError(409, 'Resource already exists (duplicate unique value)', 'DUPLICATE_RESOURCE', {
        constraint: err.constraint,
      });
    case '23503':
      return new AppError(409, 'Referenced resource does not exist or cannot be modified', 'FOREIGN_KEY_VIOLATION', {
        constraint: err.constraint,
      });
    case '23514':
      return new AppError(400, 'Database constraint violation', 'CHECK_VIOLATION', {
        constraint: err.constraint,
      });
    case '22P02':
      return new AppError(400, 'Invalid identifier or input format', 'INVALID_SYNTAX');
    default:
      return null;
  }
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, `Route ${req.method} ${req.originalUrl} not found`, 'NOT_FOUND'));
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400 && 'body' in err) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request data',
        details: z.flattenError(err).fieldErrors,
      },
    });
    return;
  }

  const pgCandidate =
    typeof err === 'object' && err !== null && 'cause' in err && typeof (err as { cause?: unknown }).cause === 'object'
      ? (err as { cause: unknown }).cause
      : err;

  if (typeof pgCandidate === 'object' && pgCandidate !== null && 'code' in pgCandidate) {
    const mapped = mapDatabaseError(pgCandidate as PgErrorLike);
    if (mapped) {
      res.status(mapped.statusCode).json({
        error: {
          code: mapped.code,
          message: mapped.message,
          ...(mapped.details !== undefined ? { details: mapped.details } : {}),
        },
      });
      return;
    }
  }

  res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred',
    },
  });
}
