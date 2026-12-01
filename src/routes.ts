import { sql } from 'drizzle-orm';
import type { Express } from 'express';
import { db } from './db';
import { authRouter } from './modules/auth/auth.routes';
import { categoriesRouter } from './modules/categories/categories.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { inventoryRouter } from './modules/inventory/inventory.routes';
import { productsRouter } from './modules/products/products.routes';
import { salesRouter } from './modules/sales/sales.routes';

export function setupRoutes(app: Express): void {
  app.get('/health', async (_req, res) => {
    try {
      await db.execute(sql`SELECT 1`);
      res.status(200).json({ status: 'ok', database: 'connected' });
    } catch {
      res.status(503).json({ status: 'error', database: 'disconnected' });
    }
  });

  app.use('/auth', authRouter);
  app.use('/categories', categoriesRouter);
  app.use('/products', productsRouter);
  app.use('/inventory', inventoryRouter);
  app.use('/sales', salesRouter);
  app.use('/dashboard', dashboardRouter);
}
