import { describe, expect, it } from 'vitest';
import {
  cancelSaleSchema,
  createSaleSchema,
  MAX_PG_INT,
  saleIdParamSchema,
  saleQuerySchema,
} from '../../../src/modules/sales/sales.schema';

const validUuid = '11111111-1111-4111-8111-111111111111';

describe('sales Zod schemas', () => {
  it('createSaleSchema accepts valid items array', () => {
    const parsed = createSaleSchema.parse({
      items: [{ productId: validUuid, quantity: 3 }],
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0].quantity).toBe(3);
  });

  it('createSaleSchema rejects empty items, bad quantities, and client-supplied prices/totals', () => {
    expect(() => createSaleSchema.parse({ items: [] })).toThrow();

    for (const badQty of [0, -2, 1.5, null, '', MAX_PG_INT + 1]) {
      expect(() =>
        createSaleSchema.parse({ items: [{ productId: validUuid, quantity: badQty }] })
      ).toThrow();
    }

    expect(() =>
      createSaleSchema.parse({
        items: [{ productId: validUuid, quantity: 1, unitPrice: 0.01 }],
      })
    ).toThrow();

    expect(() =>
      createSaleSchema.parse({
        items: [{ productId: validUuid, quantity: 1 }],
        totalAmount: 0.01,
      })
    ).toThrow();
  });

  it('cancelSaleSchema, saleIdParamSchema, and saleQuerySchema validate properly', () => {
    expect(cancelSaleSchema.parse(undefined)).toEqual({});
    expect(cancelSaleSchema.parse({ reason: 'Returned' })).toEqual({ reason: 'Returned' });
    expect(() => cancelSaleSchema.parse({ reason: '   ' })).toThrow();

    expect(saleIdParamSchema.parse({ id: validUuid }).id).toBe(validUuid);
    expect(() => saleIdParamSchema.parse({ id: 'bad' })).toThrow();

    const q = saleQuerySchema.parse({ status: 'COMPLETED', createdById: validUuid, page: '2' });
    expect(q.status).toBe('COMPLETED');
    expect(q.page).toBe(2);
  });
});
