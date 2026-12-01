import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../../src/app';
import { env } from '../../../src/config/env';
import { db } from '../../../src/db';
import { categories, inventoryMovements, products } from '../../../src/db/schema';
import { MAX_PG_INT } from '../../../src/modules/products/products.schema';
import { closeTestDb, resetAndSeedAuthUsers, seedTestCategories } from '../../helpers/testDb';

describe('Categories & Products integration (real PostgreSQL)', () => {
  let adminToken: string;
  let staffToken: string;
  let adminId: string;
  let electronicsId: string;
  let peripheralsId: string;

  beforeEach(async () => {
    const seededUsers = await resetAndSeedAuthUsers();
    adminId = seededUsers.admin.id;
    const cats = await seedTestCategories();
    electronicsId = cats.find((c) => c.name === 'Electronics')!.id;
    peripheralsId = cats.find((c) => c.name === 'Peripherals')!.id;

    const adminLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'Admin@123' });
    adminToken = adminLogin.body.token;

    const staffLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });
    staffToken = staffLogin.body.token;
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('GET /categories returns seeded categories for Admin/Staff, handles empty list, and rejects invalid tokens', async () => {
    const unauth = await request(app).get('/categories');
    expect(unauth.status).toBe(401);

    const invalidTok = await request(app)
      .get('/categories')
      .set('Authorization', 'Bearer bad.jwt.token');
    expect(invalidTok.status).toBe(401);

    const expiredTok = jwt.sign(
      { sub: adminId, email: 'admin@inventory.local', role: 'ADMIN' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    expect(
      (await request(app).get('/categories').set('Authorization', `Bearer ${expiredTok}`)).status
    ).toBe(401);

    const staffRes = await request(app)
      .get('/categories')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffRes.status).toBe(200);
    expect(staffRes.body.categories).toHaveLength(2);
    expect(staffRes.body.categories[0]).toMatchObject({
      name: 'Electronics',
      description: 'Devices',
    });
    expect(staffRes.body.categories[0].id).toBeTypeOf('string');
    expect(staffRes.body.categories[0].createdAt).toBeTypeOf('string');
    expect(staffRes.body.categories[1].name).toBe('Peripherals');

    const adminRes = await request(app)
      .get('/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.categories).toHaveLength(2);

    // Empty category list
    await db.delete(categories);
    const emptyRes = await request(app)
      .get('/categories')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.categories).toEqual([]);
  });

  it('POST /products creates product with currentStock = 0 for ADMIN and blocks STAFF with 403', async () => {
    const staffRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        name: 'USB Hub',
        sku: 'ELEC-001',
        categoryId: electronicsId,
        sellingPrice: 25.5,
      });
    expect(staffRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'USB Hub',
        sku: 'ELEC-001',
        description: '4-port hub',
        categoryId: electronicsId,
        sellingPrice: 25.5,
        minimumStock: 3,
      });

    expect(adminRes.status).toBe(201);
    expect(adminRes.body.product).toMatchObject({
      name: 'USB Hub',
      sku: 'ELEC-001',
      currentStock: 0,
      minimumStock: 3,
      isActive: true,
      isLowStock: true,
      categoryName: 'Electronics',
    });
  });

  it('POST /products rejects duplicate SKU (409), negative price (400), and direct currentStock (400)', async () => {
    await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'USB Hub',
        sku: 'ELEC-001',
        categoryId: electronicsId,
        sellingPrice: 25,
      });

    const dupRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Another Hub',
        sku: 'ELEC-001',
        categoryId: electronicsId,
        sellingPrice: 30,
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_SKU');

    const caseInsensitiveDupRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Lowercase Hub',
        sku: 'elec-001',
        categoryId: electronicsId,
        sellingPrice: 30,
      });
    expect(caseInsensitiveDupRes.status).toBe(409);
    expect(caseInsensitiveDupRes.body.error.code).toBe('DUPLICATE_SKU');

    const negPriceRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Bad Price',
        sku: 'ELEC-002',
        categoryId: electronicsId,
        sellingPrice: -10,
      });
    expect(negPriceRes.status).toBe(400);

    const directStockRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Cheat Stock',
        sku: 'ELEC-003',
        categoryId: electronicsId,
        sellingPrice: 10,
        currentStock: 100,
      });
    expect(directStockRes.status).toBe(400);

    const precisionRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Three Decimals',
        sku: 'ELEC-004',
        categoryId: electronicsId,
        sellingPrice: 10.999,
      });
    expect(precisionRes.status).toBe(400);

    const nullPriceRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Null Price',
        sku: 'ELEC-005',
        categoryId: electronicsId,
        sellingPrice: null,
      });
    expect(nullPriceRes.status).toBe(400);
  });

  it('PUT /products/:id updates metadata/price, rejects direct currentStock, and blocks STAFF', async () => {
    const createRes = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Mouse',
        sku: 'PERI-001',
        categoryId: peripheralsId,
        sellingPrice: 20,
      });
    const productId = createRes.body.product.id;

    const staffPut = await request(app)
      .put(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ sellingPrice: 22 });
    expect(staffPut.status).toBe(403);

    const stockEditPut = await request(app)
      .put(`/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ currentStock: 50 });
    expect(stockEditPut.status).toBe(400);

    const validPut = await request(app)
      .put(`/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Pro Mouse', sellingPrice: 29.99, minimumStock: 5 });
    expect(validPut.status).toBe(200);
    expect(validPut.body.product).toMatchObject({
      name: 'Pro Mouse',
      sellingPrice: '29.99',
      minimumStock: 5,
      currentStock: 0,
    });
  });

  it('PATCH /products/:id/status toggles active status (ADMIN only) and GET /products filters accurately', async () => {
    const p1 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Wireless Mouse', sku: 'PERI-101', categoryId: peripheralsId, sellingPrice: 25, minimumStock: 2 });

    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'USB-C Hub', sku: 'ELEC-102', categoryId: electronicsId, sellingPrice: 45, minimumStock: 2 });

    const p1Id = p1.body.product.id;
    const p2Id = p2.body.product.id;

    // Give p2 stock above minimumStock with a matching ledger entry so lowStockOnly=true must exclude it
    await db.transaction(async (tx) => {
      await tx.update(products).set({ currentStock: 10 }).where(eq(products.id, p2Id));
      await tx.insert(inventoryMovements).values({
        productId: p2Id,
        movementType: 'ADJUSTMENT_IN',
        quantity: 10,
        previousStock: 0,
        resultingStock: 10,
        reason: 'Test setup stock',
        userId: adminId,
      });
    });

    const staffStatus = await request(app)
      .patch(`/products/${p1Id}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ isActive: false });
    expect(staffStatus.status).toBe(403);

    const deactivate = await request(app)
      .patch(`/products/${p1Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivate.status).toBe(200);
    expect(deactivate.body.product.isActive).toBe(false);

    const activeList = await request(app)
      .get('/products?isActive=true')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(activeList.status).toBe(200);
    expect(activeList.body.items).toHaveLength(1);
    expect(activeList.body.items[0].sku).toBe('ELEC-102');

    const searchRes = await request(app)
      .get('/products?q=mouse')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(searchRes.body.items).toHaveLength(1);
    expect(searchRes.body.items[0].id).toBe(p1Id);

    const lowStockOnlyRes = await request(app)
      .get('/products?lowStockOnly=true')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(lowStockOnlyRes.status).toBe(200);
    expect(lowStockOnlyRes.body.items).toHaveLength(1);
    expect(lowStockOnlyRes.body.items[0].id).toBe(p1Id);

    const lowStockFalseRes = await request(app)
      .get('/products?lowStockOnly=false')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(lowStockFalseRes.status).toBe(200);
    expect(lowStockFalseRes.body.items).toHaveLength(2);

    const detailRes = await request(app)
      .get(`/products/${p1Id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.product.id).toBe(p1Id);
    expect(detailRes.body.recentMovements).toEqual([]);

    const unknownRouteRes = await request(app).get('/produts');
    expect(unknownRouteRes.status).toBe(404);
    expect(unknownRouteRes.body.error.code).toBe('NOT_FOUND');
  });

  it('filters by categoryId combined with search/isActive, searches SKU case-insensitively, and handles empty matches', async () => {
    await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Wireless Mouse', sku: 'PERI-MS-01', categoryId: peripheralsId, sellingPrice: 25 });

    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Wired Mouse', sku: 'PERI-MS-02', categoryId: peripheralsId, sellingPrice: 15 });

    await request(app)
      .patch(`/products/${p2.body.product.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'USB-C Hub', sku: 'ELEC-HB-01', categoryId: electronicsId, sellingPrice: 45 });

    // Category + search + isActive combined
    const combined = await request(app)
      .get(`/products?categoryId=${peripheralsId}&q=mouse&isActive=true`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(combined.status).toBe(200);
    expect(combined.body.items).toHaveLength(1);
    expect(combined.body.items[0].sku).toBe('PERI-MS-01');

    // isActive=false filter
    const inactiveOnly = await request(app)
      .get('/products?isActive=false')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(inactiveOnly.status).toBe(200);
    expect(inactiveOnly.body.items).toHaveLength(1);
    expect(inactiveOnly.body.items[0].isActive).toBe(false);

    // Case-insensitive SKU search
    const skuSearch = await request(app)
      .get('/products?q=elec-hb-01')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(skuSearch.status).toBe(200);
    expect(skuSearch.body.items).toHaveLength(1);
    expect(skuSearch.body.items[0].sku).toBe('ELEC-HB-01');

    // No matches
    const noMatch = await request(app)
      .get('/products?q=does-not-exist-xyz')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(noMatch.status).toBe(200);
    expect(noMatch.body.items).toEqual([]);
    expect(noMatch.body.pagination.total).toBe(0);
  });

  it('paginates deterministically with no duplicate or missing products across pages', async () => {
    for (let i = 1; i <= 5; i += 1) {
      await request(app)
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Item ${i}`,
          sku: `PAG-${i}`,
          categoryId: electronicsId,
          sellingPrice: 10 + i,
        });
    }

    const page1 = await request(app)
      .get('/products?page=1&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    const page2 = await request(app)
      .get('/products?page=2&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    const page3 = await request(app)
      .get('/products?page=3&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);

    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 5, totalPages: 3 });
    expect(page1.body.items).toHaveLength(2);
    expect(page2.body.items).toHaveLength(2);
    expect(page3.body.items).toHaveLength(1);

    const allIds = [
      ...page1.body.items.map((p: { id: string }) => p.id),
      ...page2.body.items.map((p: { id: string }) => p.id),
      ...page3.body.items.map((p: { id: string }) => p.id),
    ];
    expect(new Set(allIds).size).toBe(5);

    // Out-of-range page returns empty items with accurate pagination metadata
    const outOfRange = await request(app)
      .get('/products?page=99&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(outOfRange.status).toBe(200);
    expect(outOfRange.body.items).toEqual([]);
    expect(outOfRange.body.pagination).toEqual({ page: 99, limit: 2, total: 5, totalPages: 3 });

    // Clearing optional description with null on PUT /products/:id
    const withDesc = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Desc Item', sku: 'DESC-1', description: 'Initial', categoryId: electronicsId, sellingPrice: 10 });
    expect(withDesc.body.product.description).toBe('Initial');

    const clearedDesc = await request(app)
      .put(`/products/${withDesc.body.product.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: null });
    expect(clearedDesc.status).toBe(200);
    expect(clearedDesc.body.product.description).toBeNull();
  });

  it('rejects invalid query parameters and nonexistent/invalid product or category IDs', async () => {
    // Invalid query params
    expect((await request(app).get('/products?categoryId=bad-uuid').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/products?isActive=maybe').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/products?page=0').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/products?limit=101').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/products?page=abc').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);

    const missingUuid = '00000000-0000-4000-8000-000000000999';

    // Unauthenticated product read routes
    expect((await request(app).get('/products')).status).toBe(401);
    expect((await request(app).get(`/products/${missingUuid}`)).status).toBe(401);

    // Create/update with nonexistent category
    const missingCatCreate = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Ghost Cat', sku: 'GH-1', categoryId: missingUuid, sellingPrice: 10 });
    expect(missingCatCreate.status).toBe(404);

    const validProd = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Real Prod', sku: 'REAL-1', categoryId: electronicsId, sellingPrice: 10 });
    const missingCatUpdate = await request(app)
      .put(`/products/${validProd.body.product.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: missingUuid });
    expect(missingCatUpdate.status).toBe(404);

    // Get nonexistent product (404) and invalid UUID (400)
    expect((await request(app).get(`/products/${missingUuid}`).set('Authorization', `Bearer ${staffToken}`)).status).toBe(404);
    expect((await request(app).get('/products/not-a-uuid').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);

    // Update nonexistent product (404)
    const missingPut = await request(app)
      .put(`/products/${missingUuid}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Nope' });
    expect(missingPut.status).toBe(404);
  });

  it('rejects updating to a duplicate SKU (case-insensitive) and returns recent movements newest-first', async () => {
    const p1 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Item A', sku: 'SKU-AAA', categoryId: electronicsId, sellingPrice: 10 });
    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Item B', sku: 'SKU-BBB', categoryId: electronicsId, sellingPrice: 20 });

    const dupUpdate = await request(app)
      .put(`/products/${p2.body.product.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sku: 'sku-aaa' });
    expect(dupUpdate.status).toBe(409);
    expect(dupUpdate.body.error.code).toBe('DUPLICATE_SKU');

    // Insert 2 movements and update product stock atomically so fixture reflects a valid ledger
    const t1 = new Date('2026-01-01T10:00:00Z');
    const t2 = new Date('2026-01-02T10:00:00Z');
    await db.transaction(async (tx) => {
      await tx.update(products).set({ currentStock: 8 }).where(eq(products.id, p1.body.product.id));
      await tx.insert(inventoryMovements).values([
        {
          productId: p1.body.product.id,
          movementType: 'ADJUSTMENT_IN',
          quantity: 5,
          previousStock: 0,
          resultingStock: 5,
          reason: 'Older restock',
          userId: adminId,
          createdAt: t1,
        },
        {
          productId: p1.body.product.id,
          movementType: 'ADJUSTMENT_IN',
          quantity: 3,
          previousStock: 5,
          resultingStock: 8,
          reason: 'Newer restock',
          userId: adminId,
          createdAt: t2,
        },
      ]);
    });

    const detail = await request(app)
      .get(`/products/${p1.body.product.id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.recentMovements).toHaveLength(2);
    expect(detail.body.recentMovements[0].reason).toBe('Newer restock');
    expect(detail.body.recentMovements[1].reason).toBe('Older restock');
  });

  it('enforces minimumStock boundaries, rejects empty/unknown PUT bodies, rejects invalid tokens, and handles concurrent SKU creates', async () => {
    // Invalid minimumStock values via HTTP
    for (const badMin of [-1, 1.5, null, '', MAX_PG_INT + 1]) {
      const res = await request(app)
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'MinCheck',
          sku: `MIN-${String(badMin)}`,
          categoryId: electronicsId,
          sellingPrice: 10,
          minimumStock: badMin,
        });
      expect(res.status).toBe(400);
    }

    // Boundary minimumStock values (0 and MAX_PG_INT)
    const minZero = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Min0', sku: 'MIN-ZERO', categoryId: electronicsId, sellingPrice: 10, minimumStock: 0 });
    expect(minZero.status).toBe(201);

    const minMax = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'MinMax',
        sku: 'MIN-MAX',
        categoryId: electronicsId,
        sellingPrice: 10,
        minimumStock: MAX_PG_INT,
      });
    expect(minMax.status).toBe(201);

    const pid = minZero.body.product.id;

    // Empty update body & unknown fields
    expect(
      (await request(app).put(`/products/${pid}`).set('Authorization', `Bearer ${adminToken}`).send({})).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .put(`/products/${pid}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'Ok', unknownField: 123 })
      ).status
    ).toBe(400);

    // Invalid tokens on GET /products and GET /products/:id
    expect((await request(app).get('/products').set('Authorization', 'Bearer bad.token')).status).toBe(401);
    expect((await request(app).get(`/products/${pid}`).set('Authorization', 'Bearer bad.token')).status).toBe(401);

    // Concurrent POST /products with same SKU
    const [c1, c2] = await Promise.all([
      request(app)
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Race A', sku: 'RACE-SKU-1', categoryId: electronicsId, sellingPrice: 10 }),
      request(app)
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Race B', sku: 'race-sku-1', categoryId: electronicsId, sellingPrice: 10 }),
    ]);

    const statuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);
    const winner = c1.status === 201 ? c1 : c2;
    const conflict = c1.status === 409 ? c1 : c2;
    expect(conflict.body.error.code).toBe('DUPLICATE_SKU');

    const searchRace = await request(app)
      .get('/products?q=race-sku-1')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(searchRace.body.items).toHaveLength(1);
    expect(searchRace.body.items[0].id).toBe(winner.body.product.id);
    expect(searchRace.body.items[0].sku).toBe(winner.body.product.sku);
  });

  it('covers lowStockOnly equal boundary, zero/max price creation, and status reactivation/validation', async () => {
    // Zero price & max numeric(12,2) price creation
    const zeroPrice = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Freebie', sku: 'PRICE-0', categoryId: electronicsId, sellingPrice: 0, minimumStock: 5 });
    expect(zeroPrice.status).toBe(201);

    const maxPrice = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Luxury',
        sku: 'PRICE-MAX',
        categoryId: electronicsId,
        sellingPrice: 9_999_999_999.99,
        minimumStock: 5,
      });
    expect(maxPrice.status).toBe(201);

    // Equal boundary: currentStock === minimumStock (5 === 5) => lowStockOnly=true includes it
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: zeroPrice.body.product.id, type: 'IN', quantity: 5, reason: 'Exact min' });

    // Above boundary: currentStock > minimumStock (6 > 5) => excluded
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: maxPrice.body.product.id, type: 'IN', quantity: 6, reason: 'Above min' });

    const lowEqualRes = await request(app)
      .get('/products?lowStockOnly=true')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(lowEqualRes.body.items).toHaveLength(1);
    expect(lowEqualRes.body.items[0].id).toBe(zeroPrice.body.product.id);
    expect(lowEqualRes.body.items[0].isLowStock).toBe(true);

    // PATCH /products/:id/status validation, unknown ID, deactivation & reactivation
    const pid = zeroPrice.body.product.id;
    expect(
      (await request(app).patch(`/products/${pid}/status`).set('Authorization', `Bearer ${adminToken}`).send({})).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch(`/products/${pid}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isActive: false, extra: 1 })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .patch('/products/00000000-0000-4000-8000-000000000999/status')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ isActive: false })
      ).status
    ).toBe(404);

    const deactivated = await request(app)
      .patch(`/products/${pid}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(deactivated.status).toBe(200);
    expect(deactivated.body.product.isActive).toBe(false);

    const reactivated = await request(app)
      .patch(`/products/${pid}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.product.isActive).toBe(true);
  });
});
