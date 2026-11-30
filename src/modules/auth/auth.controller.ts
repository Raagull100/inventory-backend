import type { NextFunction, Request, Response } from 'express';
import { getUserProfile, loginUser } from './auth.service';

export async function loginController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await loginUser(req.body);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
}

export async function getMeController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await getUserProfile(req.user!.id);
    res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}
