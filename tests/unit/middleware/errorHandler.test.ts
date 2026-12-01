import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, errorHandler, notFoundHandler } from '../../../src/middleware/errorHandler';

function createMockRes() {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  return res as unknown as Response & {
    status: ReturnType<typeof vi.fn>;
    json: ReturnType<typeof vi.fn>;
  };
}

describe('errorHandler middleware', () => {
  const req = {} as Request;
  const next = vi.fn() as NextFunction;

  it('handles AppError with statusCode, code, message, and details', () => {
    const res = createMockRes();
    const err = new AppError(409, 'Duplicate SKU', 'DUPLICATE_SKU', { sku: 'ABC-1' });

    errorHandler(err, req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'DUPLICATE_SKU',
        message: 'Duplicate SKU',
        details: { sku: 'ABC-1' },
      },
    });
  });

  it('handles ZodError with 400 VALIDATION_ERROR', () => {
    const res = createMockRes();
    const schema = z.object({ email: z.string().email() });
    let zodErr: unknown;
    try {
      schema.parse({ email: 'not-an-email' });
    } catch (e) {
      zodErr = e;
    }

    errorHandler(zodErr, req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: 'VALIDATION_ERROR',
          message: 'Invalid request data',
        }),
      })
    );
  });

  it.each([
    ['23505', 409, 'DUPLICATE_RESOURCE'],
    ['23503', 409, 'FOREIGN_KEY_VIOLATION'],
    ['23514', 400, 'CHECK_VIOLATION'],
    ['22P02', 400, 'INVALID_SYNTAX'],
  ])('maps PostgreSQL error code %s to HTTP %i (%s)', (pgCode, expectedStatus, expectedCode) => {
    const res = createMockRes();
    errorHandler({ code: pgCode, constraint: 'test_constraint' }, req, res, next);

    expect(res.status).toHaveBeenCalledWith(expectedStatus);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: expectedCode }),
      })
    );
  });

  it('maps Drizzle-wrapped cause PostgreSQL 23505 SKU error to 409 DUPLICATE_SKU', () => {
    const res = createMockRes();
    errorHandler({ cause: { code: '23505', constraint: 'uq_products_sku_lower' } }, req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({ code: 'DUPLICATE_SKU' }),
      })
    );
  });

  it('returns 400 INVALID_JSON for malformed JSON body SyntaxError', () => {
    const res = createMockRes();
    const jsonErr = Object.assign(new SyntaxError('Unexpected token'), { status: 400, body: '{bad' });

    errorHandler(jsonErr, req, res, next);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON request body',
      },
    });
  });

  it('returns 500 INTERNAL_SERVER_ERROR for unexpected errors', () => {
    const res = createMockRes();
    errorHandler(new Error('Boom'), req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
  });

  it('notFoundHandler forwards 404 NOT_FOUND AppError to next()', () => {
    const mockReq = { method: 'GET', originalUrl: '/produts' } as Request;
    const mockNext = vi.fn() as NextFunction;

    notFoundHandler(mockReq, {} as Response, mockNext);

    const err = (mockNext as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
  });
});
