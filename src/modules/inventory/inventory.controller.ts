import type { NextFunction, Request, Response } from 'express';
import type { MovementQueryInput } from './inventory.schema';
import { adjustStock, listMovements } from './inventory.service';

export async function listMovementsController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await listMovements(req.query as unknown as MovementQueryInput);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function adjustStockController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await adjustStock(req.body, req.user!.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}
