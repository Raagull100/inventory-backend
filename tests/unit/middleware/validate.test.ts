import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z, ZodError } from 'zod';
import { validate } from '../../../src/middleware/validate';

describe('validate middleware', () => {
  const res = {} as Response;

  it('parses and normalizes valid body, query, and params', () => {
    const req = {
      body: { email: '  USER@Example.com ' },
      query: { page: '2' },
      params: { id: 'abc' },
    } as unknown as Request;
    const next = vi.fn() as NextFunction;

    const middleware = validate({
      body: z.object({ email: z.string().trim().toLowerCase().email() }),
      query: z.object({ page: z.coerce.number().int() }),
      params: z.object({ id: z.string().min(1) }),
    });

    middleware(req, res, next);

    expect(req.body).toEqual({ email: 'user@example.com' });
    expect(req.query).toEqual({ page: 2 });
    expect(req.params).toEqual({ id: 'abc' });
    expect(next).toHaveBeenCalledWith();
  });

  it('forwards ZodError to next() on invalid input', () => {
    const req = { body: { email: 'bad' } } as Request;
    const next = vi.fn() as NextFunction;

    const middleware = validate({
      body: z.object({ email: z.string().email() }),
    });

    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect((next as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBeInstanceOf(ZodError);
  });
});
