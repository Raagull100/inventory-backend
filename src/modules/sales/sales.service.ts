import crypto from 'node:crypto';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db';
import { inventoryMovements, products, saleItems, sales, users } from '../../db/schema';
import { AppError } from '../../middleware/errorHandler';
import {
  MAX_NUMERIC_12_2_CENTS,
  MAX_PG_INT,
  type CancelSaleInput,
  type CreateSaleInput,
  type SaleQueryInput,
} from './sales.schema';

interface LockedProductForSale {
  id: string;
  name: string;
  sku: string;
  sellingPrice: string;
  currentStock: number;
  isActive: boolean;
}

interface LockedSaleRow {
  id: string;
  saleNumber: string;
  status: 'COMPLETED' | 'CANCELLED';
  totalAmount: string;
  createdById: string;
}

export function generateSaleNumber(now = new Date()): string {
  const datePart = now.toISOString().slice(0, 10).replaceAll('-', '');
  const randomPart = crypto.randomBytes(8).toString('hex').toUpperCase();
  return `SALE-${datePart}-${randomPart}`;
}

export function mergeAndSortSaleItems(items: CreateSaleInput['items']) {
  const merged = new Map<string, number>();
  for (const item of items) {
    const normalizedId = item.productId.toLowerCase();
    const nextQty = (merged.get(normalizedId) ?? 0) + item.quantity;
    if (nextQty > MAX_PG_INT) {
      throw new AppError(
        400,
        `Combined quantity for product ${normalizedId} exceeds ${MAX_PG_INT}`,
        'QUANTITY_OVERFLOW'
      );
    }
    merged.set(normalizedId, nextQty);
  }

  return Array.from(merged.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
}

function toCents(decimalStr: string): number {
  const [whole, frac = ''] = decimalStr.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
}

function centsToDecimalString(cents: number): string {
  const whole = Math.floor(cents / 100);
  const rem = cents % 100;
  return `${whole}.${rem.toString().padStart(2, '0')}`;
}

export async function createSale(input: CreateSaleInput, userId: string) {
  const normalizedItems = mergeAndSortSaleItems(input.items);
  const sortedIds = normalizedItems.map((i) => i.productId);

  return db.transaction(async (tx) => {
    const lockedRes = await tx.execute(
      sql`SELECT id, name, sku, selling_price AS "sellingPrice", current_stock AS "currentStock", is_active AS "isActive" FROM products WHERE id IN (${sql.join(
        sortedIds.map((id) => sql`${id}::uuid`),
        sql`, `
      )}) ORDER BY id FOR UPDATE`
    );

    const lockedRows = lockedRes.rows as unknown as LockedProductForSale[];
    const productMap = new Map(lockedRows.map((p) => [p.id, p]));

    const computedLines: Array<{
      productId: string;
      productName: string;
      productSku: string;
      quantity: number;
      previousStock: number;
      resultingStock: number;
      unitPrice: string;
      lineTotal: string;
    }> = [];

    let totalCents = 0;

    for (const item of normalizedItems) {
      const product = productMap.get(item.productId);
      if (!product) {
        throw new AppError(404, `Product ${item.productId} not found`, 'PRODUCT_NOT_FOUND');
      }
      if (!product.isActive) {
        throw new AppError(
          409,
          `Product "${product.name}" (${product.sku}) is inactive and cannot be sold`,
          'PRODUCT_INACTIVE'
        );
      }

      const previousStock = Number(product.currentStock);
      if (previousStock < item.quantity) {
        throw new AppError(
          409,
          `Insufficient stock for "${product.name}" (${product.sku})`,
          'INSUFFICIENT_STOCK',
          {
            productId: product.id,
            available: previousStock,
            requested: item.quantity,
          }
        );
      }

      const unitCents = toCents(String(product.sellingPrice));
      const lineCents = unitCents * item.quantity;
      if (!Number.isSafeInteger(lineCents) || lineCents > MAX_NUMERIC_12_2_CENTS) {
        throw new AppError(400, 'Sale line total exceeds maximum allowed amount', 'SALE_TOTAL_OVERFLOW');
      }

      totalCents += lineCents;
      if (!Number.isSafeInteger(totalCents) || totalCents > MAX_NUMERIC_12_2_CENTS) {
        throw new AppError(400, 'Sale total exceeds maximum allowed amount', 'SALE_TOTAL_OVERFLOW');
      }

      computedLines.push({
        productId: product.id,
        productName: product.name,
        productSku: product.sku,
        quantity: item.quantity,
        previousStock,
        resultingStock: previousStock - item.quantity,
        unitPrice: centsToDecimalString(unitCents),
        lineTotal: centsToDecimalString(lineCents),
      });
    }

    const saleNumber = generateSaleNumber();
    const totalAmount = centsToDecimalString(totalCents);

    const [createdSale] = await tx
      .insert(sales)
      .values({
        saleNumber,
        status: 'COMPLETED',
        totalAmount,
        createdById: userId,
      })
      .returning();

    const insertedItems = await tx
      .insert(saleItems)
      .values(
        computedLines.map((line) => ({
          saleId: createdSale.id,
          productId: line.productId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          lineTotal: line.lineTotal,
        }))
      )
      .returning();

    const now = new Date();
    await Promise.all(
      computedLines.map((line) =>
        tx
          .update(products)
          .set({
            currentStock: line.resultingStock,
            updatedById: userId,
            updatedAt: now,
          })
          .where(eq(products.id, line.productId))
      )
    );

    await tx.insert(inventoryMovements).values(
      computedLines.map((line) => ({
        productId: line.productId,
        movementType: 'SALE' as const,
        quantity: line.quantity,
        previousStock: line.previousStock,
        resultingStock: line.resultingStock,
        reason: `Sale ${saleNumber}`,
        referenceId: createdSale.id,
        userId,
      }))
    );

    const lineByProductId = new Map(computedLines.map((line) => [line.productId, line]));

    return {
      sale: createdSale,
      items: insertedItems.map((si) => {
        const line = lineByProductId.get(si.productId);
        return {
          ...si,
          productName: line?.productName ?? null,
          productSku: line?.productSku ?? null,
        };
      }),
    };
  });
}

export async function cancelSale(saleId: string, input: CancelSaleInput, userId: string) {
  return db.transaction(async (tx) => {
    const lockedSaleRes = await tx.execute(
      sql`SELECT id, sale_number AS "saleNumber", status, total_amount AS "totalAmount", created_by_id AS "createdById" FROM sales WHERE id = ${saleId} FOR UPDATE`
    );

    const sale = lockedSaleRes.rows[0] as unknown as LockedSaleRow | undefined;
    if (!sale) {
      throw new AppError(404, 'Sale not found', 'SALE_NOT_FOUND');
    }

    if (sale.status === 'CANCELLED') {
      throw new AppError(409, 'Sale has already been cancelled', 'SALE_ALREADY_CANCELLED');
    }

    const items = await tx
      .select({
        id: saleItems.id,
        productId: saleItems.productId,
        quantity: saleItems.quantity,
      })
      .from(saleItems)
      .where(eq(saleItems.saleId, sale.id));

    const sortedProductIds = items.map((i) => i.productId).sort((a, b) => a.localeCompare(b));

    const lockedProductsRes = await tx.execute(
      sql`SELECT id, current_stock AS "currentStock" FROM products WHERE id IN (${sql.join(
        sortedProductIds.map((id) => sql`${id}::uuid`),
        sql`, `
      )}) ORDER BY id FOR UPDATE`
    );

    const stockByProduct = new Map(
      (lockedProductsRes.rows as unknown as Array<{ id: string; currentStock: number }>).map((p) => [
        p.id,
        Number(p.currentStock),
      ])
    );

    const now = new Date();
    const cancelReason = input.reason ?? 'Sale cancelled by Admin';

    const [updatedSale] = await tx
      .update(sales)
      .set({
        status: 'CANCELLED',
        cancelledById: userId,
        cancelReason,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(sales.id, sale.id))
      .returning();

    const movementValues: Array<{
      productId: string;
      movementType: 'SALE_CANCEL';
      quantity: number;
      previousStock: number;
      resultingStock: number;
      reason: string;
      referenceId: string;
      userId: string;
    }> = [];
    const productUpdates: Array<{ productId: string; resultingStock: number }> = [];

    for (const item of items) {
      const previousStock = stockByProduct.get(item.productId) ?? 0;
      const resultingStock = previousStock + item.quantity;
      if (resultingStock > MAX_PG_INT) {
        throw new AppError(400, `Restored stock cannot exceed ${MAX_PG_INT}`, 'STOCK_OVERFLOW');
      }

      productUpdates.push({ productId: item.productId, resultingStock });
      movementValues.push({
        productId: item.productId,
        movementType: 'SALE_CANCEL',
        quantity: item.quantity,
        previousStock,
        resultingStock,
        reason: `Cancel ${sale.saleNumber}: ${cancelReason}`,
        referenceId: sale.id,
        userId,
      });
    }

    await Promise.all(
      productUpdates.map((u) =>
        tx
          .update(products)
          .set({
            currentStock: u.resultingStock,
            updatedById: userId,
            updatedAt: now,
          })
          .where(eq(products.id, u.productId))
      )
    );

    if (movementValues.length > 0) {
      await tx.insert(inventoryMovements).values(movementValues);
    }

    return { sale: updatedSale };
  });
}

export async function listSales(query: SaleQueryInput) {
  const conditions = [];
  if (query.status) {
    conditions.push(eq(sales.status, query.status));
  }
  if (query.createdById) {
    conditions.push(eq(sales.createdById, query.createdById));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.limit;

  const [rows, totalResult] = await Promise.all([
    db
      .select({
        id: sales.id,
        saleNumber: sales.saleNumber,
        status: sales.status,
        totalAmount: sales.totalAmount,
        createdById: sales.createdById,
        createdByName: users.name,
        cancelledById: sales.cancelledById,
        cancelReason: sales.cancelReason,
        cancelledAt: sales.cancelledAt,
        createdAt: sales.createdAt,
      })
      .from(sales)
      .leftJoin(users, eq(sales.createdById, users.id))
      .where(whereClause)
      .orderBy(desc(sales.createdAt), desc(sales.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(sales).where(whereClause),
  ]);

  const saleIds = rows.map((r) => r.id);
  const itemCountsMap = new Map<string, number>();

  if (saleIds.length > 0) {
    const counts = await db
      .select({
        saleId: saleItems.saleId,
        itemCount: count(),
      })
      .from(saleItems)
      .where(inArray(saleItems.saleId, saleIds))
      .groupBy(saleItems.saleId);

    for (const c of counts) {
      itemCountsMap.set(c.saleId, Number(c.itemCount));
    }
  }

  const total = Number(totalResult[0]?.total ?? 0);

  return {
    items: rows.map((r) => ({
      ...r,
      itemCount: itemCountsMap.get(r.id) ?? 0,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getSaleById(id: string) {
  const [sale] = await db
    .select({
      id: sales.id,
      saleNumber: sales.saleNumber,
      status: sales.status,
      totalAmount: sales.totalAmount,
      createdById: sales.createdById,
      createdByName: users.name,
      cancelledById: sales.cancelledById,
      cancelReason: sales.cancelReason,
      cancelledAt: sales.cancelledAt,
      createdAt: sales.createdAt,
      updatedAt: sales.updatedAt,
    })
    .from(sales)
    .leftJoin(users, eq(sales.createdById, users.id))
    .where(eq(sales.id, id))
    .limit(1);

  if (!sale) {
    throw new AppError(404, 'Sale not found', 'SALE_NOT_FOUND');
  }

  const items = await db
    .select({
      id: saleItems.id,
      productId: saleItems.productId,
      productName: products.name,
      productSku: products.sku,
      quantity: saleItems.quantity,
      unitPrice: saleItems.unitPrice,
      lineTotal: saleItems.lineTotal,
    })
    .from(saleItems)
    .leftJoin(products, eq(saleItems.productId, products.id))
    .where(eq(saleItems.saleId, id));

  return {
    sale,
    items,
  };
}
