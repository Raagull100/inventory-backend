import { asc, desc, eq, lte, sql } from 'drizzle-orm';
import { db } from '../../db';
import { categories, inventoryMovements, products, sales, users } from '../../db/schema';
import type { DashboardQueryInput } from './dashboard.schema';

export async function getDashboardSummary(query: DashboardQueryInput) {
  return db.transaction(
    async (tx) => {
      const productStatsRows = await tx
        .select({
          totalProducts: sql<number>`count(*)::int`,
          activeProducts: sql<number>`coalesce(sum(case when ${products.isActive} then 1 else 0 end), 0)::int`,
          inactiveProducts: sql<number>`coalesce(sum(case when not ${products.isActive} then 1 else 0 end), 0)::int`,
          lowStockCount: sql<number>`coalesce(sum(case when ${products.currentStock} <= ${products.minimumStock} then 1 else 0 end), 0)::int`,
          totalStockUnits: sql<string>`coalesce(sum(${products.currentStock}::bigint), 0)::text`,
          estimatedRetailValue: sql<string>`round(coalesce(sum(${products.currentStock}::numeric * ${products.sellingPrice}), 0), 2)::text`,
        })
        .from(products);

      const lowStockProducts = await tx
        .select({
          id: products.id,
          name: products.name,
          sku: products.sku,
          categoryId: products.categoryId,
          categoryName: categories.name,
          currentStock: products.currentStock,
          minimumStock: products.minimumStock,
          isActive: products.isActive,
        })
        .from(products)
        .leftJoin(categories, eq(products.categoryId, categories.id))
        .where(lte(products.currentStock, products.minimumStock))
        .orderBy(asc(products.currentStock), asc(products.name), asc(products.id))
        .limit(query.lowStockLimit);

      const categoryBreakdownRows = await tx
        .select({
          categoryId: categories.id,
          categoryName: categories.name,
          productCount: sql<number>`count(${products.id})::int`,
          totalStock: sql<string>`coalesce(sum(${products.currentStock}::bigint), 0)::text`,
        })
        .from(categories)
        .leftJoin(products, eq(categories.id, products.categoryId))
        .groupBy(categories.id, categories.name)
        .orderBy(asc(categories.name));

      const salesStatsRows = await tx
        .select({
          completedCount: sql<number>`coalesce(sum(case when ${sales.status} = 'COMPLETED' then 1 else 0 end), 0)::int`,
          cancelledCount: sql<number>`coalesce(sum(case when ${sales.status} = 'CANCELLED' then 1 else 0 end), 0)::int`,
          totalRevenue: sql<string>`round(coalesce(sum(case when ${sales.status} = 'COMPLETED' then ${sales.totalAmount} else 0 end), 0), 2)::text`,
        })
        .from(sales);

      const recentMovements = await tx
        .select({
          id: inventoryMovements.id,
          productId: inventoryMovements.productId,
          productName: products.name,
          productSku: products.sku,
          movementType: inventoryMovements.movementType,
          quantity: inventoryMovements.quantity,
          previousStock: inventoryMovements.previousStock,
          resultingStock: inventoryMovements.resultingStock,
          reason: inventoryMovements.reason,
          referenceId: inventoryMovements.referenceId,
          userId: inventoryMovements.userId,
          userName: users.name,
          userRole: users.role,
          createdAt: inventoryMovements.createdAt,
        })
        .from(inventoryMovements)
        .leftJoin(products, eq(inventoryMovements.productId, products.id))
        .leftJoin(users, eq(inventoryMovements.userId, users.id))
        .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.sequence))
        .limit(query.recentMovementsLimit);

      const productStats = productStatsRows[0] ?? {
        totalProducts: 0,
        activeProducts: 0,
        inactiveProducts: 0,
        lowStockCount: 0,
        totalStockUnits: '0',
        estimatedRetailValue: '0.00',
      };

      const salesStats = salesStatsRows[0] ?? {
        completedCount: 0,
        cancelledCount: 0,
        totalRevenue: '0.00',
      };

      return {
        products: {
          totalProducts: Number(productStats.totalProducts),
          activeProducts: Number(productStats.activeProducts),
          inactiveProducts: Number(productStats.inactiveProducts),
          lowStockCount: Number(productStats.lowStockCount),
          totalStockUnits: String(productStats.totalStockUnits),
          estimatedRetailValue: String(productStats.estimatedRetailValue),
        },
        lowStockProducts,
        categoryBreakdown: categoryBreakdownRows.map((c) => ({
          categoryId: c.categoryId,
          categoryName: c.categoryName,
          productCount: Number(c.productCount),
          totalStock: String(c.totalStock),
        })),
        sales: {
          completedCount: Number(salesStats.completedCount),
          cancelledCount: Number(salesStats.cancelledCount),
          totalRevenue: String(salesStats.totalRevenue),
        },
        recentMovements,
      };
    },
    {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    }
  );
}
