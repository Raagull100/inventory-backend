import { describe, expect, it } from 'vitest';
import { dashboardQuerySchema } from '../../../src/modules/dashboard/dashboard.schema';

describe('dashboard Zod schema', () => {
  it('defaults lowStockLimit and recentMovementsLimit to 10 and accepts boundary 1 and 50', () => {
    expect(dashboardQuerySchema.parse({})).toEqual({
      lowStockLimit: 10,
      recentMovementsLimit: 10,
    });
    expect(dashboardQuerySchema.parse({ lowStockLimit: 1, recentMovementsLimit: 50 })).toEqual({
      lowStockLimit: 1,
      recentMovementsLimit: 50,
    });
  });

  it('rejects out-of-range, fractional, negative, non-numeric limits, and unknown query parameters', () => {
    for (const badLimit of [0, 51, 1.5, -3, 'abc']) {
      expect(() => dashboardQuerySchema.parse({ lowStockLimit: badLimit })).toThrow();
      expect(() => dashboardQuerySchema.parse({ recentMovementsLimit: badLimit })).toThrow();
    }
    expect(() => dashboardQuerySchema.parse({ extraParam: '1' })).toThrow();
  });
});
