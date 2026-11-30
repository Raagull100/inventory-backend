import { eq } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env';
import { db } from '../db';
import { users } from '../db/schema';
import { AppError } from './errorHandler';

export type UserRole = 'ADMIN' | 'STAFF';

export interface AuthJwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function extractBearerToken(authHeader?: string): string {
  const trimmed = authHeader?.trim();
  if (!trimmed) {
    throw new AppError(401, 'Missing or invalid Authorization header', 'UNAUTHORIZED');
  }

  const spaceIdx = trimmed.indexOf(' ');
  if (spaceIdx === -1) {
    throw new AppError(401, 'Missing or invalid Authorization header', 'UNAUTHORIZED');
  }

  const scheme = trimmed.slice(0, spaceIdx);
  const token = trimmed.slice(spaceIdx + 1).trim();
  if (scheme.toLowerCase() !== 'bearer' || !token) {
    throw new AppError(401, 'Missing or invalid Authorization header', 'UNAUTHORIZED');
  }

  return token;
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req.headers.authorization);

    let decoded: AuthJwtPayload;
    try {
      decoded = jwt.verify(token, env.JWT_SECRET) as AuthJwtPayload;
    } catch {
      throw new AppError(401, 'Invalid or expired token', 'UNAUTHORIZED');
    }

    if (!decoded.sub || !z.uuid().safeParse(decoded.sub).success) {
      throw new AppError(401, 'Invalid token payload', 'UNAUTHORIZED');
    }

    const [dbUser] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, decoded.sub))
      .limit(1);

    if (!dbUser) {
      throw new AppError(401, 'User account no longer exists', 'UNAUTHORIZED');
    }

    req.user = dbUser;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'Insufficient permissions for this action', 'FORBIDDEN'));
      return;
    }
    next();
  };
}
