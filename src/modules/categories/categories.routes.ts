import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { listCategoriesController } from './categories.controller';

export const categoriesRouter = Router();

categoriesRouter.use(authenticate);
categoriesRouter.get('/', listCategoriesController);
