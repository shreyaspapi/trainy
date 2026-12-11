import { exportPKCS8, generateKeyPair, jwtVerify, decodeProtectedHeader, type CryptoKey } from 'jose';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ErrorEnvelopeSchema, WeatherSchema } from '../../src/domain/contract.js';
import { loggableUrl } from '../../src/http/app.js';
import { WEATHER_ATTRIBUTION, WeatherService, conditionName, type WeatherKitKey } from '../../src/weather/WeatherService.js';
import { MINUTE, TestClock, fakeFetch, jsonResponse, weatherKitAnswer } from '../helpers.js';
import { createTestApp, type TestApp } from '../http/testApp.js';

const NOW = '2026-12-10T12:20:00+05:30';

describe('WeatherService', () => {
  let key: WeatherKitKey;
  let publicKey: CryptoKey;

  beforeAll(async () => {
    const pair = await generateKeyPair('ES256', { extractable: true });
    publicKey = pair.publicKey;
    key = { teamId: 'FYS9RNAGTV', serviceId: 'in.co.trainy.weather', keyId: 'WK12345678', privateKey: await exportPKCS8(pair.privateKey) };
  });

  const build = (answer: () => Response = () => jsonResponse(weatherKitAnswer())) => {
    const clock = new TestClock(NOW);
    const fake = fakeFetch(() => answer());
    return { clock, calls: fake.calls, weather: new WeatherService({ key, clock, fetch: fake.fetch }) };
  };

  it('asks WeatherKit with a developer token for the rounded position, 10 days of hours from this hour', async () => {
    const { calls, weather, clock } = build();
    await weather.weather(19.07283, 72.88261, true);
    expect(calls).toHaveLength(1);
    const url = calls[0]!.url;
    expect(`${url.origin}${url.pathname}`).toBe('https://weatherkit.apple.com/api/v1/weather/en/19.07/72.88');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      dataSets: 'currentWeather,forecastHourly',
      timezone: 'Asia/Kolkata',
      hourlyStart: '2026-12-10T06:00:00Z',
      hourlyEnd: '2026-12-20T06:00:00Z',
    });
    const jwt = (calls[0]!.init!.headers as Record<string, string>).authorization!.replace(/^Bearer /, '');
    expect(decodeProtectedHeader(jwt)).toEqual({ alg: 'ES256', kid: 'WK12345678', id: 'FYS9RNAGTV.in.co.trainy.weather' });
    const { payload } = await jwtVerify(jwt, publicKey, { currentDate: new Date(clock.now()) });
    const iat = Math.floor(clock.now() / 1000);
    expect(payload).toEqual({ iss: 'FYS9RNAGTV', sub: 'in.co.trainy.weather', iat, exp: iat + 3600 });
  });

  it('answers the contract shape, Celsius and chances as WeatherKit gives them', async () => {
    const { weather } = build();
    const answer = await weather.weather(19.07, 72.88, true);
    expect(answer).toEqual({
      current: { celsius: 27.1, conditionCode: 'PartlyCloudy', condition: 'Partly Cloudy', precipitationIntensity: 0 },
      hours: [
        { date: '2026-12-10T11:30:00+05:30', celsius: 27, conditionCode: 'MostlyClear', condition: 'Mostly Clear', precipitationChance: 0 },
        { date: '2026-12-10T12:30:00+05:30', celsius: 27.5, conditionCode: 'MixedRainAndSnow', condition: 'Rain and Snow', precipitationChance: 0.12 },
        { date: '2026-12-10T13:30:00+05:30', celsius: 26, conditionCode: 'Drizzle', condition: 'Drizzle', precipitationChance: 0.6 },
      ],
      attribution: WEATHER_ATTRIBUTION,
    });
    expect(WeatherSchema.parse(answer)).toEqual(answer);
    expect((await weather.weather(19.07, 72.88, false)).hours).toEqual([]);
  });

  it('caches each rounded position for 20 minutes, shared by hours=true and hours=false, and drops hours that are over', async () => {
    const { calls, weather, clock } = build();
    await weather.weather(19.071, 72.881, true);
    await weather.weather(19.074, 72.879, false);
    await Promise.all([weather.weather(28.61, 77.21, true), weather.weather(28.61, 77.21, true)]);
    expect(calls).toHaveLength(2);
    clock.advance(19 * MINUTE);
    // 12:39 IST: the 11:30 hour is over.
    expect((await weather.weather(19.07, 72.88, true)).hours.map((hour) => hour.date)).toEqual([
      '2026-12-10T12:30:00+05:30',
      '2026-12-10T13:30:00+05:30',
    ]);
    expect(calls).toHaveLength(2);
    clock.advance(2 * MINUTE);
    await weather.weather(19.07, 72.88, true);
    expect(calls).toHaveLength(3);
  });

  it('serves the last answer when WeatherKit fails, and 503 when there is none', async () => {
    let status = 200;
    const { weather, clock } = build(() => (status === 200 ? jsonResponse(weatherKitAnswer()) : new Response('', { status })));
    await weather.weather(19.07, 72.88, true);
    status = 500;
    clock.advance(25 * MINUTE);
    expect((await weather.weather(19.07, 72.88, false)).current.celsius).toBe(27.1);
    await expect(weather.weather(12.97, 77.59, true)).rejects.toMatchObject({ code: 'upstream_unavailable' });
  });

  it('refuses an answer it cannot read', async () => {
    const { weather } = build(() => jsonResponse({ currentWeather: { temperature: 'hot' } }));
    await expect(weather.weather(19.07, 72.88, true)).rejects.toMatchObject({ code: 'upstream_unavailable' });
  });

  it('names conditions', () => {
    expect(conditionName('PartlyCloudy')).toBe('Partly Cloudy');
    expect(conditionName('IsolatedThunderstorms')).toBe('Isolated Thunderstorms');
    expect(conditionName('Clear')).toBe('Clear');
    expect(conditionName('Smoky')).toBe('Smoke');
    expect(conditionName('MixedRainAndSleet')).toBe('Rain and Sleet');
  });
});

