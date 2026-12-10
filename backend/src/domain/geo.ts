import type { LonLat } from './contract.js';

/** True for a finite `[lon, lat]` pair inside the valid ranges. */
export function isLonLat(value: unknown): value is LonLat {
  if (!Array.isArray(value) || value.length < 2) return false;
  const [lon, lat] = value as unknown[];
  return (
    typeof lon === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lon) &&
    Number.isFinite(lat) &&
    Math.abs(lon) <= 180 &&
    Math.abs(lat) <= 90
  );
}

/**
 * Thins a polyline to at most `maxPoints` by keeping evenly spaced points,
 * always including both ends. Track geometry can run to tens of thousands of
 * points, far more than a phone map needs.
 */
export function thinRoute(points: readonly LonLat[], maxPoints: number): LonLat[] {
  if (maxPoints < 2 || points.length <= maxPoints) return [...points];
  const step = (points.length - 1) / (maxPoints - 1);
  const result: LonLat[] = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const point = points[Math.round(i * step)];
    if (point) result.push(point);
  }
  return result;
}
