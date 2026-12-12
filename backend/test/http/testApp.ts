import type { FastifyInstance } from 'fastify';
import { MemoryAccountRepository } from '../../src/accounts/AccountRepository.js';
import { UsageTracker } from '../../src/admin/UsageTracker.js';
import { MemoryBudgetStore } from '../../src/budget/stores.js';
import { loadConfig } from '../../src/config.js';
import { createContainer, type ContainerOverrides } from '../../src/container.js';
import { buildApp } from '../../src/http/app.js';
import { memoryPushRepository } from '../../src/push/PushRepository.js';
import { MemoryShareRepository } from '../../src/shares/ShareRepository.js';
import { MemoryStationStatsRepository } from '../../src/stats/StationStatsRepository.js';
import { TestClock } from '../helpers.js';

export const NOW = '2026-12-09T22:10:00+05:30';

export interface TestApp {
  app: FastifyInstance;
  clock: TestClock;
  /** GET a path and return the status and parsed JSON body. */
  get(path: string): Promise<{ status: number; body: any }>;
}

/**
 * The real app, wired by the real composition root, with only the edges
 * replaced: a test clock, in-memory persistence and (optionally) a fake fetch.
 * Without `RAILRADAR_API_KEY` or `IRCTCDEV_API_KEY` in `env` it runs on the sample provider.
 */
export function createTestApp(env: Record<string, string> = {}, overrides: ContainerOverrides = {}, now = NOW): TestApp {
  const clock = new TestClock(now);
  const deps = createContainer(loadConfig({ DATA_DIR: './unused-in-tests', ...env }), {
    clock,
    budgetStore: new MemoryBudgetStore(),
    budgetStores: { irctcdev: new MemoryBudgetStore() },
    shareRepository: new MemoryShareRepository(),
    accountRepository: new MemoryAccountRepository(),
    pushRepository: memoryPushRepository(),
    stationStatsRepository: new MemoryStationStatsRepository(),
    usage: new UsageTracker({ clock }),
    retryDelayMs: 0,
    ...overrides,
  });
  const app = buildApp(deps);
  return {
    app,
    clock,
    get: async (path) => {
      const response = await app.inject({ method: 'GET', url: path });
      return { status: response.statusCode, body: response.body === '' ? null : response.json() };
    },
  };
}
