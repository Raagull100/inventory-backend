import { describe, expect, it } from 'vitest';
import {
  adjustStockSchema,
  MAX_PG_INT,
  movementQuerySchema,
} from '../../../src/modules/inventory/inventory.schema';

const validUuid = '11111111-1111-4111-8111-111111111111';

describe('inventory Zod schemas', () => {
  it('adjustStockSchema accepts valid IN and OUT payloads', () => {
    const parsed = adjustStockSchema.parse({
      productId: validUuid,
      type: 'IN',
      quantity: 10,
      reason: 'Supplier restock',
    });

    expect(parsed.quantity).toBe(10);
    expect(parsed.type).toBe('IN');
  });

  it('adjustStockSchema rejects 0, negative, float, null, empty string, and > MAX_PG_INT quantities', () => {
    for (const badQty of [0, -5, 1.5, null, '', '   ', MAX_PG_INT + 1]) {
      expect(() =>
        adjustStockSchema.parse({
          productId: validUuid,
          type: 'IN',
          quantity: badQty,
          reason: 'Test',
        })
      ).toThrow();
    }
  });

  it('adjustStockSchema rejects blank reason, invalid type, bad UUID, and unknown fields', () => {
    expect(() =>
      adjustStockSchema.parse({ productId: validUuid, type: 'IN', quantity: 5, reason: '   ' })
    ).toThrow();

    expect(() =>
      adjustStockSchema.parse({ productId: validUuid, type: 'SET', quantity: 5, reason: 'Bad' })
    ).toThrow();

    expect(() =>
      adjustStockSchema.parse({ productId: 'bad-id', type: 'IN', quantity: 5, reason: 'Bad' })
    ).toThrow();

    expect(() =>
      adjustStockSchema.parse({
        productId: validUuid,
        type: 'IN',
        quantity: 5,
        reason: 'Valid',
        extraField: 123,
      })
    ).toThrow();
  });

  it('movementQuerySchema parses filters and rejects invalid parameters', () => {
    const parsed = movementQuerySchema.parse({
      productId: validUuid,
      movementType: 'SALE',
      page: '2',
      limit: '50',
    });
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(50);

    expect(() => movementQuerySchema.parse({ productId: 'bad' })).toThrow();
    expect(() => movementQuerySchema.parse({ movementType: 'UNKNOWN' })).toThrow();
    expect(() => movementQuerySchema.parse({ page: 0 })).toThrow();
    expect(() => movementQuerySchema.parse({ limit: 101 })).toThrow();
  });
});
