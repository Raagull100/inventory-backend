import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockOrderBy } = vi.hoisted(() => ({
  mockOrderBy: vi.fn(),
}));

vi.mock('../../../src/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        orderBy: mockOrderBy,
      }),
    }),
  },
}));

import { listCategories } from '../../../src/modules/categories/categories.service';

describe('categories service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('listCategories returns ordered categories', async () => {
    const sample = [
      { id: 'c1', name: 'Electronics', description: 'Tech', createdAt: new Date() },
      { id: 'c2', name: 'Storage', description: null, createdAt: new Date() },
    ];
    mockOrderBy.mockResolvedValueOnce(sample);

    const result = await listCategories();
    expect(result).toEqual(sample);
    expect(mockOrderBy).toHaveBeenCalledTimes(1);
  });
});
