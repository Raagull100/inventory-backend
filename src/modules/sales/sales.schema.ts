import { z } from 'zod';

export const MAX_PG_INT = 2_147_483_647;
export const MAX_NUMERIC_12_2_CENTS = 999_999_999_999; // 9,999,999,999.99

const positiveIntQuantitySchema = z
  .union([z.number(), z.string().trim().min(1, 'Quantity cannot be empty')])
  .transform((val, ctx) => {
    const rawStr = typeof val === 'number' ? val.toString() : val;
    if (!/^\d+$/.test(rawStr)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Quantity must be a positive integer',
      });
      return z.NEVER;
    }
    const num = Number(rawStr);
    if (!Number.isInteger(num) || num < 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Quantity must be at least 1',
      });
      return z.NEVER;
    }
    if (num > MAX_PG_INT) {
      ctx.addIssue({
        code: 'custom',
        message: `Quantity cannot exceed ${MAX_PG_INT}`,
      });
      return z.NEVER;
    }
    return num;
  });

const saleItemInputSchema = z
  .object({
    productId: z.uuid('Valid productId is required').toLowerCase(),
    quantity: positiveIntQuantitySchema,
  })
  .strict();

export const createSaleSchema = z
  .object({
    items: z
      .array(saleItemInputSchema)
      .min(1, 'At least one item is required')
      .max(100, 'Cannot exceed 100 items per sale'),
  })
  .strict();

export const saleIdParamSchema = z.object({
  id: z.uuid('Invalid sale ID'),
});

export const cancelSaleSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1, 'Cancel reason cannot be empty')
      .max(500, 'Cancel reason cannot exceed 500 characters')
      .optional(),
  })
  .strict()
  .optional()
  .default({});

export const saleQuerySchema = z.object({
  status: z.enum(['COMPLETED', 'CANCELLED']).optional(),
  createdById: z.uuid('Invalid createdById').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type CancelSaleInput = z.infer<typeof cancelSaleSchema>;
export type SaleQueryInput = z.infer<typeof saleQuerySchema>;
