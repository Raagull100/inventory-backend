import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { getDashboardSummaryController } from './dashboard.controller';
import { dashboardQuerySchema } from './dashboard.schema';

export const dashboardRouter = Router();

dashboardRouter.use(authenticate);
dashboardRouter.get('/summary', validate({ query: dashboardQuerySchema }), getDashboardSummaryController);
