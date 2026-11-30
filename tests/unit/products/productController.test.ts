import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockListProducts,
  mockGetProductById,
  mockCreateProduct,
  mockUpdateProduct,
  mockUpdateProductStatus,
} = vi.hoisted(() => ({
  mockListProducts: vi.fn(),
  mockGetProductById: vi.fn(),
  mockCreateProduct: vi.fn(),
  mockUpdateProduct: vi.fn(),
  mockUpdateProductStatus: vi.fn(),
}));

vi.mock('../../../src/modules/products/products.service', () => ({
  listProducts: mockListProducts,
  getProductById: mockGetProductById,
  createProduct: mockCreateProduct,
  updateProduct: mockUpdateProduct,
  updateProductStatus: mockUpdateProductStatus,
}));

import {
  createProductController,
  getProductByIdController,
  listProductsController,
  updateProductController,
  updateProductStatusController,
} from '../../../src/modules/products/products.controller';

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

describe('products controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listProductsController returns 200', async () => {
    mockListProducts.mockResolvedValueOnce({ items: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 } });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;
    await listProductsController({ query: {} } as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('getProductByIdController returns 200', async () => {
    mockGetProductById.mockResolvedValueOnce({ product: { id: 'p1' }, recentMovements: [] });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;
    await getProductByIdController({ params: { id: 'p1' } } as unknown as Request, res, next);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('createProductController returns 201', async () => {
    mockCreateProduct.mockResolvedValueOnce({ id: 'p1' });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;
    await createProductController(
      { body: { name: 'A' }, user: { id: 'u1', name: 'Admin', email: 'a@b.com', role: 'ADMIN' } } as Request,
      res,
      next
    );
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('updateProductController returns 200', async () => {
    mockUpdateProduct.mockResolvedValueOnce({ id: 'p1' });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;
    await updateProductController(
      {
        params: { id: 'p1' },
        body: { name: 'B' },
        user: { id: 'u1', name: 'Admin', email: 'a@b.com', role: 'ADMIN' },
      } as unknown as Request,
      res,
      next
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('updateProductStatusController returns 200', async () => {
    mockUpdateProductStatus.mockResolvedValueOnce({ id: 'p1', isActive: false });
    const res = createMockRes();
    const next = vi.fn() as NextFunction;
    await updateProductStatusController(
      {
        params: { id: 'p1' },
        body: { isActive: false },
        user: { id: 'u1', name: 'Admin', email: 'a@b.com', role: 'ADMIN' },
      } as unknown as Request,
      res,
      next
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('forwards errors to next() across handlers', async () => {
    const err = new Error('boom');
    mockListProducts.mockRejectedValueOnce(err);
    mockGetProductById.mockRejectedValueOnce(err);
    mockCreateProduct.mockRejectedValueOnce(err);
    mockUpdateProduct.mockRejectedValueOnce(err);
    mockUpdateProductStatus.mockRejectedValueOnce(err);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listProductsController({ query: {} } as Request, res, next);
    await getProductByIdController({ params: { id: 'p1' } } as unknown as Request, res, next);
    await createProductController({ body: {}, user: { id: 'u1' } } as unknown as Request, res, next);
    await updateProductController({ params: { id: 'p1' }, body: {}, user: { id: 'u1' } } as unknown as Request, res, next);
    await updateProductStatusController({ params: { id: 'p1' }, body: {}, user: { id: 'u1' } } as unknown as Request, res, next);

    expect(next).toHaveBeenCalledTimes(5);
  });
});
