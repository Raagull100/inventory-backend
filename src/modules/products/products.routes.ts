import { Router } from 'express';
import { authenticate, requireRole } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  createProductController,
  getProductByIdController,
  listProductsController,
  updateProductController,
  updateProductStatusController,
} from './products.controller';
import {
  createProductSchema,
  productIdParamSchema,
  productQuerySchema,
  updateProductSchema,
  updateProductStatusSchema,
} from './products.schema';

export const productsRouter = Router();

productsRouter.use(authenticate);

productsRouter.get('/', validate({ query: productQuerySchema }), listProductsController);
productsRouter.get('/:id', validate({ params: productIdParamSchema }), getProductByIdController);
productsRouter.post('/', requireRole('ADMIN'), validate({ body: createProductSchema }), createProductController);
productsRouter.put(
  '/:id',
  requireRole('ADMIN'),
  validate({ params: productIdParamSchema, body: updateProductSchema }),
  updateProductController
);
productsRouter.patch(
  '/:id/status',
  requireRole('ADMIN'),
  validate({ params: productIdParamSchema, body: updateProductStatusSchema }),
  updateProductStatusController
);
