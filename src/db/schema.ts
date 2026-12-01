import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const userRoleEnum = pgEnum('user_role', ['ADMIN', 'STAFF']);

export const movementTypeEnum = pgEnum('movement_type', [
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'SALE',
  'SALE_CANCEL',
]);

export const saleStatusEnum = pgEnum('sale_status', ['COMPLETED', 'CANCELLED']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  role: userRoleEnum('role').notNull().default('STAFF'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const categories = pgTable('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull().unique(),
  description: text('description'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 160 }).notNull(),
    sku: varchar('sku', { length: 64 }).notNull(),
    description: text('description'),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    sellingPrice: numeric('selling_price', { precision: 12, scale: 2 }).notNull(),
    currentStock: integer('current_stock').notNull().default(0),
    minimumStock: integer('minimum_stock').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    updatedById: uuid('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_products_sku_lower').on(sql`lower(${table.sku})`),
    index('idx_products_category_id').on(table.categoryId),
    check('chk_products_selling_price_non_neg', sql`${table.sellingPrice} >= 0`),
    check('chk_products_current_stock_non_neg', sql`${table.currentStock} >= 0`),
    check('chk_products_minimum_stock_non_neg', sql`${table.minimumStock} >= 0`),
  ]
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    movementType: movementTypeEnum('movement_type').notNull(),
    quantity: integer('quantity').notNull(),
    previousStock: integer('previous_stock').notNull(),
    resultingStock: integer('resulting_stock').notNull(),
    reason: text('reason').notNull(),
    referenceId: uuid('reference_id'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sequence: bigserial('sequence', { mode: 'number' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_movements_product_created').on(table.productId, table.createdAt),
    index('idx_movements_type_created').on(table.movementType, table.createdAt),
    check('chk_movements_quantity_pos', sql`${table.quantity} > 0`),
    check('chk_movements_previous_stock_non_neg', sql`${table.previousStock} >= 0`),
    check('chk_movements_resulting_stock_non_neg', sql`${table.resultingStock} >= 0`),
    check(
      'chk_movements_stock_arithmetic',
      sql`((${table.movementType} IN ('ADJUSTMENT_IN', 'SALE_CANCEL') AND ${table.resultingStock} = ${table.previousStock} + ${table.quantity}) OR (${table.movementType} IN ('ADJUSTMENT_OUT', 'SALE') AND ${table.resultingStock} = ${table.previousStock} - ${table.quantity}))`
    ),
  ]
);

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    saleNumber: varchar('sale_number', { length: 32 }).notNull().unique(),
    status: saleStatusEnum('status').notNull().default('COMPLETED'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    createdById: uuid('created_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cancelledById: uuid('cancelled_by_id').references(() => users.id, { onDelete: 'restrict' }),
    cancelReason: text('cancel_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_sales_status_created').on(table.status, table.createdAt),
    index('idx_sales_created_by').on(table.createdById),
    check('chk_sales_total_amount_non_neg', sql`${table.totalAmount} >= 0`),
  ]
);

export const saleItems = pgTable(
  'sale_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    uniqueIndex('uq_sale_items_sale_product').on(table.saleId, table.productId),
    index('idx_sale_items_product_id').on(table.productId),
    check('chk_sale_items_quantity_pos', sql`${table.quantity} > 0`),
    check('chk_sale_items_unit_price_non_neg', sql`${table.unitPrice} >= 0`),
    check('chk_sale_items_line_total_non_neg', sql`${table.lineTotal} >= 0`),
  ]
);
