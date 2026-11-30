import { describe, expect, it } from 'vitest';
import {
  createProductSchema,
  productIdParamSchema,
  productQuerySchema,
  updateProductSchema,
  updateProductStatusSchema,
} from '../../../src/modules/products/products.schema';

const validUuid = '11111111-1111-4111-8111-111111111111';

describe('products Zod schemas', () => {
  it('createProductSchema accepts valid input and defaults minimumStock to 0', () => {
    const parsed = createProductSchema.parse({
      name: 'Mouse',
      sku: 'SKU-1',
      categoryId: validUuid,
      sellingPrice: 19.99,
    });

    expect(parsed.minimumStock).toBe(0);
    expect(parsed.isActive).toBe(true);
  });

  it('createProductSchema rejects negative sellingPrice and direct currentStock', () => {
    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: -1,
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 10,
        currentStock: 50,
      })
    ).toThrow();
  });

  it('rejects null and empty string for sellingPrice and minimumStock (no silent coercion to 0)', () => {
    for (const badVal of [null, '', '   ']) {
      expect(() =>
        createProductSchema.parse({
          name: 'Mouse',
          sku: 'SKU-1',
          categoryId: validUuid,
          sellingPrice: badVal,
        })
      ).toThrow();

      expect(() =>
        createProductSchema.parse({
          name: 'Mouse',
          sku: 'SKU-1',
          categoryId: validUuid,
          sellingPrice: 10,
          minimumStock: badVal,
        })
      ).toThrow();
    }
  });

  it('rejects sellingPrice with more than 2 decimal places instead of rounding', () => {
    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 19.999,
      })
    ).toThrow();

    expect(() =>
      updateProductSchema.parse({
        sellingPrice: '12.345',
      })
    ).toThrow();

    expect(updateProductSchema.parse({ sellingPrice: '12.30' }).sellingPrice).toBe(12.3);
  });

  it('rejects sellingPrice above numeric(12,2) max and scientific notation', () => {
    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 10_000_000_000,
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 1e-7,
      })
    ).toThrow();

    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: '1e5',
      })
    ).toThrow();

    expect(
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 9_999_999_999.99,
      }).sellingPrice
    ).toBe(9_999_999_999.99);
  });

  it('rejects minimumStock above PostgreSQL integer max (2,147,483,647)', () => {
    expect(() =>
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 10,
        minimumStock: 2_147_483_648,
      })
    ).toThrow();

    expect(
      createProductSchema.parse({
        name: 'Mouse',
        sku: 'SKU-1',
        categoryId: validUuid,
        sellingPrice: 10,
        minimumStock: 2_147_483_647,
      }).minimumStock
    ).toBe(2_147_483_647);
  });

  it('updateProductSchema rejects currentStock and empty objects', () => {
    expect(() => updateProductSchema.parse({ currentStock: 10 })).toThrow();
    expect(() => updateProductSchema.parse({})).toThrow();

    const parsed = updateProductSchema.parse({ sellingPrice: 25 });
    expect(parsed.sellingPrice).toBe(25);
  });

  it('productQuerySchema parses lowStockOnly and pagination defaults', () => {
    const parsed = productQuerySchema.parse({ isActive: 'true', lowStockOnly: 'false', page: '2' });
    expect(parsed.isActive).toBe(true);
    expect(parsed.lowStockOnly).toBe(false);
    expect(parsed.page).toBe(2);
    expect(parsed.limit).toBe(20);
  });

  it('productIdParamSchema and updateProductStatusSchema validate properly', () => {
    expect(productIdParamSchema.parse({ id: validUuid }).id).toBe(validUuid);
    expect(() => productIdParamSchema.parse({ id: 'bad' })).toThrow();
    expect(updateProductStatusSchema.parse({ isActive: false }).isActive).toBe(false);
  });
});
