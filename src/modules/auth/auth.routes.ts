import { Router } from 'express';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { getMeController, loginController } from './auth.controller';
import { loginSchema } from './auth.schema';

export const authRouter = Router();

authRouter.post('/login', validate({ body: loginSchema }), loginController);
authRouter.get('/me', authenticate, getMeController);
