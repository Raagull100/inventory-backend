import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockListSales, mockGetSaleById, mockCreateSale, mockCancelSale } = vi.hoisted(() => ({
  mockListSales: vi.fn(),
  mockGetSaleById: vi.fn(),
  mockCreateSale: vi.fn(),
  mockCancelSale: vi.fn(),
}));

vi.mock('../../../src/modules/sales/sales.service', () => ({
  listSales: mockListSales,
  getSaleById: mockGetSaleById,
  createSale: mockCreateSale,
  cancelSale: mockCancelSale,
}));

import {
  cancelSaleController,
  createSaleController,
  getSaleByIdController,
  listSalesController,
} from '../../../src/modules/sales/sales.controller';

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

describe('sales controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('handles list, detail, create, and cancel responses', async () => {
    mockListSales.mockResolvedValueOnce({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
    mockGetSaleById.mockResolvedValueOnce({ sale: { id: 's1' }, items: [] });
    mockCreateSale.mockResolvedValueOnce({ sale: { id: 's1' }, items: [] });
    mockCancelSale.mockResolvedValueOnce({ sale: { id: 's1', status: 'CANCELLED' } });

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listSalesController({ query: {} } as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);

    await getSaleByIdController({ params: { id: 's1' } } as unknown as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);

    await createSaleController({ body: { items: [] }, user: { id: 'u1' } } as unknown as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(201);

    await cancelSaleController(
      { params: { id: 's1' }, body: {}, user: { id: 'u1' } } as unknown as Request,
      res,
      next
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('forwards errors to next()', async () => {
    const err = new Error('fail');
    mockListSales.mockRejectedValueOnce(err);
    mockGetSaleById.mockRejectedValueOnce(err);
    mockCreateSale.mockRejectedValueOnce(err);
    mockCancelSale.mockRejectedValueOnce(err);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listSalesController({ query: {} } as Request, res, next);
    await getSaleByIdController({ params: { id: 's1' } } as unknown as Request, res, next);
    await createSaleController({ body: {}, user: { id: 'u1' } } as unknown as Request, res, next);
    await cancelSaleController({ params: { id: 's1' }, body: {}, user: { id: 'u1' } } as unknown as Request, res, next);

    expect(next).toHaveBeenCalledTimes(4);
  });
});
