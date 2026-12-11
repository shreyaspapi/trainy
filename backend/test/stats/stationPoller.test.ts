import { describe, expect, it, vi } from 'vitest';
import { directoryStation, knownStationName, stationRefFor } from '../../src/data/directory.js';
import { regionOf } from '../../src/data/regions.js';
import { STATION_ROWS } from '../../src/data/stations.generated.js';
import type { RailService } from '../../src/services/RailService.js';
import { HUB_STATIONS, StationBoardPoller } from '../../src/stats/StationBoardPoller.js';

describe('station directory', () => {
  it("knows India's active stations, most with coordinates", () => {
    const ndls = directoryStation('ndls');
    expect(ndls).toMatchObject({ code: 'NDLS', name: 'New Delhi' });
    expect(ndls?.lat).toBeCloseTo(28.64, 1);
    expect(ndls?.lon).toBeCloseTo(77.22, 1);
    expect(directoryStation('NOPE1')).toBeNull();
  });

  it('holds every RailRadar station code, active or not', () => {
    const rows = STATION_ROWS.trim().split('\n');
    expect(rows.length).toBeGreaterThan(12_000);
    expect(rows.filter((row) => row.endsWith('|1')).length).toBeGreaterThan(8_500);
    expect(directoryStation('NDLS')?.active).toBe(true);
    const shed = directoryStation('ABEC');
    expect(shed?.active).toBe(false);
    expect(shed?.name).toBeTruthy();
  });

  it('lists renamed stations under their current codes', () => {
    for (const code of ['MMCT', 'CSMT', 'PRYJ', 'VGLJ', 'RKMP', 'AYC']) {
      const station = directoryStation(code);
      expect(station, code).not.toBeNull();
      expect(station?.lat, code).not.toBeNull();
    }
    expect(directoryStation('MMCT')?.name).toBe('Mumbai Central');
  });

  it('prefers the curated names and puts small stations in title case', () => {
    expect(knownStationName('SBC')).toBe('KSR Bengaluru');
    expect(stationRefFor('kota')).toEqual({ code: 'KOTA', name: 'Kota Jn' });
    const katra = directoryStation('SVDK');
    expect(katra?.name).toBe('Shri Mata Vaishno Devi Katra');
    expect(directoryStation('INDB')?.name).toBe('Indore Jn');
  });

  it('places a station without given coordinates from the directory', () => {
    // Badhal, Rajasthan: not in the region table, placed by its directory coordinates.
    const code = 'BDHL';
    expect(directoryStation(code)?.lat).not.toBeNull();
    expect(regionOf(code, null, null)).not.toBeNull();
    expect(regionOf('NOPE1', null, null)).toBeNull();
  });

  it('has a position for every hub station', () => {
    for (const code of HUB_STATIONS) expect(directoryStation(code)?.lat ?? null, code).not.toBeNull();
  });
});

describe('StationBoardPoller', () => {
  const fakeRail = () => {
    const getStationBoard = vi.fn(async () => ({}) as never);
    return { rail: { getStationBoard } as unknown as RailService, getStationBoard };
  };

  it('reads each station in turn and wraps around', async () => {
    const { rail, getStationBoard } = fakeRail();
    const poller = new StationBoardPoller({ rail, stations: ['ndls', 'MMCT', 'NDLS', ' '], cycleMinutes: 60 });
    // Duplicates and blanks dropped: two stations, one every 30 minutes.
    expect(poller.intervalMs).toBe(30 * 60_000);
    await poller.tick();
    await poller.tick();
    await poller.tick();
    expect(getStationBoard.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['NDLS', 'MMCT', 'NDLS']);
  });

  it('never throws when a board fails', async () => {
    const getStationBoard = vi.fn(async () => {
      throw new Error('upstream down');
    });
    const poller = new StationBoardPoller({ rail: { getStationBoard } as unknown as RailService, stations: ['NDLS'], cycleMinutes: 60 });
    await expect(poller.tick()).resolves.toBeUndefined();
  });

  it('is off with a zero cycle or no stations', () => {
    const { rail } = fakeRail();
    expect(new StationBoardPoller({ rail, cycleMinutes: 0 }).intervalMs).toBe(0);
    expect(new StationBoardPoller({ rail, stations: [], cycleMinutes: 60 }).intervalMs).toBe(0);
    // The built-in hubs over three hours: one board every three minutes.
    expect(new StationBoardPoller({ rail, cycleMinutes: 180 }).intervalMs).toBe((180 * 60_000) / HUB_STATIONS.length);
  });
});
