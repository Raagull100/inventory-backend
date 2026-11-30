import bcrypt from 'bcryptjs';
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

import { AppError } from '../../../src/middleware/errorHandler';
import { getUserProfile, loginUser } from '../../../src/modules/auth/auth.service';

describe('auth service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('loginUser', () => {
    it('returns signed JWT and sanitized user on valid credentials', async () => {
      const hash = await bcrypt.hash('Secret123!', 4);
      mockLimit.mockResolvedValueOnce([
        {
          id: 'u-1',
          name: 'Admin User',
          email: 'admin@inventory.local',
          passwordHash: hash,
          role: 'ADMIN',
        },
      ]);

      const result = await loginUser({ email: 'admin@inventory.local', password: 'Secret123!' });

      expect(result.user).toEqual({
        id: 'u-1',
        name: 'Admin User',
        email: 'admin@inventory.local',
        role: 'ADMIN',
      });
      expect((result.user as unknown as Record<string, unknown>).passwordHash).toBeUndefined();

      const decoded = jwt.verify(result.token, 'test-jwt-secret-at-least-32-chars-long') as jwt.JwtPayload;
      expect(decoded.sub).toBe('u-1');
      expect(decoded.role).toBe('ADMIN');
    });

    it('throws 401 when user is not found', async () => {
      mockLimit.mockResolvedValueOnce([]);
      await expect(loginUser({ email: 'missing@inventory.local', password: 'x' })).rejects.toMatchObject({
        statusCode: 401,
      });
    });

    it('throws 401 when password does not match', async () => {
      const hash = await bcrypt.hash('CorrectPass', 4);
      mockLimit.mockResolvedValueOnce([
        {
          id: 'u-1',
          name: 'Admin',
          email: 'admin@inventory.local',
          passwordHash: hash,
          role: 'ADMIN',
        },
      ]);

      await expect(loginUser({ email: 'admin@inventory.local', password: 'WrongPass' })).rejects.toBeInstanceOf(
        AppError
      );
    });
  });

  describe('getUserProfile', () => {
    it('returns user profile when found', async () => {
      const createdAt = new Date();
      mockLimit.mockResolvedValueOnce([
        { id: 'u-1', name: 'Staff', email: 'staff@inventory.local', role: 'STAFF', createdAt },
      ]);

      const profile = await getUserProfile('u-1');
      expect(profile).toEqual({
        id: 'u-1',
        name: 'Staff',
        email: 'staff@inventory.local',
        role: 'STAFF',
        createdAt,
      });
    });

    it('throws 404 when user is not found', async () => {
      mockLimit.mockResolvedValueOnce([]);
      await expect(getUserProfile('missing')).rejects.toMatchObject({ statusCode: 404 });
    });
  });
});
