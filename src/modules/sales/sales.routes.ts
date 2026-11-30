import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  cancelSaleController,
  createSaleController,
  getSaleByIdController,
  listSalesController,
} from './sales.controller';
import { cancelSaleSchema, createSaleSchema, saleIdParamSchema, saleQuerySchema } from './sales.schema';

export const salesRouter = Router();

salesRouter.use(authenticate);

salesRouter.get('/', validate({ query: saleQuerySchema }), listSalesController);
salesRouter.get('/:id', validate({ params: saleIdParamSchema }), getSaleByIdController);
salesRouter.post('/', validate({ body: createSaleSchema }), createSaleController);
salesRouter.post(
  '/:id/cancel',
  requireRole('ADMIN'),
  validate({ params: saleIdParamSchema, body: cancelSaleSchema }),
  cancelSaleController
);
