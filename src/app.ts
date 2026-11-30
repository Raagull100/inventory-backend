import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { openApiSpec } from './config/openapi';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { setupRoutes } from './routes';

export const app = express();

app.use(helmet());
app.use(
  cors({
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
  })
);
app.use(express.json());

app.get('/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

setupRoutes(app);

app.use(notFoundHandler);

// Must remain the last middleware after all routes
app.use(errorHandler);
