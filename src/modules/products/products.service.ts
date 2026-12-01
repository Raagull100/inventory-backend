import { and, count, desc, eq, ilike, lte, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { categories, inventoryMovements, products, users } from '../../db/schema';
import { AppError } from '../../middleware/errorHandler';
import type { CreateProductInput, ProductQueryInput, UpdateProductInput } from './products.schema';

export interface ProductDto {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  categoryId: string;
  categoryName: string | null;
  sellingPrice: string;
  currentStock: number;
  minimumStock: number;
  isActive: boolean;
  isLowStock: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toProductDto(row: {
  id: string;
  name: string;
  sku: string;
  description: string | null;
  categoryId: string;
  categoryName: string | null;
  sellingPrice: string;
  currentStock: number;
  minimumStock: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}): ProductDto {
  return {
    ...row,
    isLowStock: row.currentStock <= row.minimumStock,
  };
}

export async function listProducts(query: ProductQueryInput) {
  const conditions = [];

  if (query.q) {
    const pattern = `%${query.q}%`;
    conditions.push(or(ilike(products.name, pattern), ilike(products.sku, pattern)));
  }

  if (query.categoryId) {
    conditions.push(eq(products.categoryId, query.categoryId));
  }

  if (query.isActive !== undefined) {
    conditions.push(eq(products.isActive, query.isActive));
  }

  if (query.lowStockOnly === true) {
    conditions.push(lte(products.currentStock, products.minimumStock));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.limit;

  const [rows, totalResult] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        description: products.description,
        categoryId: products.categoryId,
        categoryName: categories.name,
        sellingPrice: products.sellingPrice,
        currentStock: products.currentStock,
        minimumStock: products.minimumStock,
        isActive: products.isActive,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
      })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(whereClause)
      .orderBy(desc(products.createdAt), desc(products.id))
      .limit(query.limit)
      .offset(offset),
    db.select({ total: count() }).from(products).where(whereClause),
  ]);

  const total = Number(totalResult[0]?.total ?? 0);

  return {
    items: rows.map(toProductDto),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  };
}

export async function getProductById(id: string) {
  const [row] = await db
    .select({
      id: products.id,
      name: products.name,
      sku: products.sku,
      description: products.description,
      categoryId: products.categoryId,
      categoryName: categories.name,
      sellingPrice: products.sellingPrice,
      currentStock: products.currentStock,
      minimumStock: products.minimumStock,
      isActive: products.isActive,
      createdAt: products.createdAt,
      updatedAt: products.updatedAt,
    })
    .from(products)
    .leftJoin(categories, eq(products.categoryId, categories.id))
    .where(eq(products.id, id))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
  }

  const recentMovements = await db
    .select({
      id: inventoryMovements.id,
      movementType: inventoryMovements.movementType,
      quantity: inventoryMovements.quantity,
      previousStock: inventoryMovements.previousStock,
      resultingStock: inventoryMovements.resultingStock,
      reason: inventoryMovements.reason,
      referenceId: inventoryMovements.referenceId,
      userName: users.name,
      createdAt: inventoryMovements.createdAt,
    })
    .from(inventoryMovements)
    .leftJoin(users, eq(inventoryMovements.userId, users.id))
    .where(eq(inventoryMovements.productId, id))
    .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.sequence))
    .limit(10);

  return {
    product: toProductDto(row),
    recentMovements,
  };
}

async function assertCategoryExists(categoryId: string): Promise<string> {
  const [cat] = await db
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(eq(categories.id, categoryId))
    .limit(1);

  if (!cat) {
    throw new AppError(404, 'Category not found', 'CATEGORY_NOT_FOUND');
  }
  return cat.name;
}

export async function createProduct(input: CreateProductInput, userId: string): Promise<ProductDto> {
  const categoryName = await assertCategoryExists(input.categoryId);

  const [existingSku] = await db
    .select({ id: products.id })
    .from(products)
    .where(sql`lower(${products.sku}) = lower(${input.sku})`)
    .limit(1);

  if (existingSku) {
    throw new AppError(409, `Product with SKU "${input.sku}" already exists`, 'DUPLICATE_SKU');
  }

  const [created] = await db
    .insert(products)
    .values({
      name: input.name,
      sku: input.sku,
      description: input.description ?? null,
      categoryId: input.categoryId,
      sellingPrice: input.sellingPrice.toFixed(2),
      currentStock: 0,
      minimumStock: input.minimumStock,
      isActive: input.isActive,
      updatedById: userId,
    })
    .returning();

  return toProductDto({ ...created, categoryName });
}

export async function updateProduct(
  id: string,
  input: UpdateProductInput,
  userId: string
): Promise<ProductDto> {
  const [existing] = await db.select().from(products).where(eq(products.id, id)).limit(1);

  if (!existing) {
    throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
  }

  const targetCategoryId = input.categoryId ?? existing.categoryId;
  const categoryName = await assertCategoryExists(targetCategoryId);

  if (input.sku && input.sku.toLowerCase() !== existing.sku.toLowerCase()) {
    const [duplicateSku] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(sql`lower(${products.sku}) = lower(${input.sku})`, ne(products.id, id)))
      .limit(1);

    if (duplicateSku) {
      throw new AppError(409, `Product with SKU "${input.sku}" already exists`, 'DUPLICATE_SKU');
    }
  }

  const [updated] = await db
    .update(products)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.sku !== undefined ? { sku: input.sku } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.sellingPrice !== undefined ? { sellingPrice: input.sellingPrice.toFixed(2) } : {}),
      ...(input.minimumStock !== undefined ? { minimumStock: input.minimumStock } : {}),
      updatedById: userId,
      updatedAt: new Date(),
    })
    .where(eq(products.id, id))
    .returning();

  return toProductDto({ ...updated, categoryName });
}

export async function updateProductStatus(
  id: string,
  isActive: boolean,
  userId: string
): Promise<ProductDto> {
  const [existing] = await db.select().from(products).where(eq(products.id, id)).limit(1);

  if (!existing) {
    throw new AppError(404, 'Product not found', 'PRODUCT_NOT_FOUND');
  }

  const [updated] = await db
    .update(products)
    .set({
      isActive,
      updatedById: userId,
      updatedAt: new Date(),
    })
    .where(eq(products.id, id))
    .returning();

  const [cat] = await db
    .select({ name: categories.name })
    .from(categories)
    .where(eq(categories.id, updated.categoryId))
    .limit(1);

  return toProductDto({ ...updated, categoryName: cat?.name ?? null });
}
