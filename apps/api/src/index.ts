import { buildApp } from './app.js';
import { env } from './config/env.js';

async function start(): Promise<void> {
  const app = await buildApp();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Received shutdown signal, closing server...');
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      app.log.error({ err }, 'Error during graceful shutdown');
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
    app.log.info(
      `Athenaeum LMS API listening on http://${env.HOST}:${env.PORT} (OpenAPI docs at /docs)`,
    );
  } catch (err) {
    app.log.error({ err }, 'Failed to start Athenaeum LMS API');
    await app.close();
    process.exit(1);
  }
}

void start();
