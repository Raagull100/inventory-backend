import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockGetDashboardSummary } = vi.hoisted(() => ({
  mockGetDashboardSummary: vi.fn(),
}));

vi.mock('../../../src/modules/dashboard/dashboard.service', () => ({
  getDashboardSummary: mockGetDashboardSummary,
}));

import { getDashboardSummaryController } from '../../../src/modules/dashboard/dashboard.controller';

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

describe('dashboard controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 200 with summary payload', async () => {
    const payload = { products: { totalProducts: 0 } };
    mockGetDashboardSummary.mockResolvedValueOnce(payload);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await getDashboardSummaryController({ query: { lowStockLimit: 10, recentMovementsLimit: 10 } } as unknown as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(payload);
  });

  it('forwards errors to next()', async () => {
    const err = new Error('fail');
    mockGetDashboardSummary.mockRejectedValueOnce(err);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await getDashboardSummaryController({ query: {} } as Request, res, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});
