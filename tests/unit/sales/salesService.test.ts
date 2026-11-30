import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockExecute, mockTxSelect, mockTxInsert, mockTxUpdate, mockSelect } = vi.hoisted(() => ({
  mockExecute: vi.fn(),
  mockTxSelect: vi.fn(),
  mockTxInsert: vi.fn(),
  mockTxUpdate: vi.fn(),
  mockSelect: vi.fn(),
}));

vi.mock('../../../src/db', () => ({
  db: {
    transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: mockExecute,
        select: mockTxSelect,
        insert: mockTxInsert,
        update: mockTxUpdate,
      }),
    select: mockSelect,
  },
}));

import { MAX_PG_INT } from '../../../src/modules/sales/sales.schema';
import {
  cancelSale,
  createSale,
  generateSaleNumber,
  getSaleById,
  listSales,
  mergeAndSortSaleItems,
} from '../../../src/modules/sales/sales.service';

describe('sales service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generateSaleNumber formats SALE-YYYYMMDD-XXXXXXXXXXXXXXXX', () => {
    const num = generateSaleNumber(new Date('2026-12-01T00:00:00Z'));
    expect(num).toMatch(/^SALE-20261201-[A-F0-9]{16}$/);
  });

  it('mergeAndSortSaleItems merges duplicates, sorts by productId, and rejects overflow', () => {
    const merged = mergeAndSortSaleItems([
      { productId: 'b-id', quantity: 2 },
      { productId: 'a-id', quantity: 1 },
      { productId: 'b-id', quantity: 3 },
    ]);
    expect(merged).toEqual([
      { productId: 'a-id', quantity: 1 },
      { productId: 'b-id', quantity: 5 },
    ]);

    expect(() =>
      mergeAndSortSaleItems([
        { productId: 'a-id', quantity: MAX_PG_INT },
        { productId: 'a-id', quantity: 1 },
      ])
    ).toThrow(/exceeds/);
  });

  it('createSale rejects missing, inactive, insufficient stock, and total overflow', async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] });
    await expect(createSale({ items: [{ productId: 'p1', quantity: 1 }] }, 'u1')).rejects.toMatchObject({
      statusCode: 404,
    });

    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'M1', sellingPrice: '10.00', currentStock: 5, isActive: false }],
    });
    await expect(createSale({ items: [{ productId: 'p1', quantity: 1 }] }, 'u1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'PRODUCT_INACTIVE',
    });

    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 'p1', name: 'Mouse', sku: 'M1', sellingPrice: '10.00', currentStock: 2, isActive: true }],
    });
    await expect(createSale({ items: [{ productId: 'p1', quantity: 3 }] }, 'u1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
    });

    mockExecute.mockResolvedValueOnce({
      rows: [
        {
          id: 'p1',
          name: 'Gold',
          sku: 'G1',
          sellingPrice: '9999999999.99',
          currentStock: 10,
          isActive: true,
        },
      ],
    });
    await expect(createSale({ items: [{ productId: 'p1', quantity: 2 }] }, 'u1')).rejects.toMatchObject({
      statusCode: 400,
      code: 'SALE_TOTAL_OVERFLOW',
    });
  });

  it('createSale computes server totals and writes sale, items, stock updates, and movements', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [
        { id: 'p1', name: 'Mouse', sku: 'M1', sellingPrice: '19.99', currentStock: 10, isActive: true },
      ],
    });

    mockTxInsert
      .mockReturnValueOnce({
        values: () => ({
          returning: vi.fn().mockResolvedValueOnce([
            { id: 's1', saleNumber: 'SALE-20261201-1234567890ABCDEF', status: 'COMPLETED', totalAmount: '39.98' },
          ]),
        }),
      })
      .mockReturnValueOnce({
        values: () => ({
          returning: vi.fn().mockResolvedValueOnce([
            { id: 'si1', saleId: 's1', productId: 'p1', quantity: 2, unitPrice: '19.99', lineTotal: '39.98' },
          ]),
        }),
      })
      .mockReturnValueOnce({
        values: vi.fn().mockResolvedValueOnce(undefined),
      });

    mockTxUpdate.mockReturnValueOnce({
      set: () => ({
        where: vi.fn().mockResolvedValueOnce(undefined),
      }),
    });

    const res = await createSale({ items: [{ productId: 'p1', quantity: 2 }] }, 'u1');
    expect(res.sale.totalAmount).toBe('39.98');
    expect(res.items[0].lineTotal).toBe('39.98');
  });

  it('cancelSale throws 404/409 when missing or already cancelled, and restores stock on COMPLETED', async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] });
    await expect(cancelSale('s1', {}, 'u1')).rejects.toMatchObject({ statusCode: 404 });

    mockExecute.mockResolvedValueOnce({
      rows: [{ id: 's1', saleNumber: 'S-1', status: 'CANCELLED', totalAmount: '10.00', createdById: 'u1' }],
    });
    await expect(cancelSale('s1', {}, 'u1')).rejects.toMatchObject({
      statusCode: 409,
      code: 'SALE_ALREADY_CANCELLED',
    });

    mockExecute
      .mockResolvedValueOnce({
        rows: [{ id: 's1', saleNumber: 'S-1', status: 'COMPLETED', totalAmount: '10.00', createdById: 'u1' }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: 'p1', currentStock: 4 }],
      });

    mockTxSelect.mockReturnValueOnce({
      from: () => ({
        where: vi.fn().mockResolvedValueOnce([{ id: 'si1', productId: 'p1', quantity: 2 }]),
      }),
    });

    mockTxUpdate
      .mockReturnValueOnce({
        set: () => ({
          where: () => ({
            returning: vi.fn().mockResolvedValueOnce([{ id: 's1', status: 'CANCELLED' }]),
          }),
        }),
      })
      .mockReturnValueOnce({
        set: () => ({
          where: vi.fn().mockResolvedValueOnce(undefined),
        }),
      });

    mockTxInsert.mockReturnValueOnce({
      values: vi.fn().mockResolvedValueOnce(undefined),
    });

    const cancelled = await cancelSale('s1', { reason: 'Returned' }, 'u1');
    expect(cancelled.sale.status).toBe('CANCELLED');
  });

  it('listSales and getSaleById return formatted data and throw 404 on missing sale', async () => {
    mockSelect
      .mockReturnValueOnce({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  offset: vi.fn().mockResolvedValueOnce([{ id: 's1', saleNumber: 'S-1' }]),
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
      })
      .mockReturnValueOnce({
        from: () => ({
          where: () => ({
            groupBy: vi.fn().mockResolvedValueOnce([{ saleId: 's1', itemCount: 2 }]),
          }),
        }),
      });

    const listRes = await listSales({ page: 1, limit: 20 });
    expect(listRes.items[0].itemCount).toBe(2);

    mockSelect.mockReturnValueOnce({
      from: () => ({
        leftJoin: () => ({
          where: () => ({
            limit: vi.fn().mockResolvedValueOnce([]),
          }),
        }),
      }),
    });
    await expect(getSaleById('missing')).rejects.toMatchObject({ statusCode: 404 });
  });
});
