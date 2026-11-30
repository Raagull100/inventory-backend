import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSelect, mockInsert, mockUpdate } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockInsert: vi.fn(),
  mockUpdate: vi.fn(),
}));

vi.mock('../../../src/db', () => ({
  db: {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
  },
}));

import { AppError } from '../../../src/middleware/errorHandler';
import {
  createProduct,
  getProductById,
  listProducts,
  updateProduct,
  updateProductStatus,
} from '../../../src/modules/products/products.service';

describe('products service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listProducts computes isLowStock and pagination metadata', async () => {
    const now = new Date();
    const rows = [
      {
        id: 'p1',
        name: 'Keyboard',
        sku: 'KB-1',
        description: null,
        categoryId: 'c1',
        categoryName: 'Peripherals',
        sellingPrice: '50.00',
        currentStock: 3,
        minimumStock: 5,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'p2',
        name: 'Mouse',
        sku: 'MS-1',
        description: null,
        categoryId: 'c1',
        categoryName: 'Peripherals',
        sellingPrice: '20.00',
        currentStock: 10,
        minimumStock: 5,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    // 1st select: paginated rows; 2nd select: total count
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  offset: vi.fn().mockResolvedValueOnce(rows),
                }),
              }),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: vi.fn().mockResolvedValueOnce([{ total: 2 }]),
        }),
      });

    const result = await listProducts({ page: 1, limit: 20, q: 'e', lowStockOnly: true, isActive: true });

    expect(result.items[0].isLowStock).toBe(true);
    expect(result.items[1].isLowStock).toBe(false);
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1 });
  });

  it('getProductById throws 404 when product does not exist', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        leftJoin: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      }),
    });

    await expect(getProductById('missing')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('getProductById returns product and recent movements', async () => {
    const now = new Date();
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              limit: vi.fn().mockResolvedValueOnce([
                {
                  id: 'p1',
                  name: 'Mouse',
                  sku: 'MS-1',
                  description: null,
                  categoryId: 'c1',
                  categoryName: 'Peripherals',
                  sellingPrice: '20.00',
                  currentStock: 5,
                  minimumStock: 5,
                  isActive: true,
                  createdAt: now,
                  updatedAt: now,
                },
              ]),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: vi.fn().mockResolvedValueOnce([]),
              }),
            }),
          }),
        }),
      });

    const res = await getProductById('p1');
    expect(res.product.isLowStock).toBe(true);
    expect(res.recentMovements).toEqual([]);
  });

  it('createProduct throws 404 if category missing and 409 on duplicate SKU', async () => {
    // Missing category
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    });

    await expect(
      createProduct({ name: 'A', sku: 'S1', categoryId: 'c1', sellingPrice: 10, minimumStock: 0, isActive: true }, 'u1')
    ).rejects.toMatchObject({ statusCode: 404 });

    // Duplicate SKU
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'c1', name: 'Electronics' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'existing-p' }]),
          }),
        }),
      });

    await expect(
      createProduct({ name: 'A', sku: 'S1', categoryId: 'c1', sellingPrice: 10, minimumStock: 0, isActive: true }, 'u1')
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('createProduct initializes currentStock to 0', async () => {
    const now = new Date();
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'c1', name: 'Electronics' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      });

    mockInsert.mockReturnValueOnce({
      values: () => ({
        returning: vi.fn().mockResolvedValueOnce([
          {
            id: 'p1',
            name: 'Cable',
            sku: 'CBL-1',
            description: null,
            categoryId: 'c1',
            sellingPrice: '12.50',
            currentStock: 0,
            minimumStock: 2,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        ]),
      }),
    });

    const created = await createProduct(
      { name: 'Cable', sku: 'CBL-1', categoryId: 'c1', sellingPrice: 12.5, minimumStock: 2, isActive: true },
      'u1'
    );

    expect(created.currentStock).toBe(0);
    expect(created.isLowStock).toBe(true);
  });

  it('updateProduct throws 404 if product missing and 409 if new SKU exists', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    });

    await expect(updateProduct('p1', { name: 'New' }, 'u1')).rejects.toBeInstanceOf(AppError);

    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'p1', sku: 'OLD', categoryId: 'c1' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'c1', name: 'Electronics' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'p2' }]),
          }),
        }),
      });

    await expect(updateProduct('p1', { sku: 'TAKEN' }, 'u1')).rejects.toMatchObject({ statusCode: 409 });
  });

  it('updateProductStatus updates isActive or throws 404', async () => {
    mockSelect.mockReturnValueOnce({
      from: () => ({
        where: () => ({
          limit: vi.fn().mockResolvedValueOnce([]),
        }),
      }),
    });
    await expect(updateProductStatus('missing', false, 'u1')).rejects.toMatchObject({ statusCode: 404 });

    const now = new Date();
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ id: 'p1', categoryId: 'c1' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([{ name: 'Electronics' }]),
          }),
        }),
      });

    mockUpdate.mockReturnValueOnce({
      set: () => ({
        where: () => ({
          returning: vi.fn().mockResolvedValueOnce([
            {
              id: 'p1',
              name: 'Cable',
              sku: 'CBL-1',
              description: null,
              categoryId: 'c1',
              sellingPrice: '12.50',
              currentStock: 0,
              minimumStock: 0,
              isActive: false,
              createdAt: now,
              updatedAt: now,
            },
          ]),
        }),
      }),
    });

    const updated = await updateProductStatus('p1', false, 'u1');
    expect(updated.isActive).toBe(false);
  });
});
