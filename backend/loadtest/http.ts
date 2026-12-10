/**
 * HTTP load test: starts the built server (`npm run build` first) on its own
 * port with the sample provider and drives it with autocannon. It uses a
 * realistic request mix: mostly a few popular trains, some long-tail trains,
 * some PNR lookups, station boards, punctuality and search.
 *
 * Rates come from simulate.ts: on average one open app makes ~0.025
 * requests a second. Each run sends 4× that, as a morning rush.
 *
 *   npm run build && npx tsx loadtest/http.ts
 */
import { execSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import autocannon from 'autocannon';
import { SAMPLE_BOARDS, SAMPLE_PNRS } from '../src/providers/sample/data.js';
import { SAMPLE_TRAIN_NUMBERS } from '../src/providers/sample/SampleProvider.js';

const PORT = 8788;
const PER_USER_RPS = 0.025;
const RUSH = 4;

const popular = SAMPLE_TRAIN_NUMBERS.slice(0, 5);
const boards = Object.keys(SAMPLE_BOARDS);
const choose = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)] as T;

/** One request path, drawn from the mix. */
function nextPath(): string {
  const r = Math.random();
  if (r < 0.45) return `/v1/trains/${choose(popular)}`;
  if (r < 0.65) return `/v1/trains/${choose(SAMPLE_TRAIN_NUMBERS)}`;
  if (r < 0.8) return `/v1/pnr/${choose(SAMPLE_PNRS).pnr}`;
  if (r < 0.88) return `/v1/trains/${choose(popular)}/punctuality`;
  if (r < 0.95) return `/v1/stations/${choose(boards)}/board?type=departures`;
  return `/v1/trains/search?q=${choose(['raj', 'shatabdi', 'duronto', 'vande', 'mail'])}`;
}

function rssMb(pid: number): number {
  try {
    if (process.platform === 'win32') {
      const out = execSync(`powershell -NoProfile -Command "(Get-Process -Id ${pid}).WorkingSet64"`, { encoding: 'utf8' });
      return Math.round(Number(out.trim()) / 1e6);
    }
    return Math.round(Number(execSync(`ps -o rss= -p ${pid}`, { encoding: 'utf8' }).trim()) / 1e3);
  } catch {
    return -1;
  }
}

async function waitForHealth(): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('server did not start');
}

interface Run {
  label: string;
  connections: number;
  /** Requests per second across all connections; omit to go flat out. */
  rate?: number;
  seconds: number;
}

const dataDir = mkdtempSync(join(tmpdir(), 'trainy-load-'));
const server = spawn(process.execPath, ['dist/server.js'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, LOG_LEVEL: 'silent', RATE_LIMIT_PER_MINUTE: '0', RAILRADAR_API_KEY: '' },
  stdio: 'ignore',
});

try {
  await waitForHealth();
  const runs: Run[] = [
    ...[1000, 5000, 10000].map((users) => ({
      label: `${users} users (rush ${Math.round(users * PER_USER_RPS * RUSH)} req/s)`,
      connections: Math.min(400, Math.max(50, users / 25)),
      rate: Math.round(users * PER_USER_RPS * RUSH),
      seconds: 20,
    })),
    { label: 'flat out, 500 connections', connections: 500, seconds: 20 },
  ];
  const rows = [];
  for (const run of runs) {
    let peak = rssMb(server.pid as number);
    const sampler = setInterval(() => {
      peak = Math.max(peak, rssMb(server.pid as number));
    }, 2000);
    const result = await autocannon({
      url: `http://127.0.0.1:${PORT}`,
      connections: run.connections,
      duration: run.seconds,
      ...(run.rate ? { overallRate: run.rate } : {}),
      requests: [{ setupRequest: (request) => ({ ...request, path: nextPath() }) }],
    });
    clearInterval(sampler);
    rows.push({
      run: run.label,
      'req/s': Math.round(result.requests.average),
      'p50 ms': result.latency.p50,
      'p99 ms': result.latency.p99,
      'max ms': result.latency.max,
      errors: result.errors + result.timeouts,
      non2xx: result.non2xx,
      'peak RSS MB': peak,
    });
  }
  console.table(rows);
  console.log(JSON.stringify(rows));
} finally {
  server.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