describe('GET /v1/weather', () => {
  let test: TestApp | undefined;
  afterEach(async () => {
    await test?.app.close();
    test = undefined;
  });

  it('answers 503 when WeatherKit is not set up', async () => {
    test = createTestApp({}, {}, NOW);
    const response = await test.get('/v1/weather?lat=19.07&lon=72.88');
    expect(response).toEqual({ status: 503, body: { error: { code: 'upstream_unavailable', message: 'Weather is not set up on this server.' } } });
  });

  it.each([
    ['/v1/weather?lon=72.88', 'The lat is required.'],
    ['/v1/weather?lat=19.07', 'The lon is required.'],
    ['/v1/weather?lat=north&lon=72.88', 'The lat must be a number.'],
    ['/v1/weather?lat=91&lon=72.88', 'The lat must be between -90 and 90.'],
    ['/v1/weather?lat=19&lon=-181', 'The lon must be between -180 and 180.'],
    ['/v1/weather?lat=19&lon=72&hours=yes', 'The hours must be true or false.'],
  ])('refuses %s', async (path, message) => {
    test = createTestApp({}, {}, NOW);
    const response = await test.get(path);
    expect(response).toEqual({ status: 400, body: { error: { code: 'bad_request', message } } });
    ErrorEnvelopeSchema.parse(response.body);
  });

  it('answers from WeatherKit through the real container, and keeps the position out of the log', async () => {
    const pair = await generateKeyPair('ES256', { extractable: true });
    const fake = fakeFetch(() => jsonResponse(weatherKitAnswer()));
    test = createTestApp(
      { WEATHERKIT_KEY_ID: 'WK12345678', WEATHERKIT_SERVICE_ID: 'in.co.trainy.weather', WEATHERKIT_PRIVATE_KEY: await exportPKCS8(pair.privateKey) },
      { fetch: fake.fetch },
      NOW,
    );
    const response = await test.get('/v1/weather?lat=-33.87&lon=151.21&hours=false');
    expect(response.status).toBe(200);
    expect(WeatherSchema.parse(response.body)).toEqual(response.body);
    expect(response.body.hours).toEqual([]);
    expect(fake.calls[0]!.url.pathname).toBe('/api/v1/weather/en/-33.87/151.21');
    expect(loggableUrl('/v1/weather?lat=-33.87&lon=151.21&hours=false')).toBe('/v1/weather');
    expect(loggableUrl('/v1/live-updates/abc:DEF_123')).toBe('/v1/live-updates/:token');
  });
});
