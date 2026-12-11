#!/usr/bin/env node
/**
 * Downloads RailRadar's station list with coordinates, for
 * `build-stations.mjs`. Needs RAILRADAR_API_KEY in the environment (or
 * `--env path/to/.env`); the key is never printed.
 *
 *   node scripts/fetch-railradar-stations.mjs <out-dir> [--env ../.env] [--all]
 *
 * Without `--all` only active stations are searched; with it, every code
 * RailRadar lists (closed stations, halts and goods sidings too) plus the
 * NTES list (`ntes.json`, GET /v1/lookup/stations/ntes).
 *
 * Writes `<out-dir>/compressed.json` (GET /v1/lookup/stations/compressed:
 * every station, active first) and `<out-dir>/coordinates.json` (code →
 * { name, lat, lon }), filled from GET /v1/lookup/search/stations: each
 * active station's code is searched (50 results at most per request), and
 * every station a search returns is kept, so later codes that are already
 * known are skipped. Progress is saved as it goes; running it again resumes.
 * It stays under 240 requests a minute (the plan allows 300).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BASE = 'https://api.railradar.in/v1';
const PER_MINUTE = 240;
const WORKERS = 4;

const args = process.argv.slice(2);
const outDir = args.find((arg) => !arg.startsWith('--'));
const envIndex = args.indexOf('--env');
if (!outDir) {
  console.error('usage: node scripts/fetch-railradar-stations.mjs <out-dir> [--env path/to/.env]');
  process.exit(1);
}
let key = process.env.RAILRADAR_API_KEY?.trim();
if (!key && envIndex >= 0 && args[envIndex + 1]) {
  const line = readFileSync(args[envIndex + 1], 'utf8').split(/\r?\n/).find((l) => l.startsWith('RAILRADAR_API_KEY='));
  key = line?.slice('RAILRADAR_API_KEY='.length).trim();
}
if (!key) {
  console.error('RAILRADAR_API_KEY is not set');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let nextSlot = Date.now();
let requests = 0;

/** One GET, paced across all workers, retried on 429 or 5xx. */
async function get(path) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slot = Math.max(nextSlot, Date.now());
    nextSlot = slot + 60_000 / PER_MINUTE;
    await sleep(slot - Date.now());
    requests += 1;
    const response = await fetch(`${BASE}${path}`, { headers: { authorization: `Bearer ${key}`, 'x-api-key': key, accept: 'application/json' } });
    if (response.status === 429 || response.status >= 500) {
      const wait = Number(response.headers.get('retry-after')) * 1000 || 5000 * (attempt + 1);
      await sleep(wait);
      continue;
    }
    const body = await response.json().catch(() => null);
    if (!response.ok || !body?.success) throw new Error(`${path}: HTTP ${response.status} ${body?.error?.message ?? ''}`.trim());
    return body;
  }
  throw new Error(`${path}: gave up after retries`);
}

const compressedPath = join(outDir, 'compressed.json');
if (!existsSync(compressedPath)) {
  writeFileSync(compressedPath, JSON.stringify(await get('/lookup/stations/compressed')));
}
const compressed = JSON.parse(readFileSync(compressedPath, 'utf8'));
const active = Number(compressed.meta?.activeStationCount);
const all = args.includes('--all');
const listed = String(compressed.data).split('\n');
let codes = (all ? listed : listed.slice(0, active))
  .map((line) => line.slice(0, line.indexOf('|')).trim().toUpperCase())
  .filter(Boolean);
if (all) {
  // NTES (Indian Railways' own tracking) knows a few codes the list doesn't.
  const ntesPath = join(outDir, 'ntes.json');
  if (!existsSync(ntesPath)) writeFileSync(ntesPath, JSON.stringify(await get('/lookup/stations/ntes')));
  const ntes = JSON.parse(readFileSync(ntesPath, 'utf8')).data ?? {};
  codes = [...new Set([...codes, ...Object.keys(ntes).map((code) => code.trim().toUpperCase())])];
}

const coordsPath = join(outDir, 'coordinates.json');
const progressPath = join(outDir, 'searched.json');
const coordinates = existsSync(coordsPath) ? JSON.parse(readFileSync(coordsPath, 'utf8')) : {};
const searched = new Set(existsSync(progressPath) ? JSON.parse(readFileSync(progressPath, 'utf8')) : []);
const save = () => {
  writeFileSync(coordsPath, JSON.stringify(coordinates));
  writeFileSync(progressPath, JSON.stringify([...searched]));
};

const queue = codes.filter((code) => !coordinates[code] && !searched.has(code));
console.log(`${codes.length} ${all ? '' : 'active '}stations, ${Object.keys(coordinates).length} already placed, ${queue.length} to search`);

let done = 0;
async function worker() {
  for (;;) {
    const code = queue.shift();
    if (code === undefined) return;
    if (coordinates[code]) continue;
    try {
      const body = await get(`/lookup/search/stations?q=${encodeURIComponent(code)}&limit=50`);
      const list = Array.isArray(body.data) ? body.data : (body.data?.stations ?? []);
      for (const station of list) {
        const found = String(station?.code ?? '').toUpperCase();
        const lat = Number(station?.lat);
        const lon = Number(station?.lng ?? station?.lon);
        if (!found || !Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue;
        coordinates[found] = { name: String(station.name ?? '').trim(), lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 };
      }
      searched.add(code);
    } catch (error) {
      console.error(`${code}: ${error.message}`);
    }
    done += 1;
    if (done % 200 === 0) {
      save();
      const placed = codes.filter((c) => coordinates[c]).length;
      console.log(`${done} searched, ${requests} requests, ${placed}/${codes.length} active stations placed`);
    }
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker));
save();
const placed = codes.filter((c) => coordinates[c]).length;
const missing = codes.filter((c) => !coordinates[c]);
console.log(`done: ${requests} requests, ${placed}/${codes.length} active stations placed, ${missing.length} without coordinates`);
if (missing.length) console.log(`without coordinates (first 40): ${missing.slice(0, 40).join(' ')}`);
