import { z } from 'zod';

const MAX_SELLING_PRICE = 9_999_999_999.99;
export const MAX_PG_INT = 2_147_483_647;

const sellingPriceSchema = z
  .union([z.number(), z.string().trim().min(1, 'Selling price cannot be empty')])
  .transform((val, ctx) => {
    const rawStr = typeof val === 'number' ? val.toString() : val;
    if (!/^\d+(?:\.\d{1,2})?$/.test(rawStr)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Selling price must be a non-negative decimal with at most 2 decimal places',
      });
      return z.NEVER;
    }

    const num = Number(rawStr);
    if (!Number.isFinite(num) || num < 0) {
      ctx.addIssue({ code: 'custom', message: 'Selling price must be a valid non-negative number' });
      return z.NEVER;
    }
    if (num > MAX_SELLING_PRICE) {
      ctx.addIssue({
        code: 'custom',
        message: `Selling price cannot exceed ${MAX_SELLING_PRICE}`,
      });
      return z.NEVER;
    }
    return num;
  });

const minimumStockSchema = z
  .union([z.number(), z.string().trim().min(1, 'Minimum stock cannot be empty')])
  .transform((val, ctx) => {
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isInteger(num) || num < 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Minimum stock must be a non-negative integer',
      });
      return z.NEVER;
    }
    if (num > MAX_PG_INT) {
      ctx.addIssue({
        code: 'custom',
        message: `Minimum stock cannot exceed ${MAX_PG_INT}`,
      });
      return z.NEVER;
    }
    return num;
  });

export const productIdParamSchema = z.object({
  id: z.uuid('Invalid product ID'),
});

export const productQuerySchema = z.object({
  q: z.string().trim().optional(),
  categoryId: z.uuid('Invalid categoryId').optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  // Only lowStockOnly=true applies the low-stock filter; false or omitted returns all products
  lowStockOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createProductSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(160),
    sku: z.string().trim().min(1, 'SKU is required').max(64),
    description: z.string().trim().max(2000).optional().nullable(),
    categoryId: z.uuid('Valid categoryId is required'),
    sellingPrice: sellingPriceSchema,
    minimumStock: minimumStockSchema.optional().default(0),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateProductSchema = z
  .object({
    name: z.string().trim().min(1, 'Name cannot be empty').max(160).optional(),
    sku: z.string().trim().min(1, 'SKU cannot be empty').max(64).optional(),
    description: z.string().trim().max(2000).optional().nullable(),
    categoryId: z.uuid('Valid categoryId is required').optional(),
    sellingPrice: sellingPriceSchema.optional(),
    minimumStock: minimumStockSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update',
  });

export const updateProductStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export type ProductQueryInput = z.infer<typeof productQuerySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type UpdateProductStatusInput = z.infer<typeof updateProductStatusSchema>;
