import type { NextFunction, Request, Response } from 'express';
import { listCategories } from './categories.service';

export async function listCategoriesController(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const items = await listCategories();
    res.status(200).json({ categories: items });
  } catch (err) {
    next(err);
  }
}
