import type { NextFunction, Request, Response } from 'express';
import type { ProductQueryInput } from './products.schema';
import {
  createProduct,
  getProductById,
  listProducts,
  updateProduct,
  updateProductStatus,
} from './products.service';

export async function listProductsController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await listProducts(req.query as unknown as ProductQueryInput);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function getProductByIdController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await getProductById(String(req.params.id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function createProductController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const product = await createProduct(req.body, req.user!.id);
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
}

export async function updateProductController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const product = await updateProduct(String(req.params.id), req.body, req.user!.id);
    res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}

export async function updateProductStatusController(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const product = await updateProductStatus(String(req.params.id), req.body.isActive, req.user!.id);
    res.status(200).json({ product });
  } catch (err) {
    next(err);
  }
}
