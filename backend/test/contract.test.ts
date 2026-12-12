/**
 * Contract test: every response the sample provider can produce, fetched
 * through the real HTTP layer, must satisfy the zod schemas of the contract.
 * The schemas are strict, so adding, renaming or dropping a field anywhere
 * (domain, provider, service, route) fails here instead of in the iOS app.
 */
import type { z } from 'zod';
import { afterEach, describe, expect, it } from 'vitest';
import { STATIONS, TRAINS } from '../src/data/directory.js';
import {
  ErrorEnvelopeSchema,
  HealthSchema,
  PnrStatusSchema,
  PunctualitySchema,
  CreatedShareSchema,
  ShareSchema,
  StationBoardSchema,
  StationSearchSchema,
  TrainSchema,
  TrainSearchSchema,
  TrainsBetweenSchema,
  WeatherSchema,
  envelopeOf,
} from '../src/domain/contract.js';
import { SAMPLE_BOARDS, SAMPLE_CONNECTIONS, SAMPLE_PNRS } from '../src/providers/sample/data.js';
import { SAMPLE_TRAIN_NUMBERS } from '../src/providers/sample/SampleProvider.js';
import { exportPKCS8, generateKeyPair } from 'jose';
import { createTestApp, type TestApp } from './http/testApp.js';
import { fakeFetch, jsonResponse, weatherKitAnswer } from './helpers.js';

/** Around the clock, including both sides of IST midnight and of UTC midnight. */
const CLOCKS = [
  '2026-12-09T22:10:00+05:30',
  '2026-12-09T23:59:59+05:30',
  '2026-12-10T00:00:00+05:30',
  '2026-12-10T03:07:41+05:30',
  '2026-12-10T05:30:00+05:30',
  '2026-12-31T23:30:00+05:30',
  '2028-02-29T12:00:00+05:30',
];

let current: TestApp | undefined;

afterEach(async () => {
  await current?.app.close();
  current = undefined;
});

/** GETs `path`, expects 200 and validates the whole body against `schema`. Returns `data`. */
async function expectContract<T extends z.ZodType>(test: TestApp, path: string, schema: T): Promise<z.infer<T>> {
  const response = await test.get(path);
  expect(response.status, `${path} → ${JSON.stringify(response.body)}`).toBe(200);
  const parsed = envelopeOf(schema).safeParse(response.body);
  expect(parsed.error?.issues, `${path} does not match the contract`).toBeUndefined();
  // Strict parsing strips nothing: what the app receives is exactly what the schema describes.
  expect(parsed.data).toEqual(response.body);
  expect(response.body.meta.source).toBe('sample');
  return response.body.data;
}

