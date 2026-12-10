import { describe, expect, it } from 'vitest';
import { UnsupportedCapabilityError } from '../../../src/domain/errors.js';
import { IrctcDevClient } from '../../../src/providers/irctcdev/client.js';
import { IRCTCDEV_UNSUPPORTED, IrctcDevProvider } from '../../../src/providers/irctcdev/IrctcDevProvider.js';
import { CAPABILITIES } from '../../../src/providers/RailProvider.js';
import { TestClock, fakeFetch, irctcFixture, irctcFixtureFetch, jsonResponse } from '../../helpers.js';

function provider(fetchFn: typeof fetch, now = '2026-12-10T12:30:00+05:30') {
  const clock = new TestClock(now);
  return new IrctcDevProvider(new IrctcDevClient({ baseUrl: 'https://api.irctc.dev', apiKey: 'k', fetch: fetchFn, clock }), clock);
}

describe('IrctcDevProvider', () => {
  it('supports everything except geometry, formation, PNR prediction and punctuality', () => {
    const p = provider(irctcFixtureFetch().fetch);
    expect(CAPABILITIES.filter((capability) => !p.supports(capability))).toEqual([
      'getRouteGeometry',
      'getFormation',
      'getPnrPrediction',
      'getPunctuality',
    ]);
    expect([...IRCTCDEV_UNSUPPORTED]).toHaveLength(4);
  });

  it('throws "unsupported" for those without calling the upstream', async () => {
    const { fetch, calls } = irctcFixtureFetch();
    const p = provider(fetch);
    await expect(p.getRouteGeometry('12951')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    await expect(p.getFormation('12951')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    await expect(p.getPnrPrediction('8524631907')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    await expect(p.getPunctuality('12951')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
    expect(calls).toHaveLength(0);
  });

  describe('searchTrains', () => {
    it('searches names by name', async () => {
      const { fetch, calls } = irctcFixtureFetch();
      const trains = await provider(fetch).searchTrains('duronto');
      expect(trains).toHaveLength(10);
      expect(calls[0]!.url.pathname).toBe('/api/v1/trains/search/name');
      expect(calls[0]!.url.searchParams.get('name')).toBe('duronto');
    });

    it('looks a full train number up through its schedule (name search ignores numbers)', async () => {
      const { fetch, calls } = irctcFixtureFetch();
      expect(await provider(fetch).searchTrains('12951')).toEqual([{ number: '12951', name: 'NDLS TEJAS RAJ' }]);
      expect(calls[0]!.url.pathname).toBe('/api/v1/trains/12951');
      expect(await provider(fetch).searchTrains('99999')).toEqual([]);
    });

    it('leaves a partial number to the next provider', async () => {
      const { fetch, calls } = irctcFixtureFetch();
      await expect(provider(fetch).searchTrains('129')).rejects.toBeInstanceOf(UnsupportedCapabilityError);
      expect(calls).toHaveLength(0);
    });
  });

  describe('getLiveStatus', () => {
    it('asks for the given date', async () => {
      const { fetch, calls } = irctcFixtureFetch();
      const snapshot = await provider(fetch).getLiveStatus('12951', '2026-12-10');
      expect(snapshot?.status).toBe('not_started');
      expect(calls).toHaveLength(1);
      expect(calls[0]!.url.searchParams.get('date')).toBe('2026-12-10');
    });

    it('without a date asks for today, and also for yesterday while that run may be on the way', async () => {
      const { fetch, calls } = fakeFetch((url) =>
        jsonResponse(irctcFixture(url.searchParams.get('date') === '2026-12-09' ? 'live-12627-running' : 'live-12627-not-started')),
      );
      const snapshot = await provider(fetch).getLiveStatus('12627');
      expect(calls.map((call) => call.url.searchParams.get('date'))).toEqual(['2026-12-10', '2026-12-09']);
      expect(snapshot).toMatchObject({ startDate: '2026-12-09', status: 'running' });
    });

    it('without a date keeps today\'s run when yesterday\'s is not running', async () => {
      const { fetch } = fakeFetch((url) => {
        const body = irctcFixture(url.searchParams.get('date') === '2026-12-09' ? 'live-12627-running' : 'live-12627-not-started');
        if (url.searchParams.get('date') === '2026-12-09') for (const stop of body.data.stops) stop.status = 'passed';
        return jsonResponse(body);
      });
      expect(await provider(fetch).getLiveStatus('12627')).toMatchObject({ startDate: '2026-12-10', status: 'not_started' });
    });

    it('without a date makes one call when yesterday\'s run must be over', async () => {
      const { fetch, calls } = irctcFixtureFetch();
      // 12951 runs 17:00 → 08:32: at 15:00 yesterday's run arrived more than 6 h ago.
      await provider(fetch, '2026-12-10T15:00:00+05:30').getLiveStatus('12951');
      expect(calls).toHaveLength(1);
    });
  });

  it('serves the board, stations, between, PNR and cancellations from their endpoints', async () => {
    const { fetch, calls } = irctcFixtureFetch();
    const p = provider(fetch);
    expect((await p.getStationBoard('NDLS', 4)).entries).toHaveLength(7);
    expect(await p.searchStations('new delhi')).toEqual([{ code: 'NDLS', name: 'New Delhi' }]);
    expect(await p.getTrainsBetween('MMCT', 'NDLS', '2026-12-11')).toHaveLength(1);
    expect((await p.getPnrStatus('2265248473')).trainNumber).toBe('15726');
    expect((await p.getDisruptions()).length).toBeGreaterThan(0);
    expect((await p.getTimetable('12951')).stops).toHaveLength(8);
    expect(calls.map((call) => call.url.pathname + call.url.search)).toEqual([
      '/api/v1/live/station/NDLS?hours=4',
      '/api/v1/trains/stations?q=new+delhi',
      '/api/v1/trains/search?from=MMCT&to=NDLS&date=2026-12-11',
      '/api/v1/pnr/2265248473',
      '/api/v1/trains/cancelled',
      '/api/v1/trains/12951',
    ]);
  });
});
