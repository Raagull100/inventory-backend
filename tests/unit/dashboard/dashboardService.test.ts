import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSelect, mockTransaction } = vi.hoisted(() => {
  const select = vi.fn();
  const transaction = vi.fn(
    async (cb: (tx: unknown) => Promise<unknown>, _opts?: unknown) => cb({ select })
  );
  return { mockSelect: select, mockTransaction: transaction };
});

vi.mock('../../../src/db', () => ({
  db: {
    transaction: mockTransaction,
  },
}));

import { getDashboardSummary } from '../../../src/modules/dashboard/dashboard.service';

describe('dashboard service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs all 5 queries in a repeatable-read read-only transaction and preserves exact aggregate strings', async () => {
    mockSelect
      .mockReturnValueOnce({
        from: vi.fn().mockResolvedValueOnce([
          {
            totalProducts: 3,
            activeProducts: 2,
            inactiveProducts: 1,
            lowStockCount: 2,
            totalStockUnits: '15',
            estimatedRetailValue: '350.00',
          },
        ]),
      })
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: vi.fn().mockResolvedValueOnce([{ id: 'p1', currentStock: 2, minimumStock: 5, isActive: false }]),
              }),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            groupBy: () => ({
              orderBy: vi.fn().mockResolvedValueOnce([
                { categoryId: 'c1', categoryName: 'Electronics', productCount: 3, totalStock: '15' },
              ]),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: vi.fn().mockResolvedValueOnce([
          { completedCount: 4, cancelledCount: 1, totalRevenue: '500.00' },
        ]),
      })
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            leftJoin: () => ({
              orderBy: () => ({
                limit: vi.fn().mockResolvedValueOnce([{ id: 'm1', movementType: 'SALE' }]),
              }),
            }),
          }),
        }),
      });

    const summary = await getDashboardSummary({ lowStockLimit: 10, recentMovementsLimit: 10 });

    expect(mockTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });

    expect(summary.products).toEqual({
      totalProducts: 3,
      activeProducts: 2,
      inactiveProducts: 1,
      lowStockCount: 2,
      totalStockUnits: '15',
      estimatedRetailValue: '350.00',
    });
    expect(summary.lowStockProducts).toHaveLength(1);
    expect(summary.categoryBreakdown[0]).toEqual({
      categoryId: 'c1',
      categoryName: 'Electronics',
      productCount: 3,
      totalStock: '15',
    });
    expect(summary.sales).toEqual({
      completedCount: 4,
      cancelledCount: 1,
      totalRevenue: '500.00',
    });
    expect(summary.recentMovements).toHaveLength(1);
  });
});
