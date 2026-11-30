import { app } from './app';
import { env } from './config/env';
import { pool } from './db';

const server = app.listen(env.PORT, () => {
  console.log(`Inventory Backend listening on http://localhost:${env.PORT}`);
});

function shutdown() {
  console.log('Shutting down server...');
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
