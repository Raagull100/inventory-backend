import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockExecute, mockTxUpdate, mockTxInsert, mockSelect } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockTxUpdate: vi.fn(),
  mockTxInsert: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock('../../../src/db', () => ({
  db: {
    transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: mockExecute,
        update: mockTxUpdate,
        insert: mockTxInsert,
      }),
    select: mockSelect,
  },
}));

import { AppError } from '../../../src/middleware/errorHandler';
import { MAX_PG_INT } from '../../../src/modules/inventory/inventory.schema';
import { adjustStock, listMovements } from '../../../src/modules/inventory/inventory.service';

describe('inventory service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adjustStock throws 404 when product does not exist', async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] });

    await expect(
      adjustStock({ productId: 'p1', type: 'IN', quantity: 5, reason: 'Restock' }, 'u1')
    ).rejects.toMatchObject({ statusCode: 404, code: 'PRODUCT_NOT_FOUND' });
  });

  it('adjustStock throws 409 when OUT adjustment would reduce stock below zero', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'MS-1', currentStock: 3, minimumStock: 2 }],
    });

    await expect(
      adjustStock({ productId: 'p1', type: 'OUT', quantity: 5, reason: 'Damaged' }, 'u1')
    ).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_STOCK' });
  });

  it('adjustStock throws 400 when IN adjustment would overflow PG integer', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'MS-1', currentStock: MAX_PG_INT, minimumStock: 2 }],
    });

    await expect(
      adjustStock({ productId: 'p1', type: 'IN', quantity: 1, reason: 'Overflow' }, 'u1')
    ).rejects.toBeInstanceOf(AppError);
  });

  it('adjustStock IN updates stock and inserts ADJUSTMENT_IN movement', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'MS-1', currentStock: 5, minimumStock: 10 }],
    });

    mockTxUpdate.mockReturnValueOnce({
      set: () => ({
        where: vi.fn().mockResolvedValueOnce(undefined),
      }),
    });

    const movementRow = {
      id: 'm1',
      productId: 'p1',
      movementType: 'ADJUSTMENT_IN',
      quantity: 5,
      previousStock: 5,
      resultingStock: 10,
      reason: 'Restock',
      referenceId: null,
      userId: 'u1',
      createdAt: new Date(),
    };
    mockTxInsert.mockReturnValueOnce({
      values: () => ({
        returning: vi.fn().mockResolvedValueOnce([movementRow]),
      }),
    });

    const result = await adjustStock(
      { productId: 'p1', type: 'IN', quantity: 5, reason: 'Restock' },
      'u1'
    );

    expect(result.product.currentStock).toBe(10);
    expect(result.product.isLowStock).toBe(true);
    expect(result.movement.movementType).toBe('ADJUSTMENT_IN');
  });

  it('adjustStock OUT updates stock and inserts ADJUSTMENT_OUT movement', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'MS-1', currentStock: 10, minimumStock: 2 }],
    });

    mockTxUpdate.mockReturnValueOnce({
      set: () => ({
        where: vi.fn().mockResolvedValueOnce(undefined),
      }),
    });

    const movementRow = {
      id: 'm2',
      productId: 'p1',
      movementType: 'ADJUSTMENT_OUT',
      quantity: 4,
      previousStock: 10,
      resultingStock: 6,
      reason: 'Damaged',
      referenceId: null,
      userId: 'u1',
      createdAt: new Date(),
    };
    mockTxInsert.mockReturnValueOnce({
      values: () => ({
        returning: vi.fn().mockResolvedValueOnce([movementRow]),
      }),
    });

    const result = await adjustStock(
      { productId: 'p1', type: 'OUT', quantity: 4, reason: 'Damaged' },
      'u1'
    );

    expect(result.product.currentStock).toBe(6);
    expect(result.product.isLowStock).toBe(false);
    expect(result.movement.movementType).toBe('ADJUSTMENT_OUT');
  });

  it('listMovements returns paginated ledger items', async () => {
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: vi.fn().mockResolvedValueOnce([{ id: 'm1', movementType: 'ADJUSTMENT_IN' }]),
                  }),
                }),
              }),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          where: vi.fn().mockResolvedValueOnce([{ total: 1 }]),
        }),
      });

    const res = await listMovements({
      productId: 'p1',
      movementType: 'ADJUSTMENT_IN',
      userId: 'u1',
      page: 1,
      limit: 20,
    });

    expect(res.items).toHaveLength(1);
    expect(res.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });
});
