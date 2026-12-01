import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../../src/app';
import { env } from '../../../src/config/env';
import { db } from '../../../src/db';
import { inventoryMovements, products } from '../../../src/db/schema';
import { closeTestDb, resetAndSeedAuthUsers, seedTestCategories } from '../../helpers/testDb';

describe('Dashboard summary integration (real PostgreSQL)', () => {
  let adminToken: string;
  let staffToken: string;
  let staffId: string;
  let electronicsId: string;
  let peripheralsId: string;

  beforeEach(async () => {
    const seededUsers = await resetAndSeedAuthUsers();
    staffId = seededUsers.staff.id;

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

  it('returns zeroed summary when there are no products, sales, or movements (categories still included)', async () => {
    const res = await request(app)
      .get('/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.products).toEqual({
      totalProducts: 0,
      activeProducts: 0,
      inactiveProducts: 0,
      lowStockCount: 0,
      totalStockUnits: '0',
      estimatedRetailValue: '0.00',
    });
    expect(res.body.lowStockProducts).toEqual([]);
    expect(res.body.categoryBreakdown).toEqual([
      { categoryId: electronicsId, categoryName: 'Electronics', productCount: 0, totalStock: '0' },
      { categoryId: peripheralsId, categoryName: 'Peripherals', productCount: 0, totalStock: '0' },
    ]);
    expect(res.body.sales).toEqual({
      completedCount: 0,
      cancelledCount: 0,
      totalRevenue: '0.00',
    });
    expect(res.body.recentMovements).toEqual([]);
  });

  it('enforces auth (401), validates query params (400), and allows both ADMIN and STAFF', async () => {
    expect((await request(app).get('/dashboard/summary')).status).toBe(401);

    const expiredToken = jwt.sign(
      { sub: staffId, email: 'staff@inventory.local', role: 'STAFF' },
      env.JWT_SECRET,
      { expiresIn: -10 }
    );
    expect(
      (await request(app).get('/dashboard/summary').set('Authorization', `Bearer ${expiredToken}`)).status
    ).toBe(401);

    expect(
      (
        await request(app)
          .get('/dashboard/summary?lowStockLimit=0')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/dashboard/summary?recentMovementsLimit=51')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/dashboard/summary?unknownParam=1')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(400);

    expect(
      (await request(app).get('/dashboard/summary').set('Authorization', `Bearer ${staffToken}`)).status
    ).toBe(200);

    // Boundary upper limit (50) succeeds
    expect(
      (
        await request(app)
          .get('/dashboard/summary?lowStockLimit=50&recentMovementsLimit=50')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(200);
  });

  it('aggregates active/inactive products, low-stock items, category breakdown, completed-only revenue, and cancellation movements', async () => {
    // 1. Create 3 products across 2 categories
    const p1 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'USB Hub', sku: 'HUB-1', categoryId: electronicsId, sellingPrice: 20.0, minimumStock: 5 });
    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Mouse', sku: 'MS-1', categoryId: peripheralsId, sellingPrice: 15.5, minimumStock: 5 });
    const p3 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Old Cable', sku: 'CBL-1', categoryId: electronicsId, sellingPrice: 10.0, minimumStock: 5 });

    const p1Id = p1.body.product.id;
    const p2Id = p2.body.product.id;
    const p3Id = p3.body.product.id;

    // 2. Seed stock via inventory adjustments
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: p1Id, type: 'IN', quantity: 10, reason: 'Restock P1' }); // 10 (> 5, healthy)

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: p2Id, type: 'IN', quantity: 6, reason: 'Restock P2' }); // 6

    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: p3Id, type: 'IN', quantity: 3, reason: 'Restock P3' }); // 3 (<= 5, low stock)

    // Deactivate p3 (inactive low-stock product must still appear in lowStockCount/lowStockProducts)
    await request(app)
      .patch(`/products/${p3Id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });

    // 3. Create 2 sales: S1 (p2 x 2 = 31.00, p2 drops 6 -> 4 <= 5 low stock) and S2 (p1 x 3 = 60.00)
    await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: p2Id, quantity: 2 }] });

    const s2 = await request(app)
      .post('/sales')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ items: [{ productId: p1Id, quantity: 3 }] });

    // 4. Cancel S2 -> restores p1 stock (7 -> 10), writes SALE_CANCEL, excludes 60.00 from revenue
    await request(app)
      .post(`/sales/${s2.body.sale.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Customer cancelled' });

    const summaryRes = await request(app)
      .get('/dashboard/summary?lowStockLimit=5&recentMovementsLimit=5')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(summaryRes.status).toBe(200);
    // Stock: p1=10 ($200.00), p2=4 ($62.00), p3=3 ($30.00) => totalStockUnits=17, estimatedRetailValue='292.00'
    expect(summaryRes.body.products).toEqual({
      totalProducts: 3,
      activeProducts: 2,
      inactiveProducts: 1,
      lowStockCount: 2, // p3 (3 <= 5, inactive) and p2 (4 <= 5, active)
      totalStockUnits: '17',
      estimatedRetailValue: '292.00',
    });

    expect(summaryRes.body.lowStockProducts).toHaveLength(2);
    expect(summaryRes.body.lowStockProducts[0]).toMatchObject({ id: p3Id, currentStock: 3, isActive: false });
    expect(summaryRes.body.lowStockProducts[1]).toMatchObject({ id: p2Id, currentStock: 4, isActive: true });

    expect(summaryRes.body.categoryBreakdown).toEqual([
      { categoryId: electronicsId, categoryName: 'Electronics', productCount: 2, totalStock: '13' },
      { categoryId: peripheralsId, categoryName: 'Peripherals', productCount: 1, totalStock: '4' },
    ]);

    expect(summaryRes.body.sales).toEqual({
      completedCount: 1,
      cancelledCount: 1,
      totalRevenue: '31.00', // S2 (60.00) excluded after cancellation
    });

    expect(summaryRes.body.recentMovements).toHaveLength(5);
    expect(summaryRes.body.recentMovements[0]).toMatchObject({
      movementType: 'SALE_CANCEL',
      productId: p1Id,
      previousStock: 7,
      resultingStock: 10,
      referenceId: s2.body.sale.id,
    });

    // Verify recentMovements timestamps are non-increasing
    const movements = summaryRes.body.recentMovements as Array<{ id: string; createdAt: string }>;
    for (let i = 1; i < movements.length; i += 1) {
      const prevTime = new Date(movements[i - 1].createdAt).getTime();
      const currTime = new Date(movements[i].createdAt).getTime();
      expect(prevTime).toBeGreaterThanOrEqual(currTime);
    }

    // Explicitly exercise sequence DESC ordering when timestamps are identical, with a valid 10 -> 11 -> 12 ledger chain
    const sharedTs = new Date('2030-01-01T00:00:00.000Z');
    const lowId = '00000000-0000-4000-8000-000000000001';
    const highId = '00000000-0000-4000-8000-000000000002';
    await db.transaction(async (tx) => {
      await tx.update(products).set({ currentStock: 12 }).where(eq(products.id, p1Id));
      await tx.insert(inventoryMovements).values([
        {
          id: lowId,
          productId: p1Id,
          movementType: 'ADJUSTMENT_IN',
          quantity: 1,
          previousStock: 10,
          resultingStock: 11,
          reason: 'Tie low id',
          userId: staffId,
          createdAt: sharedTs,
        },
        {
          id: highId,
          productId: p1Id,
          movementType: 'ADJUSTMENT_IN',
          quantity: 1,
          previousStock: 11,
          resultingStock: 12,
          reason: 'Tie high id',
          userId: staffId,
          createdAt: sharedTs,
        },
      ]);
    });

    const tieRes = await request(app)
      .get('/dashboard/summary?recentMovementsLimit=2')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(tieRes.status).toBe(200);
    expect(tieRes.body.recentMovements[0].id).toBe(highId);
    expect(tieRes.body.recentMovements[1].id).toBe(lowId);
  });

  it('handles aggregate stock and valuation totals exceeding 32-bit integer and numeric(14,2) without overflow', async () => {
    const p1 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bulk A', sku: 'BULK-A', categoryId: electronicsId, sellingPrice: 1000000.0 });
    const p2 = await request(app)
      .post('/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bulk B', sku: 'BULK-B', categoryId: electronicsId, sellingPrice: 1000000.0 });

    // 1.5B + 1.5B = 3.0B units (> 32-bit int max 2.14B) and $3,000,000,000,000,000.00 (> numeric(14,2))
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: p1.body.product.id, type: 'IN', quantity: 1_500_000_000, reason: 'Bulk A' });
    await request(app)
      .post('/inventory/adjustments')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ productId: p2.body.product.id, type: 'IN', quantity: 1_500_000_000, reason: 'Bulk B' });

    const res = await request(app)
      .get('/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.products.totalStockUnits).toBe('3000000000');
    expect(res.body.products.estimatedRetailValue).toBe('3000000000000000.00');
    expect(res.body.categoryBreakdown[0].totalStock).toBe('3000000000');
  });

  it('truncates lowStockProducts and recentMovements to default (10) and explicit query limits while reporting full lowStockCount', async () => {
    for (let i = 1; i <= 12; i += 1) {
      const p = await request(app)
        .post('/products')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Low Item ${String(i).padStart(2, '0')}`,
          sku: `LOW-${i}`,
          categoryId: electronicsId,
          sellingPrice: 10,
          minimumStock: 10,
        });
      await request(app)
        .post('/inventory/adjustments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ productId: p.body.product.id, type: 'IN', quantity: 1, reason: `Seed low ${i}` });
    }

    // Default limits (10) when 12 matching items exist
    const defaultRes = await request(app)
      .get('/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(defaultRes.status).toBe(200);
    expect(defaultRes.body.products.lowStockCount).toBe(12);
    expect(defaultRes.body.lowStockProducts).toHaveLength(10);
    expect(defaultRes.body.recentMovements).toHaveLength(10);

    // Explicit limits (3 and 4) while lowStockCount still reports full 12
    const limitedRes = await request(app)
      .get('/dashboard/summary?lowStockLimit=3&recentMovementsLimit=4')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(limitedRes.status).toBe(200);
    expect(limitedRes.body.products.lowStockCount).toBe(12);
    expect(limitedRes.body.lowStockProducts).toHaveLength(3);
    expect(limitedRes.body.recentMovements).toHaveLength(4);
  });
});
