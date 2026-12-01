import { sql } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../../src/app';
import { env } from '../../../src/config/env';
import { db } from '../../../src/db';
import { inventoryMovements } from '../../../src/db/schema';
import { MAX_PG_INT } from '../../../src/modules/inventory/inventory.schema';
import { closeTestDb, resetAndSeedAuthUsers, seedTestCategories } from '../../helpers/testDb';

describe('Inventory adjustments & movement ledger integration (real PostgreSQL)', () => {
  let adminToken: string;
  let staffToken: string;
  let adminId: string;
  let staffId: string;
  let productId: string;
  let secondProductId: string;

  beforeEach(async () => {
    const seededUsers = await resetAndSeedAuthUsers();
    adminId = seededUsers.admin.id;
    staffId = seededUsers.staff.id;

    const cats = await seedTestCategories();
    const electronicsId = cats.find((c) => c.name === 'Electronics')!.id;

    const adminLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'admin@inventory.local', password: 'Admin@123' });
    adminToken = adminLogin.body.token;

    const staffLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'staff@inventory.local', password: 'Staff@123' });
    staffToken = staffLogin.body.token;

    const p1 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'USB-C Hub',
        sku: 'ELEC-HUB-01',
        categoryId: electronicsId,
        sellingPrice: 45,
        minimumStock: 5,
      });
    productId = p1.body.product.id;

    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Webcam HD',
        sku: 'ELEC-CAM-02',
        categoryId: electronicsId,
        sellingPrice: 70,
        minimumStock: 3,
      });
    secondProductId = p2.body.product.id;
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('POST /inventory/adjustments records IN and OUT adjustments with traceable ledger entries', async () => {
    // Admin adds 15 units
    const inRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId,
        type: 'IN',
        quantity: 15,
        reason: 'Supplier delivery #101',
      });

    expect(inRes.status).toBe(201);
    expect(inRes.body.product).toMatchObject({
      id: productId,
      currentStock: 15,
      isLowStock: false,
    });
    expect(inRes.body.movement).toMatchObject({
      productId,
      movementType: 'ADJUSTMENT_IN',
      quantity: 15,
      previousStock: 0,
      resultingStock: 15,
      reason: 'Supplier delivery #101',
      referenceId: null,
      userId: adminId,
    });

    // Staff removes 11 units (drops to 4 <= minimumStock 5 => isLowStock true)
    const outRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        productId,
        type: 'OUT',
        quantity: 11,
        reason: 'Damaged in storage',
      });

    expect(outRes.status).toBe(201);
    expect(outRes.body.product).toMatchObject({
      currentStock: 4,
      isLowStock: true,
    });
    expect(outRes.body.movement).toMatchObject({
      movementType: 'ADJUSTMENT_OUT',
      quantity: 11,
      previousStock: 15,
      resultingStock: 4,
      reason: 'Damaged in storage',
      userId: staffId,
    });
    expect(outRes.body.movement).not.toHaveProperty('sequence');
  });

  it('POST /inventory/adjustments prevents stock from becoming negative (409) and leaves ledger unchanged', async () => {
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 5, reason: 'Initial stock' });

    const badOut = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'OUT', quantity: 6, reason: 'Too much' });

    expect(badOut.status).toBe(409);
    expect(badOut.body.error.code).toBe('INSUFFICIENT_STOCK');

    const productRes = await request(app)
      .get(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(productRes.body.product.currentStock).toBe(5);
    expect(productRes.body.recentMovements).toHaveLength(1);
  });

  it('POST /inventory/adjustments rejects invalid payloads (400), missing product (404), and unauthenticated (401)', async () => {
    expect((await request(app).post('/inventory/adjustments').send({})).status).toBe(401);

    for (const badBody of [
      { productId, type: 'IN', quantity: 0, reason: 'Zero' },
      { productId, type: 'OUT', quantity: -3, reason: 'Neg' },
      { productId, type: 'IN', quantity: 1.5, reason: 'Float' },
      { productId, type: 'IN', quantity: null, reason: 'Null' },
      { productId, type: 'IN', quantity: '', reason: 'Empty' },
      { productId, type: 'IN', quantity: 5, reason: '   ' },
      { productId: 'not-a-uuid', type: 'IN', quantity: 5, reason: 'Bad ID' },
    ]) {
      const res = await request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${staffToken}`)
        .send(badBody);
      expect(res.status).toBe(400);
    }

    const missingRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        productId: '00000000-0000-4000-8000-000000000999',
        type: 'IN',
        quantity: 5,
        reason: 'Missing',
      });
    expect(missingRes.status).toBe(404);
  });

  it('concurrent OUT adjustments do not drive stock negative (Promise.all race test)', async () => {
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 5, reason: 'Initial stock' });

    // Two concurrent requests each trying to remove 4 units from 5 available
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId, type: 'OUT', quantity: 4, reason: 'Concurrent out 1' }),
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ productId, type: 'OUT', quantity: 4, reason: 'Concurrent out 2' }),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const productRes = await request(app)
      .get(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(productRes.body.product.currentStock).toBe(1);

    const movementsRes = await request(app)
      .get(`/inventory/movements?productId=${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(movementsRes.status).toBe(200);
    expect(movementsRes.body.items).toHaveLength(2);
    const outMovements = movementsRes.body.items.filter(
      (m: { movementType: string }) => m.movementType === 'ADJUSTMENT_OUT'
    );
    expect(outMovements).toHaveLength(1);
    expect(outMovements[0]).toMatchObject({
      quantity: 4,
      previousStock: 5,
      resultingStock: 1,
    });
  });

  it('GET /inventory/movements filters by productId, movementType, userId and paginates deterministically', async () => {
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 10, reason: 'Restock P1' });

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'OUT', quantity: 2, reason: 'Count fix P1' });

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId: secondProductId, type: 'IN', quantity: 7, reason: 'Restock P2' });

    // Unauthenticated blocked
    expect((await request(app).get('/inventory/movements')).status).toBe(401);

    // Filter by productId
    const byProd = await request(app)
      .get(`/inventory/movements?productId=${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(byProd.status).toBe(200);
    expect(byProd.body.items).toHaveLength(2);

    // Filter by movementType
    const byType = await request(app)
      .get('/inventory/movements?movementType=ADJUSTMENT_OUT')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(byType.body.items).toHaveLength(1);
    expect(byType.body.items[0].reason).toBe('Count fix P1');

    // Filter by userId
    const byUser = await request(app)
      .get(`/inventory/movements?userId=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(byUser.body.items).toHaveLength(2);

    // Pagination
    const page1 = await request(app)
      .get('/inventory/movements?page=1&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    const page2 = await request(app)
      .get('/inventory/movements?page=2&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);

    expect(page1.body.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(page1.body.items).toHaveLength(2);
    expect(page2.body.items).toHaveLength(1);

    const allIds = [
      ...page1.body.items.map((m: { id: string }) => m.id),
      ...page2.body.items.map((m: { id: string }) => m.id),
    ];
    expect(new Set(allIds).size).toBe(3);

    // Combined filters + empty result + invalid query values
    const combined = await request(app)
      .get(`/inventory/movements?productId=${productId}&movementType=ADJUSTMENT_OUT&userId=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(combined.status).toBe(200);
    expect(combined.body.items).toHaveLength(1);
    expect(combined.body.items[0]).toMatchObject({
      productId,
      productName: 'USB-C Hub',
      productSku: 'ELEC-HUB-01',
      movementType: 'ADJUSTMENT_OUT',
      quantity: 2,
      previousStock: 10,
      resultingStock: 8,
      reason: 'Count fix P1',
      userId: staffId,
      userName: 'Test Staff',
      userRole: 'STAFF',
    });

    const emptyFilter = await request(app)
      .get(`/inventory/movements?productId=${secondProductId}&movementType=SALE`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(emptyFilter.status).toBe(200);
    expect(emptyFilter.body.items).toEqual([]);
    expect(emptyFilter.body.pagination.total).toBe(0);

    expect((await request(app).get('/inventory/movements?productId=bad').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/inventory/movements?movementType=BAD').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/inventory/movements?page=0').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);
    expect((await request(app).get('/inventory/movements?limit=101').set('Authorization', `Bearer ${staffToken}`)).status).toBe(400);

    // Remaining filter combinations + out-of-range page + boundary limits (1 and 100)
    const prodAndType = await request(app)
      .get(`/inventory/movements?productId=${productId}&movementType=ADJUSTMENT_IN`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(prodAndType.status).toBe(200);
    expect(prodAndType.body.items).toHaveLength(1);

    const prodAndUser = await request(app)
      .get(`/inventory/movements?productId=${productId}&userId=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(prodAndUser.status).toBe(200);
    expect(prodAndUser.body.items).toHaveLength(1);

    const typeAndUser = await request(app)
      .get(`/inventory/movements?movementType=ADJUSTMENT_IN&userId=${staffId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(typeAndUser.status).toBe(200);
    expect(typeAndUser.body.items).toHaveLength(1);

    const outOfRangePage = await request(app)
      .get('/inventory/movements?page=99&limit=2')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(outOfRangePage.status).toBe(200);
    expect(outOfRangePage.body.items).toEqual([]);
    expect(outOfRangePage.body.pagination).toEqual({ page: 99, limit: 2, total: 3, totalPages: 2 });

    expect((await request(app).get('/inventory/movements?limit=1').set('Authorization', `Bearer ${staffToken}`)).body.items).toHaveLength(1);
    expect((await request(app).get('/inventory/movements?limit=100').set('Authorization', `Bearer ${staffToken}`)).body.items).toHaveLength(3);
  });

  it('supports exact depletion to 0 and end-to-end consistency across adjustment, product detail, and ledger', async () => {
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 5, reason: 'Opening 5' });

    const depleteRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'OUT', quantity: 5, reason: 'Exact depletion' });

    expect(depleteRes.status).toBe(201);
    expect(depleteRes.body.product.currentStock).toBe(0);
    expect(depleteRes.body.movement).toMatchObject({
      previousStock: 5,
      resultingStock: 0,
      quantity: 5,
      movementType: 'ADJUSTMENT_OUT',
    });

    const [detailRes, ledgerRes] = await Promise.all([
      request(app).get(`/products/${productId}`).set('Authorization', `Bearer ${staffToken}`),
      request(app).get(`/inventory/movements?productId=${productId}`).set('Authorization', `Bearer ${staffToken}`),
    ]);

    expect(detailRes.body.product.currentStock).toBe(0);
    expect(detailRes.body.recentMovements[0].id).toBe(depleteRes.body.movement.id);
    expect(ledgerRes.body.items[0].id).toBe(depleteRes.body.movement.id);
    expect(ledgerRes.body.items[0].resultingStock).toBe(0);
  });

  it('rejects IN overflow above MAX_PG_INT with 400 and leaves stock and ledger unchanged', async () => {
    const maxRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: MAX_PG_INT, reason: 'Max int stock' });
    expect(maxRes.status).toBe(201);

    const overflowRes = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 1, reason: 'Overflow by 1' });
    expect(overflowRes.status).toBe(400);
    expect(overflowRes.body.error.code).toBe('STOCK_OVERFLOW');

    const detailRes = await request(app)
      .get(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(detailRes.body.product.currentStock).toBe(MAX_PG_INT);
    expect(detailRes.body.recentMovements).toHaveLength(1);
  });

  it('concurrent IN requests both succeed and record both increments in stock and ledger', async () => {
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId, type: 'IN', quantity: 7, reason: 'Concurrent IN 1' }),
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ productId, type: 'IN', quantity: 8, reason: 'Concurrent IN 2' }),
    ]);

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);

    const detailRes = await request(app)
      .get(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(detailRes.body.product.currentStock).toBe(15);

    const movementsRes = await request(app)
      .get(`/inventory/movements?productId=${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(movementsRes.body.items).toHaveLength(2);

    // Verify the two movements form a continuous causal stock chain (0 -> X -> 15) in displayed order
    const chronological = [...movementsRes.body.items].reverse() as Array<{
      previousStock: number;
      resultingStock: number;
    }>;
    expect(chronological[0].previousStock).toBe(0);
    expect(chronological[1].previousStock).toBe(chronological[0].resultingStock);
    expect(chronological[1].resultingStock).toBe(15);

    // Mixed concurrent IN (+6) and OUT (-4) on secondProductId starting at 5 => final 7 with causal chain
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: secondProductId, type: 'IN', quantity: 5, reason: 'Start 5' });

    const [mixIn, mixOut] = await Promise.all([
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId: secondProductId, type: 'IN', quantity: 6, reason: 'Mixed IN' }),
      request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ productId: secondProductId, type: 'OUT', quantity: 4, reason: 'Mixed OUT' }),
    ]);

    expect(mixIn.status).toBe(201);
    expect(mixOut.status).toBe(201);

    const mixedMovements = await request(app)
      .get(`/inventory/movements?productId=${secondProductId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(mixedMovements.body.items).toHaveLength(3);
    const mixedChrono = [...mixedMovements.body.items].reverse() as Array<{
      previousStock: number;
      resultingStock: number;
    }>;
    expect(mixedChrono[0].previousStock).toBe(0);
    expect(mixedChrono[1].previousStock).toBe(mixedChrono[0].resultingStock);
    expect(mixedChrono[2].previousStock).toBe(mixedChrono[1].resultingStock);
    expect(mixedChrono[2].resultingStock).toBe(7);
  });

  it('rejects tampered tokens, extra fields, >500-char reasons, and allows adjustments on inactive products', async () => {
    const tampered = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', 'Bearer bad.jwt.token')
      .send({ productId, type: 'IN', quantity: 1, reason: 'Tampered' });
    expect(tampered.status).toBe(401);

    const extraField = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'IN', quantity: 1, reason: 'Extra', foo: 'bar' });
    expect(extraField.status).toBe(400);

    const longReason = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'IN', quantity: 1, reason: 'x'.repeat(501) });
    expect(longReason.status).toBe(400);

    // Inactive product policy: stock adjustments are still permitted on inactive products (only sales block them)
    await request(app)
      .patch(`/products/${productId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    const inactiveAdj = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 4, reason: 'Pre-activation restock' });
    expect(inactiveAdj.status).toBe(201);
    expect(inactiveAdj.body.product.currentStock).toBe(4);
  });

  it('rejects OUT on 0 stock, invalid route inputs/userId, invalid/expired tokens on GET /movements, and rolls back on ledger failure', async () => {
    // OUT when stock is already 0
    const zeroOut = await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ productId, type: 'OUT', quantity: 1, reason: 'Already empty' });
    expect(zeroOut.status).toBe(409);

    // Route validation: quantity > MAX_PG_INT, invalid type, missing fields, invalid userId filter
    expect(
      (
        await request(app)
          .post('/inventory/adjustments')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ productId, type: 'IN', quantity: MAX_PG_INT + 1, reason: 'Too big' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/inventory/adjustments')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ productId, type: 'REPLACE', quantity: 1, reason: 'Bad type' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/inventory/adjustments')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ productId })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/inventory/movements?userId=not-a-uuid')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(400);

    // Invalid and expired tokens on GET /inventory/movements
    expect(
      (await request(app).get('/inventory/movements').set('Authorization', 'Bearer invalid.tok')).status
    ).toBe(401);

    const expiredToken = jwt.sign(
      { sub: staffId, email: 'staff@inventory.local', role: 'STAFF' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    expect(
      (await request(app).get('/inventory/movements').set('Authorization', `Bearer ${expiredToken}`)).status
    ).toBe(401);

    // Forced ledger insert failure rolls back the product stock update in the same transaction
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId, type: 'IN', quantity: 5, reason: 'Seed 5' });

    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_movement_insert() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'Simulated ledger insert failure';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_movement_insert
      BEFORE INSERT ON inventory_movements
      FOR EACH ROW EXECUTE FUNCTION fail_movement_insert();
    `);

    try {
      const failedAdj = await request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId, type: 'IN', quantity: 10, reason: 'Should rollback' });
      expect(failedAdj.status).toBe(500);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_movement_insert ON inventory_movements`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_movement_insert`);
    }

    const afterRollback = await request(app)
      .get(`/products/${productId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(afterRollback.body.product.currentStock).toBe(5);
    expect(afterRollback.body.recentMovements).toHaveLength(1);

    // Direct DB insert violating chk_movements_stock_arithmetic is rejected by PostgreSQL (23514)
    await expect(
      db.insert(inventoryMovements).values({
        productId,
        movementType: 'ADJUSTMENT_IN',
        quantity: 5,
        previousStock: 0,
        resultingStock: 99,
        reason: 'Invalid arithmetic bypass',
        userId: adminId,
      })
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        code: '23514',
        constraint: 'chk_movements_stock_arithmetic',
      }),
    });

    // Direct DB insert with duplicate sequence is rejected by PostgreSQL (23505)
    const [existingMovement] = await db
      .select({ sequence: inventoryMovements.sequence })
      .from(inventoryMovements)
      .limit(1);
    await expect(
      db.insert(inventoryMovements).values({
        productId,
        movementType: 'ADJUSTMENT_IN',
        quantity: 1,
        previousStock: 5,
        resultingStock: 6,
        reason: 'Duplicate sequence bypass',
        userId: adminId,
        sequence: existingMovement.sequence,
      })
    ).rejects.toMatchObject({
      cause: expect.objectContaining({
        code: '23505',
        constraint: 'uq_movements_sequence',
      }),
    });
  });
});
