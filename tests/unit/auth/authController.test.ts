import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockLoginUser, mockGetUserProfile } = vi.hoisted(() => ({
  mockLoginUser: vi.fn(),
  mockGetUserProfile: vi.fn(),
}));

vi.mock('../../../src/modules/auth/auth.service', () => ({
  loginUser: mockLoginUser,
  getUserProfile: mockGetUserProfile,
}));

import { getMeController, loginController } from '../../../src/modules/auth/auth.controller';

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

describe('auth controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loginController returns 200 with login result', async () => {
    const payload = { token: 'jwt', user: { id: '1', name: 'A', email: 'a@b.com', role: 'ADMIN' } };
    mockLoginUser.mockResolvedValueOnce(payload);

    const req = { body: { email: 'a@b.com', password: 'pass' } } as Request;
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await loginController(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(payload);
  });

  it('loginController forwards errors to next()', async () => {
    const err = new Error('fail');
    mockLoginUser.mockRejectedValueOnce(err);

    const req = { body: {} } as Request;
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await loginController(req, res, next);

    expect(next).toHaveBeenCalledWith(err);
  });

  it('getMeController returns 200 with user profile', async () => {
    const profile = { id: '1', name: 'A', email: 'a@b.com', role: 'ADMIN', createdAt: new Date() };
    mockGetUserProfile.mockResolvedValueOnce(profile);

    const req = { user: { id: '1', name: 'A', email: 'a@b.com', role: 'ADMIN' } } as Request;
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await getMeController(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ user: profile });
  });

  it('getMeController forwards errors to next()', async () => {
    const err = new Error('not found');
    mockGetUserProfile.mockRejectedValueOnce(err);

    const req = { user: { id: '1', name: 'A', email: 'a@b.com', role: 'ADMIN' } } as Request;
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await getMeController(req, res, next);

    expect(next).toHaveBeenCalledWith(err);
  });
});
