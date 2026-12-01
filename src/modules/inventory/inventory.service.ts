import { and, count, desc, eq, sql } from 'drizzle-orm';
import { db } from '../../db';
import { inventoryMovements, products, users } from '../../db/schema';
import { AppError } from '../../middleware/errorHandler';
import { MAX_PG_INT, type AdjustStockInput, type MovementQueryInput } from './inventory.schema';

interface LockedProductRow {
  id: string;
  name: string;
  sku: string;
  currentStock: number;
  minimumStock: number;
}

export async function adjustStock(input: AdjustStockInput, userId: string) {
  // Policy: Inactive products can still receive stock adjustments (e.g., pre-launch restock or write-offs);
  // only sales block inactive products.
  return db.transaction(async (tx) => {
    const lockedRes = await tx.execute(
      sql`SELECT id, name, sku, current_stock AS "currentStock", minimum_stock AS "minimumStock" FROM products WHERE id = ${input.productId} FOR UPDATE`
    );

    const locked = lockedRes.rows[0] as unknown as LockedProductRow | undefined;
    if (!locked) {
      throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
    }

    const previousStock = Number(locked.currentStock);
    const resultingStock =
      input.type === 'IN' ? previousStock + input.quantity : previousStock - input.quantity;

    if (resultingStock < 0) {
      throw new AppError(409, 'Insufficient stock for adjustment', 'INSUFFICIENT_STOCK', {
        currentStock: previousStock,
        requestedOut: input.quantity,
      });
    }

    if (resultingStock > MAX_PG_INT) {
      throw new AppError(400, `Resulting stock cannot exceed ${MAX_PG_INT}`, 'STOCK_OVERFLOW');
    }

    await tx
      .update(products)
      .set({
        currentStock: resultingStock,
        updatedById: userId,
        updatedAt: new Date(),
      })
      .where(eq(products.id, locked.id));

    const movementType = input.type === 'IN' ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT';

    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        productId: locked.id,
        movementType,
        quantity: input.quantity,
        previousStock,
        resultingStock,
        reason: input.reason,
        referenceId: null,
        userId,
      })
      .returning({
        id: inventoryMovements.id,
        productId: inventoryMovements.productId,
        movementType: inventoryMovements.movementType,
        quantity: inventoryMovements.quantity,
        previousStock: inventoryMovements.previousStock,
        resultingStock: inventoryMovements.resultingStock,
        reason: inventoryMovements.reason,
        referenceId: inventoryMovements.referenceId,
        userId: inventoryMovements.userId,
        createdAt: inventoryMovements.createdAt,
      });

    return {
      movement,
      product: {
        id: locked.id,
        name: locked.name,
        sku: locked.sku,
        currentStock: resultingStock,
        minimumStock: Number(locked.minimumStock),
        isLowStock: resultingStock <= Number(locked.minimumStock),
      },
    };
  });
}

export async function listMovements(query: MovementQueryInput) {
  const conditions = [];

  if (query.productId) {
    conditions.push(eq(inventoryMovements.productId, query.productId));
  }
  if (query.movementType) {
    conditions.push(eq(inventoryMovements.movementType, query.movementType));
  }
  if (query.userId) {
    conditions.push(eq(inventoryMovements.userId, query.userId));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.limit;

  const [items, totalResult] = await Promise.all([
    db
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
      .where(whereClause)
      .orderBy(desc(inventoryMovements.sequence))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(inventoryMovements).where(whereClause),
  ]);

  const total = Number(totalResult[0]?.total ?? 0);

  return {
    items,
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}
