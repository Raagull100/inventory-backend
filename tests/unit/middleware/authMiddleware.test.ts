import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLimit } = vi.hoisted(() => ({
  mockLimit: vi.fn(),
}));

vi.mock('../../../src/config/env', () => ({
  env: {
    JWT_SECRET: 'test-jwt-secret-at-least-32-chars-long',
    JWT_EXPIRES_IN: '1h',
    DATABASE_URL: 'postgresql://unused',
    CORS_ORIGIN: 'http://localhost:3000',
    PORT: 4000,
    NODE_ENV: 'test',
  },
}));

vi.mock('../../../src/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: mockLimit,
        }),
      }),
    }),
  },
}));

import { authenticate, extractBearerToken, requireRole } from '../../../src/middleware/auth';
import { AppError } from '../../../src/middleware/errorHandler';

describe('auth middleware', () => {
  const res = {} as Response;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('extractBearerToken', () => {
    it('extracts token from valid Bearer header (case-insensitive)', () => {
      expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
      expect(extractBearerToken('bearer abc.def.ghi')).toBe('abc.def.ghi');
      expect(extractBearerToken('BEARER abc.def.ghi')).toBe('abc.def.ghi');
    });

    it('throws 401 when header is missing or malformed', () => {
      expect(() => extractBearerToken(undefined)).toThrow(AppError);
      expect(() => extractBearerToken('Basic xyz')).toThrow(AppError);
      expect(() => extractBearerToken('Bearer   ')).toThrow(AppError);
    });
  });

  describe('authenticate', () => {
    it('attaches DB user (including updated role) when token is valid', async () => {
      const validUserId = '11111111-1111-4111-8111-111111111111';
      const token = jwt.sign(
        { sub: validUserId, email: 'staff@inventory.local', role: 'STAFF' },
        'test-jwt-secret-at-least-32-chars-long',
        { expiresIn: '1h' }
      );
      mockLimit.mockResolvedValueOnce([
        { id: validUserId, name: 'Promoted User', email: 'staff@inventory.local', role: 'ADMIN' },
      ]);

      const req = { headers: { authorization: `Bearer ${token}` } } as Request;
      const next = vi.fn() as NextFunction;

      await authenticate(req, res, next);

      expect(req.user).toEqual({
        id: validUserId,
        name: 'Promoted User',
        email: 'staff@inventory.local',
        role: 'ADMIN',
      });
      expect(next).toHaveBeenCalledWith();
    });

    it('forwards 401 AppError when token sub is not a valid UUID', async () => {
      const token = jwt.sign(
        { sub: 'not-a-uuid', email: 'a@b.com', role: 'STAFF' },
        'test-jwt-secret-at-least-32-chars-long'
      );
      const req = { headers: { authorization: `Bearer ${token}` } } as Request;
      const next = vi.fn() as NextFunction;

      await authenticate(req, res, next);

      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(401);
    });

    it('forwards 401 AppError for invalid/expired token', async () => {
      const req = { headers: { authorization: 'Bearer invalid.token.here' } } as Request;
      const next = vi.fn() as NextFunction;

      await authenticate(req, res, next);

      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(401);
    });

    it('forwards 401 AppError if token payload has no sub', async () => {
      const token = jwt.sign({ email: 'a@b.com' }, 'test-jwt-secret-at-least-32-chars-long');
      const req = { headers: { authorization: `Bearer ${token}` } } as Request;
      const next = vi.fn() as NextFunction;

      await authenticate(req, res, next);

      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(401);
    });

    it('forwards 401 AppError if user no longer exists in DB', async () => {
      const token = jwt.sign(
        { sub: '11111111-1111-4111-8111-111111111999', email: 'x@y.com', role: 'STAFF' },
        'test-jwt-secret-at-least-32-chars-long'
      );
      mockLimit.mockResolvedValueOnce([]);

      const req = { headers: { authorization: `Bearer ${token}` } } as Request;
      const next = vi.fn() as NextFunction;

      await authenticate(req, res, next);

      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(401);
    });
  });

  describe('requireRole', () => {
    it('calls next() when user has an allowed role', () => {
      const req = { user: { id: '1', name: 'A', email: 'a@b.com', role: 'ADMIN' } } as Request;
      const next = vi.fn() as NextFunction;

      requireRole('ADMIN')(req, res, next);
      expect(next).toHaveBeenCalledWith();
    });

    it('forwards 403 when user role is not allowed', () => {
      const req = { user: { id: '1', name: 'S', email: 's@b.com', role: 'STAFF' } } as Request;
      const next = vi.fn() as NextFunction;

      requireRole('ADMIN')(req, res, next);
      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(403);
    });

    it('forwards 401 when req.user is missing', () => {
      const req = {} as Request;
      const next = vi.fn() as NextFunction;

      requireRole('ADMIN')(req, res, next);
      const err = (next as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(401);
    });
  });
});
