import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockListCategories } = vi.hoisted(() => ({
  mockListCategories: vi.fn(),
}));

vi.mock('../../../src/modules/categories/categories.service', () => ({
  listCategories: mockListCategories,
}));

import { listCategoriesController } from '../../../src/modules/categories/categories.controller';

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

describe('categories controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns 200 with categories list', async () => {
    const items = [{ id: 'c1', name: 'Electronics' }];
    mockListCategories.mockResolvedValueOnce(items);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listCategoriesController({} as Request, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ categories: items });
  });

  it('forwards errors to next()', async () => {
    const err = new Error('DB error');
    mockListCategories.mockRejectedValueOnce(err);

    const res = createMockRes();
    const next = vi.fn() as NextFunction;

    await listCategoriesController({} as Request, res, next);
    expect(next).toHaveBeenCalledWith(err);
  });
});
