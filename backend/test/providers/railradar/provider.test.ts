/** Checks that each provider method asks the documented endpoint with the documented parameters. */
import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../src/domain/errors.js';
import type { RailProvider } from '../../../src/providers/RailProvider.js';
import { RailRadarClient } from '../../../src/providers/railradar/client.js';
import { RailRadarProvider } from '../../../src/providers/railradar/RailRadarProvider.js';
import { errorEnvelope, fakeFetch, jsonResponse, railRadarFixtureFetch } from '../../helpers.js';

function setup() {
  const { fetch, calls } = railRadarFixtureFetch();
  const client = new RailRadarClient({ baseUrl: 'https://api.railradar.in/v1', apiKey: 'rg_test', fetch, retryDelayMs: 0 });
  const provider = new RailRadarProvider(client);
  const lastUrl = (): string => {
    const url = calls.at(-1)!.url;
    return `${url.pathname}${url.search}`;
  };
  return { provider, calls, lastUrl };
}

describe('RailRadarProvider', () => {
  it('identifies itself and sets no cache cap', () => {
    const { provider } = setup();
    expect(provider.name).toBe('railradar');
    expect((provider as RailProvider).maxCacheTtlMs).toBeUndefined();
  });

  it('searches trains and stations', async () => {
    const { provider, lastUrl } = setup();
    expect(await provider.searchTrains('raj dhani')).toEqual([
      { number: '12952', name: 'New Delhi - Mumbai Central Tejas Rajdhani Express' },
    ]);
    expect(lastUrl()).toBe('/v1/lookup/search/trains?q=raj+dhani&limit=10');

    expect(await provider.searchStations('delhi')).toEqual([{ code: 'NDLS', name: 'New Delhi' }]);
    expect(lastUrl()).toBe('/v1/lookup/search/stations?q=delhi&limit=10');
  });

  it('fetches the timetable with the full route, in one request', async () => {
    const { provider, lastUrl } = setup();
    const timetable = await provider.getTimetable('12919');
    expect(timetable.stops.map((stop) => stop.code)).toEqual(['DADN', 'INDB']);
    expect(lastUrl()).toBe('/v1/trains/12919');
  });

  it('fetches route geometry as GeoJSON', async () => {
    const { provider, lastUrl } = setup();
    expect(await provider.getRouteGeometry('12919')).toHaveLength(3);
    expect(lastUrl()).toBe('/v1/trains/12919/route?format=geojson');
  });

  it('fetches live status for a date, or lets the upstream pick the current run', async () => {
    const { provider, lastUrl } = setup();
    expect((await provider.getLiveStatus('12919', '2026-11-02'))?.status).toBe('running');
    expect(lastUrl()).toBe('/v1/trains/12919/live?date=2026-11-02&haltsOnly=true&includeCoordinates=true');

    await provider.getLiveStatus('12919');
    expect(lastUrl()).toBe('/v1/trains/12919/live?haltsOnly=true&includeCoordinates=true');
  });

  it('fetches the formation and the coach position at a station', async () => {
    const { provider, lastUrl } = setup();
    expect(await provider.getFormation('12952')).toHaveLength(23);
    expect(lastUrl()).toBe('/v1/trains/12952/coaches');

    expect((await provider.getCoachPosition('12952', 'BRC')).platform).toBe('1');
    expect(lastUrl()).toBe('/v1/trains/12952/coaches/BRC');
  });

  it('fetches PNR status and prediction', async () => {
    const { provider, lastUrl } = setup();
    expect((await provider.getPnrStatus('1234567890')).trainNumber).toBe('12951');
    expect(lastUrl()).toBe('/v1/pnr/1234567890');

    expect(await provider.getPnrPrediction('1234567890')).toBe(0.85);
    expect(lastUrl()).toBe('/v1/pnr/1234567890/prediction');
  });

  it('fetches the station board for a number of hours', async () => {
    const { provider, lastUrl } = setup();
    expect((await provider.getStationBoard('INDB', 8)).entries).toHaveLength(3);
    expect(lastUrl()).toBe('/v1/stations/INDB/live?hours=8');
  });

  it('fetches trains between two stations on a date', async () => {
    const { provider, lastUrl } = setup();
    const trains = await provider.getTrainsBetween('UJN', 'INDB', '2026-11-03');
    expect(trains[0]?.departure).toBe('2026-11-03T03:05:00+05:30');
    expect(lastUrl()).toBe('/v1/trains/between/UJN/INDB?date=2026-11-03');
  });

  it('fetches punctuality and network-wide disruptions', async () => {
    const { provider, lastUrl } = setup();
    expect((await provider.getPunctuality('12002')).averageDelayMinutes).toBe(24);
    expect(lastUrl()).toBe('/v1/trains/12002/delay');

    expect(await provider.getDisruptions()).toHaveLength(1);
    expect(lastUrl()).toBe('/v1/trains/exceptions?type=all');
  });

  it('makes exactly one upstream request per call and sends nothing personal', async () => {
    const { provider, calls } = setup();
    await provider.getTimetable('12919');
    await provider.getPnrStatus('1234567890');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      const headers = new Headers(call.init?.headers);
      expect([...headers.keys()].sort()).toEqual(['accept', 'authorization']);
      expect(call.init?.body).toBeUndefined();
    }
  });

  it('passes typed errors through', async () => {
    const { fetch } = fakeFetch(() => jsonResponse(errorEnvelope('TRAIN_NOT_FOUND'), 404));
    const provider = new RailRadarProvider(new RailRadarClient({ baseUrl: 'https://api.railradar.in/v1', apiKey: 'k', fetch }));
    await expect(provider.getTimetable('00000')).rejects.toBeInstanceOf(NotFoundError);
  });
});
