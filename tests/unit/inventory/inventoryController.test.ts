import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockListMovements, mockAdjustStock } = vi.hoisted(() => ({
  mockListMovements: vi.fn(),
  mockAdjustStock: vi.fn(),
}));

vi.mock('../../../src/modules/inventory/inventory.service', () => ({
  listMovements: mockListMovements,
  adjustStock: mockAdjustStock,
}));

import {
  adjustStockController,
  listMovementsController,
} from '../../../src/modules/inventory/inventory.controller';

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

describe('inventory controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listMovementsController returns 200', async () => {
    mockListMovements.mockResolvedValueOnce({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listMovementsController({ query: {} } as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('adjustStockController returns 201', async () => {
    mockAdjustStock.mockResolvedValueOnce({ movement: { id: 'm1' }, product: { id: 'p1' } });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await adjustStockController(
      { body: { productId: 'p1', type: 'IN', quantity: 5, reason: 'Restock' }, user: { id: 'u1' } } as unknown as Request,
      res,
      next
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('forwards errors to next()', async () => {
    const err = new Error('fail');
    mockListMovements.mockRejectedValueOnce(err);
    mockAdjustStock.mockRejectedValueOnce(err);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listMovementsController({ query: {} } as Request, res, next);
    await adjustStockController({ body: {}, user: { id: 'u1' } } as unknown as Request, res, next);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
