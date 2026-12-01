import { sql } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../../src/app';
import { env } from '../../../src/config/env';
import { db } from '../../../src/db';
import { MAX_PG_INT } from '../../../src/modules/sales/sales.schema';
import { closeTestDb, resetAndSeedAuthUsers, seedTestCategories } from '../../helpers/testDb';

describe('Sales, concurrency & cancellation integration (real PostgreSQL)', () => {
  let adminToken: string;
  let staffToken: string;
  let adminId: string;
  let staffId: string;
  let electronicsId: string;
  let prodAId: string;
  let prodBId: string;

  beforeEach(async () => {
    const seededUsers = await resetAndSeedAuthUsers();
    adminId = seededUsers.admin.id;
    staffId = seededUsers.staff.id;

    const cats = await seedTestCategories();
    electronicsId = cats.find((c) => c.name === 'Electronics')!.id;

    const adminLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'Admin@123' });
    adminToken = adminLogin.body.token;

    const staffLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });
    staffToken = staffLogin.body.token;

    const pA = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Mouse', sku: 'SALE-A', categoryId: electronicsId, sellingPrice: 19.99, minimumStock: 2 });
    prodAId = pA.body.product.id;

    const pB = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Keyboard', sku: 'SALE-B', categoryId: electronicsId, sellingPrice: 49.5, minimumStock: 2 });
    prodBId = pB.body.product.id;

    // Seed stock strictly through inventory adjustments API
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: prodAId, type: 'IN', quantity: 10, reason: 'Initial stock A' });

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: prodBId, type: 'IN', quantity: 5, reason: 'Initial stock B' });
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('POST /sales creates multi-product sale, calculates server totals, deducts stock, and writes SALE movements', async () => {
    const res = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 2 }, // 2 * 19.99 = 39.98
          { productId: prodBId, quantity: 3 }, // 3 * 49.50 = 148.50
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.sale).toMatchObject({
      status: 'COMPLETED',
      totalAmount: '188.48',
      createdById: staffId,
    });
    expect(res.body.sale.saleNumber).toMatch(/^SALE-\d{8}-[A-F0-9]{16}$/);
    expect(res.body.items).toHaveLength(2);
    expect(res.body.items.map((item: { productName: string }) => item.productName).sort()).toEqual([
      'Keyboard',
      'Mouse',
    ]);

    const [pADetail, pBDetail, movements] = await Promise.all([
      request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${staffToken}`),
      request(app).get(`/products/${prodBId}`).set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/inventory/movements?movementType=SALE').set('Authorization', `Bearer ${staffToken}`),
    ]);

    expect(pADetail.body.product.currentStock).toBe(8);
    expect(pBDetail.body.product.currentStock).toBe(2);
    expect(movements.body.items).toHaveLength(2);
    expect(movements.body.items.every((m: { referenceId: string }) => m.referenceId === res.body.sale.id)).toBe(true);

    // GET /sales/:id returns full sale totals & line item details
    const detailRes = await request(app)
      .get(`/sales/${res.body.sale.id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.sale.totalAmount).toBe('188.48');
    expect(detailRes.body.items).toHaveLength(2);
    const itemA = detailRes.body.items.find((i: { productId: string }) => i.productId === prodAId);
    expect(itemA).toMatchObject({
      productName: 'Mouse',
      productSku: 'SALE-A',
      quantity: 2,
      unitPrice: '19.99',
      lineTotal: '39.98',
    });
  });

  it('POST /sales rejects unauthenticated, empty items, invalid/unknown productId, and top-level totalAmount', async () => {
    expect((await request(app).post('/sales').send({ items: [{ productId: prodAId, quantity: 1 }] })).status).toBe(401);
    expect((await request(app).post('/sales').set('Authorization', `Bearer ${staffToken}`).send({ items: [] })).status).toBe(400);
    expect(
      (
        await request(app)
          .post('/sales')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ items: [{ productId: 'bad-uuid', quantity: 1 }] })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/sales')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ items: [{ productId: '00000000-0000-4000-8000-000000000999', quantity: 1 }] })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/sales')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ items: [{ productId: prodAId, quantity: 1 }], totalAmount: 0.01 })
      ).status
    ).toBe(400);
  });

  it('merges duplicate productIds, rejects client totals, and guards against quantity/total overflow', async () => {
    // Client-supplied unitPrice/totalAmount rejected
    const spoofed = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: prodAId, quantity: 1, unitPrice: 0.01 }] });
    expect(spoofed.status).toBe(400);

    // Uppercase UUIDs normalize cleanly and still match PostgreSQL's canonical UUID
    const upperRes = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [{ productId: prodAId.toUpperCase(), quantity: 1 }],
      });
    expect(upperRes.status).toBe(201);

    // Merged duplicate productId quantities (remaining 9 units of prodA)
    const mergedRes = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 2 },
          { productId: prodAId.toUpperCase(), quantity: 3 },
        ],
      });
    expect(mergedRes.status).toBe(201);
    expect(mergedRes.body.sale.totalAmount).toBe('99.95');
    expect(mergedRes.body.items).toHaveLength(1);
    expect(mergedRes.body.items[0].quantity).toBe(5);

    // Combined duplicate quantity exceeding MAX_PG_INT rejected before stock check
    const qtyOverflow = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: MAX_PG_INT },
          { productId: prodAId, quantity: 1 },
        ],
      });
    expect(qtyOverflow.status).toBe(400);
    expect(qtyOverflow.body.error.code).toBe('QUANTITY_OVERFLOW');

    // Sale total exceeding numeric(12,2) max rejected
    const expensive = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Yacht', sku: 'EXP-1', categoryId: electronicsId, sellingPrice: 9_999_999_999.99 });
    const expId = expensive.body.product.id;

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: expId, type: 'IN', quantity: 2, reason: 'Stock expensive' });

    const totalOverflow = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ productId: expId, quantity: 2 }] });
    expect(totalOverflow.status).toBe(400);
    expect(totalOverflow.body.error.code).toBe('SALE_TOTAL_OVERFLOW');
  });

  it('blocks inactive products (409) and insufficient stock (409) without partial updates', async () => {
    await request(app)
      .patch(`/products/${prodBId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    const inactiveSale = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 2 },
          { productId: prodBId, quantity: 1 },
        ],
      });
    expect(inactiveSale.status).toBe(409);
    expect(inactiveSale.body.error.code).toBe('PRODUCT_INACTIVE');

    // Reactivate B and test insufficient stock on B while A has enough
    await request(app)
      .patch(`/products/${prodBId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true });

    const insufficientSale = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 2 },
          { productId: prodBId, quantity: 99 },
        ],
      });
    expect(insufficientSale.status).toBe(409);
    expect(insufficientSale.body.error.code).toBe('INSUFFICIENT_STOCK');

    // Neither A nor B was deducted and no sales exist
    const pADetail = await request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${staffToken}`);
    const salesList = await request(app).get('/sales').set('Authorization', `Bearer ${staffToken}`);
    expect(pADetail.body.product.currentStock).toBe(10);
    expect(salesList.body.items).toEqual([]);
  });

  it('rolls back sales, sale_items, stock updates, and movements when a DB write fails mid-transaction', async () => {
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_sale_movement_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Simulated ledger write failure during sale';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_sale_movement_insert
      BEFORE INSERT ON inventory_movements
      FOR EACH ROW EXECUTE FUNCTION fail_sale_movement_insert();
    `);

    try {
      const failedSale = await request(app)
        .post('/sales')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          items: [
            { productId: prodAId, quantity: 3 },
            { productId: prodBId, quantity: 2 },
          ],
        });
      expect(failedSale.status).toBe(500);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_sale_movement_insert ON inventory_movements`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_sale_movement_insert`);
    }

    const [pA, pB, salesList, saleItemsCount, movements] = await Promise.all([
      request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${staffToken}`),
      request(app).get(`/products/${prodBId}`).set('Authorization', `Bearer ${staffToken}`),
      request(app).get('/sales').set('Authorization', `Bearer ${staffToken}`),
      db.execute(sql`SELECT count(*)::int AS cnt FROM sale_items`),
      request(app).get('/inventory/movements?movementType=SALE').set('Authorization', `Bearer ${staffToken}`),
    ]);

    expect(pA.body.product.currentStock).toBe(10);
    expect(pB.body.product.currentStock).toBe(5);
    expect(salesList.body.items).toEqual([]);
    expect(Number((saleItemsCount.rows[0] as { cnt: number }).cnt)).toBe(0);
    expect(movements.body.items).toEqual([]);
  });

  it('prevents concurrent overselling (Promise.all race) and avoids AB/BA deadlocks', async () => {
    // 5 units of prodB available; two simultaneous sales each request 4 units
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/sales')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ items: [{ productId: prodBId, quantity: 4 }] }),
      request(app)
        .post('/sales')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ items: [{ productId: prodBId, quantity: 4 }] }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const pB = await request(app).get(`/products/${prodBId}`).set('Authorization', `Bearer ${staffToken}`);
    expect(pB.body.product.currentStock).toBe(1);

    const saleMovements = await request(app)
      .get(`/inventory/movements?productId=${prodBId}&movementType=SALE`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(saleMovements.body.items).toHaveLength(1);

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: prodBId, type: 'IN', quantity: 5, reason: 'Restock B for deadlock test' });

    // Concurrent AB vs BA multi-item sales both succeed without deadlock
    const [ab, ba] = await Promise.all([
      request(app)
        .post('/sales')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          items: [
            { productId: prodAId, quantity: 1 },
            { productId: prodBId, quantity: 1 },
          ],
        }),
      request(app)
        .post('/sales')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          items: [
            { productId: prodBId, quantity: 1 },
            { productId: prodAId, quantity: 1 },
          ],
        }),
    ]);
    expect(ab.status).toBe(201);
    expect(ba.status).toBe(201);
  });

  it('ADMIN-only cancellation restores stock, records SALE_CANCEL movements, and rejects repeated/concurrent cancels', async () => {
    const createRes = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        items: [
          { productId: prodAId, quantity: 4 },
          { productId: prodBId, quantity: 2 },
        ],
      });
    const saleId = createRes.body.sale.id;

    // STAFF blocked from cancelling
    const staffCancel = await request(app)
      .post(`/sales/${saleId}/cancel`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ reason: 'Staff attempt' });
    expect(staffCancel.status).toBe(403);

    // Concurrent double-cancel by ADMIN: exactly 1 succeeds (200) and 1 fails (409)
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/sales/${saleId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Customer return' }),
      request(app)
        .post(`/sales/${saleId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Duplicate click' }),
    ]);

    const cancelStatuses = [c1.status, c2.status].sort((a, b) => a - b);
    expect(cancelStatuses).toEqual([200, 409]);

    const repeatCancel = await request(app)
      .post(`/sales/${saleId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Third attempt' });
    expect(repeatCancel.status).toBe(409);
    expect(repeatCancel.body.error.code).toBe('SALE_ALREADY_CANCELLED');

    const [pA, pB, saleDetail, cancelMovements] = await Promise.all([
      request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/products/${prodBId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/sales/${saleId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/inventory/movements?movementType=SALE_CANCEL').set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(pA.body.product.currentStock).toBe(10);
    expect(pB.body.product.currentStock).toBe(5);
    expect(saleDetail.body.sale).toMatchObject({
      status: 'CANCELLED',
      cancelledById: adminId,
    });
    expect(cancelMovements.body.items).toHaveLength(2);
    expect(cancelMovements.body.items.every((m: { referenceId: string }) => m.referenceId === saleId)).toBe(true);
  });

  it('GET /sales and GET /sales/:id support filtering, pagination, and proper auth/error responses', async () => {
    const s1 = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: prodAId, quantity: 1 }] });
    const s2 = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ items: [{ productId: prodBId, quantity: 1 }] });
    const s3 = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: prodAId, quantity: 1 }] });

    await request(app)
      .post(`/sales/${s2.body.sale.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Test filter' });

    expect((await request(app).get('/sales')).status).toBe(401);
    const expiredToken = jwt.sign(
      { sub: staffId, email: 'staff@inventory.local', role: 'STAFF' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    expect((await request(app).get('/sales').set('Authorization', `Bearer ${expiredToken}`)).status).toBe(401);

    const byStatus = await request(app)
      .get('/sales?status=CANCELLED')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(byStatus.status).toBe(200);
    expect(byStatus.body.items).toHaveLength(1);
    expect(byStatus.body.items[0].id).toBe(s2.body.sale.id);

    const mySales = await request(app)
      .get(`/sales?createdById=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(mySales.body.items).toHaveLength(2);
    expect(mySales.body.items.map((s: { id: string }) => s.id)).toContain(s1.body.sale.id);
    expect(mySales.body.items.map((s: { id: string }) => s.id)).toContain(s3.body.sale.id);

    // Pagination assertions
    const page1 = await request(app)
      .get('/sales?page=1&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    const page2 = await request(app)
      .get('/sales?page=2&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);

    expect(page1.status).toBe(200);
    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(page1.body.items).toHaveLength(2);
    expect(page2.body.items).toHaveLength(1);

    const allSaleIds = [
      ...page1.body.items.map((s: { id: string }) => s.id),
      ...page2.body.items.map((s: { id: string }) => s.id),
    ];
    expect(new Set(allSaleIds).size).toBe(3);

    // Combined status + createdById filter, empty filter, and out-of-range page
    const combined = await request(app)
      .get(`/sales?status=COMPLETED&createdById=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(combined.status).toBe(200);
    expect(combined.body.items).toHaveLength(2);

    const noMatch = await request(app)
      .get(`/sales?status=CANCELLED&createdById=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(noMatch.status).toBe(200);
    expect(noMatch.body.items).toEqual([]);
    expect(noMatch.body.pagination.total).toBe(0);

    const outOfRange = await request(app)
      .get('/sales?page=99&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(outOfRange.status).toBe(200);
    expect(outOfRange.body.items).toEqual([]);
    expect(outOfRange.body.pagination).toEqual({ page: 99, limit: 2, total: 3, totalPages: 2 });

    expect((await request(app).get('/sales/bad-uuid').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect(
      (
        await request(app)
          .get('/sales/00000000-0000-4000-8000-000000000999')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(404);

    // Invalid query params on GET /sales
    expect((await request(app).get('/sales?status=BAD').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/sales?createdById=bad').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/sales?page=0').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/sales?limit=101').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);

    // Cancel validation (invalid ID, missing ID, blank/overlong reason) + cancel with no body + cancel after intervening adjustment
    expect(
      (await request(app).post('/sales/bad-uuid/cancel').set('Authorization', `Bearer ${adminToken}`).send({})).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/sales/00000000-0000-4000-8000-000000000999/cancel')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({})
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/sales/${s1.body.sale.id}/cancel`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: '   ' })
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .post(`/sales/${s1.body.sale.id}/cancel`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ reason: 'x'.repeat(501) })
      ).status
    ).toBe(400);

    // Intervening stock adjustment on prodA before cancelling s1 (prodA was 10 -> s1 sold 1 => 9, s3 sold 1 => 8)
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: prodAId, type: 'IN', quantity: 5, reason: 'Intervening restock' }); // 8 -> 13

    // Cancel s1 with no request body => 13 -> 14
    const noBodyCancel = await request(app)
      .post(`/sales/${s1.body.sale.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(noBodyCancel.status).toBe(200);

    const pAAfter = await request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${adminToken}`);
    expect(pAAfter.body.product.currentStock).toBe(14);
    expect(pAAfter.body.recentMovements[0]).toMatchObject({
      movementType: 'SALE_CANCEL',
      quantity: 1,
      previousStock: 13,
      resultingStock: 14,
    });
  });

  it('rolls back cancellation on ledger failure and rejects cancellation stock overflow atomically', async () => {
    const saleRes = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: prodAId, quantity: 2 }] }); // prodA: 10 -> 8
    const saleId = saleRes.body.sale.id;

    // 1. Force SALE_CANCEL ledger insert failure -> sale stays COMPLETED, stock stays 8, no SALE_CANCEL row
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_cancel_movement_insert() RETURNS trigger AS $$
      BEGIN
        IF NEW.movement_type = 'SALE_CANCEL' THEN
          RAISE EXCEPTION 'Simulated SALE_CANCEL insert failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_cancel_movement_insert
      BEFORE INSERT ON inventory_movements
      FOR EACH ROW EXECUTE FUNCTION fail_cancel_movement_insert();
    `);

    try {
      const failCancel = await request(app)
        .post(`/sales/${saleId}/cancel`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Should rollback' });
      expect(failCancel.status).toBe(500);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_cancel_movement_insert ON inventory_movements`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_cancel_movement_insert`);
    }

    const [saleAfterFail, prodAfterFail, cancelMovsAfterFail] = await Promise.all([
      request(app).get(`/sales/${saleId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/inventory/movements?movementType=SALE_CANCEL').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(saleAfterFail.body.sale.status).toBe('COMPLETED');
    expect(prodAfterFail.body.product.currentStock).toBe(8);
    expect(cancelMovsAfterFail.body.items).toEqual([]);

    // 2. Adjust prodA up to MAX_PG_INT, then cancel -> 400 STOCK_OVERFLOW, sale stays COMPLETED, stock stays MAX_PG_INT
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: prodAId, type: 'IN', quantity: MAX_PG_INT - 8, reason: 'Fill to MAX_PG_INT' });

    const overflowCancel = await request(app)
      .post(`/sales/${saleId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Overflow cancel' });
    expect(overflowCancel.status).toBe(400);
    expect(overflowCancel.body.error.code).toBe('STOCK_OVERFLOW');

    const [saleAfterOverflow, prodAfterOverflow, cancelMovsAfterOverflow] = await Promise.all([
      request(app).get(`/sales/${saleId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/products/${prodAId}`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/inventory/movements?movementType=SALE_CANCEL').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(saleAfterOverflow.body.sale.status).toBe('COMPLETED');
    expect(prodAfterOverflow.body.product.currentStock).toBe(MAX_PG_INT);
    expect(cancelMovsAfterOverflow.body.items).toEqual([]);
  });
});
