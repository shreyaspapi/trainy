/** Entry point: read the environment, build the app, listen. */
import { pino } from 'pino';
import { loadConfig } from './config.js';
import { createContainer } from './container.js';
import { buildApp } from './http/app.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const logger = pino({ level: config.logLevel });
  const deps = createContainer(config, { logger });
  const app = buildApp(deps);

  const shutdown = (signal: string): void => {
    logger.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  await app.listen({ host: config.host, port: config.port });
  deps.watcher?.start();
  deps.stationPoller?.start();
  deps.cacheSnapshot?.start();
  deps.usage?.start();
  const providers = (deps.providers?.() ?? []).map(({ name, budget }) => `${name} ${budget ? `${budget.used}/${budget.limit}` : 'no quota'}`);
  logger.info({ providers }, 'trainy backend ready');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
