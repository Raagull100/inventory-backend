import { z } from 'zod';

export const dashboardQuerySchema = z
  .object({
    lowStockLimit: z.coerce.number().int().min(1).max(50).default(10),
    recentMovementsLimit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();

export type DashboardQueryInput = z.infer<typeof dashboardQuerySchema>;