describe.each(CLOCKS)('sample provider contract at %s', (now) => {
  const start = (): TestApp => (current = createTestApp({}, {}, now));

  it('health', async () => {
    const response = await start().get('/health');
    expect(HealthSchema.parse(response.body)).toEqual(response.body);
  });

  it.each(SAMPLE_TRAIN_NUMBERS)('train %s', async (number) => {
    const test = start();
    const train = await expectContract(test, `/v1/trains/${number}`, TrainSchema);

    // Exactly one stop is "next" unless the train has arrived, when all are "departed".
    const nextCount = train.stops.filter((stop) => stop.status === 'next').length;
    if (train.live?.status === 'arrived') {
      expect(train.stops.every((stop) => stop.status === 'departed')).toBe(true);
    } else {
      expect(nextCount).toBe(1);
    }
    // The first stop has no arrival, the last no departure, and times only move forward.
    expect(train.stops[0]).toMatchObject({ scheduledArrival: null, expectedArrival: null });
    expect(train.stops.at(-1)).toMatchObject({ scheduledDeparture: null, expectedDeparture: null });
    const times = train.stops.flatMap((stop) => [stop.scheduledArrival, stop.scheduledDeparture]).filter((time) => time !== null);
    expect(times).toEqual([...times].sort());
    // The date is the day of the first departure.
    expect(train.stops[0]?.scheduledDeparture?.slice(0, 10)).toBe(train.date);
    // The live codes name stops of this very response.
    if (train.live) {
      const codes = train.stops.map((stop) => stop.code);
      expect(codes).toContain(train.live.lastStationCode);
      expect(codes).toContain(train.live.nextStationCode);
    }

    // The same train asked for with an explicit date, on and off its run date.
    await expectContract(test, `/v1/trains/${number}?date=${train.date}`, TrainSchema);
    await expectContract(test, `/v1/trains/${number}?date=2026-06-15`, TrainSchema);
  });

  it.each(SAMPLE_TRAIN_NUMBERS)('punctuality of %s', async (number) => {
    await expectContract(start(), `/v1/trains/${number}/punctuality`, PunctualitySchema);
  });

  it.each(SAMPLE_PNRS.map((ticket) => ticket.pnr))('PNR %s', async (pnr) => {
    // The chance is off by default (PNR_PREDICTION=off) and only ever asked for when someone is still waiting.
    expect((await expectContract(start(), `/v1/pnr/${pnr}`, PnrStatusSchema)).confirmationChance).toBeNull();
    await current?.app.close();
    current = createTestApp({ PNR_PREDICTION: 'on' }, {}, now);
    const status = await expectContract(current, `/v1/pnr/${pnr}`, PnrStatusSchema);
    const allConfirmed = status.passengers.every((passenger) => passenger.confirmed);
    if (allConfirmed) expect(status.confirmationChance).toBeNull();
    else expect(status.confirmationChance).not.toBeNull();
  });

  it.each(Object.keys(SAMPLE_BOARDS))('station board of %s', async (code) => {
    const test = start();
    for (const type of ['departures', 'arrivals']) {
      for (const hours of [2, 4, 8]) {
        await expectContract(test, `/v1/stations/${code}/board?type=${type}&hours=${hours}`, StationBoardSchema);
      }
    }
    await expectContract(test, `/v1/stations/${code}/board`, StationBoardSchema);
  });

  it.each(Object.keys(SAMPLE_CONNECTIONS))('trains between %s', async (pair) => {
    const [from, to] = pair.split('-');
    const test = start();
    const trains = await expectContract(test, `/v1/trains/between?from=${from}&to=${to}&date=2026-12-09`, TrainsBetweenSchema);
    expect(trains.length).toBeGreaterThan(0);
    await expectContract(test, `/v1/trains/between?from=${from}&to=${to}`, TrainsBetweenSchema);
  });

  it('searches', async () => {
    const test = start();
    for (const q of ['raj', '12', 'express', 'zz']) {
      await expectContract(test, `/v1/trains/search?q=${q}`, TrainSearchSchema);
    }
    for (const q of ['de', 'jn', 'NDLS', 'zz']) {
      await expectContract(test, `/v1/stations/search?q=${q}`, StationSearchSchema);
    }
  });

  it('shares', async () => {
    const test = start();
    const date = now.slice(0, 10);
    const created = await test.app.inject({
      method: 'POST',
      url: '/v1/shares',
      payload: { name: 'Aarav', trips: [{ trainNumber: '12952', date, fromCode: 'NDLS', toCode: 'MMCT' }] },
    });
    expect(created.statusCode).toBe(201);
    const body = envelopeOf(CreatedShareSchema).parse(created.json());
    expect(body).toEqual(created.json());
    await expectContract(test, `/v1/shares/${body.data.code}`, ShareSchema);

    const updated = await test.app.inject({
      method: 'PUT',
      url: `/v1/shares/${body.data.code}`,
      headers: { 'x-share-key': body.data.key },
      payload: { name: 'Aarav', trips: [] },
    });
    expect(envelopeOf(ShareSchema).parse(updated.json())).toEqual(updated.json());
  });

  it('weather (not in the envelope)', async () => {
    const key = await exportPKCS8((await generateKeyPair('ES256', { extractable: true })).privateKey);
    const weatherKit = fakeFetch(() => jsonResponse(weatherKitAnswer()));
    current = createTestApp(
      { WEATHERKIT_KEY_ID: 'WK12345678', WEATHERKIT_SERVICE_ID: 'in.co.trainy.weather', WEATHERKIT_PRIVATE_KEY: key },
      { fetch: weatherKit.fetch },
      now,
    );
    for (const hours of ['true', 'false']) {
      const response = await current.get(`/v1/weather?lat=19.07&lon=72.88&hours=${hours}`);
      expect(response.status).toBe(200);
      const parsed = WeatherSchema.safeParse(response.body);
      expect(parsed.error?.issues).toBeUndefined();
      expect(parsed.data).toEqual(response.body);
    }
  });

  it('errors', async () => {
    const test = start();
    for (const path of ['/v1/trains/99999', '/v1/trains/x', '/v1/pnr/1111111111', '/v1/stations/XYZ/board', '/v1/shares/ZZZZZZ', '/nope']) {
      const response = await test.get(path);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(ErrorEnvelopeSchema.parse(response.body)).toEqual(response.body);
    }
  });
});

describe('sample directory', () => {
  it('has about 25 well-known trains and 40 major stations, each matching the contract', () => {
    expect(TRAINS.length).toBeGreaterThanOrEqual(25);
    expect(STATIONS.length).toBeGreaterThanOrEqual(40);
    expect(TrainSearchSchema.parse([...TRAINS])).toEqual(TRAINS);
    expect(StationSearchSchema.parse([...STATIONS])).toEqual(STATIONS);
    expect(new Set(TRAINS.map((train) => train.number)).size).toBe(TRAINS.length);
    expect(new Set(STATIONS.map((station) => station.code)).size).toBe(STATIONS.length);
  });
});
