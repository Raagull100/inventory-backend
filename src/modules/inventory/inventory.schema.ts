import { z } from 'zod';

export const MAX_PG_INT = 2_147_483_647;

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

export const adjustStockSchema = z
  .object({
    productId: z.uuid('Valid productId is required'),
    type: z.enum(['IN', 'OUT']),
    quantity: positiveIntQuantitySchema,
    reason: z.string().trim().min(1, 'Reason is required').max(500, 'Reason cannot exceed 500 characters'),
  })
  .strict();

export const movementQuerySchema = z.object({
  productId: z.uuid('Invalid productId').optional(),
  movementType: z.enum(['ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'SALE', 'SALE_CANCEL']).optional(),
  userId: z.uuid('Invalid userId').optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type MovementQueryInput = z.infer<typeof movementQuerySchema>;
