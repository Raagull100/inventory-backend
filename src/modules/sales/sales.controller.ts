import type { NextFunction, Request, Response } from 'express';
import type { SaleQueryInput } from './sales.schema';
import { cancelSale, createSale, getSaleById, listSales } from './sales.service';

export async function listSalesController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await listSales(req.query as unknown as SaleQueryInput);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function getSaleByIdController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await getSaleById(String(req.params.id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function createSaleController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await createSale(req.body, req.user!.id);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
}

export async function cancelSaleController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await cancelSale(String(req.params.id), req.body, req.user!.id);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}
