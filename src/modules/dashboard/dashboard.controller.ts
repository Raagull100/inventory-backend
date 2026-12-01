import type { NextFunction, Request, Response } from 'express';
import type { DashboardQueryInput } from './dashboard.schema';
import { getDashboardSummary } from './dashboard.service';

export async function getDashboardSummaryController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const summary = await getDashboardSummary(req.query as unknown as DashboardQueryInput);
    res.status(200).json(summary);
  } catch (err) {
    next(err);
  }
}
