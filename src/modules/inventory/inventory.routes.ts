import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { adjustStockController, listMovementsController } from './inventory.controller';
import { adjustStockSchema, movementQuerySchema } from './inventory.schema';

export const inventoryRouter = Router();

inventoryRouter.use(authenticate);

inventoryRouter.get('/movements', validate({ query: movementQuerySchema }), listMovementsController);
inventoryRouter.post('/adjustments', validate({ body: adjustStockSchema }), adjustStockController);
