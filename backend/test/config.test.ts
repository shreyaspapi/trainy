import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadConfig } from '../src/config.js';

const SERVICE_ACCOUNT = {
  type: 'service_account',
  project_id: 'trainy-app',
  private_key_id: 'abc123',
  private_key: '-----BEGIN PRIVATE KEY-----\nFCM\n-----END PRIVATE KEY-----\n',
  client_email: 'fcm@trainy-app.iam.gserviceaccount.com',
  token_uri: 'https://oauth2.googleapis.com/token',
};

describe('loadConfig', () => {
  it('has working defaults: sample provider, port 8787, budget 100,000', () => {
    expect(loadConfig({})).toEqual({
      port: 8787,
      host: '0.0.0.0',
      railradarApiKey: undefined,
      railradarBaseUrl: 'https://api.railradar.in/v1',
      monthlyBudget: 100_000,
      upstreamTimeoutMs: 8000,
      upstreamPerMinute: 300,
      paceBurst: undefined,
      irctcdev: {
        apiKeys: [],
        baseUrl: 'https://api.irctc.dev',
        monthlyBudget: 10_000,
        timeoutMs: 5000,
        perMinute: 10,
        paceBurst: undefined,
      },
      providerOrder: ['irctcdev', 'railradar'],
      providerOrderOverrides: {},
      enrich: true,
      stationPoll: { cycleMinutes: 720, stations: undefined },
      circuitFailures: 3,
      circuitCooldownMs: 60_000,
      production: false,
      liveRefresh: { baseMs: 300_000, maxMs: 900_000, longStretchMs: 2_700_000, leadMs: 1_800_000 },
      pnrPrediction: false,
      cacheMaxEntries: 20_000,
      rateLimitPerMinute: 300,
      trustProxy: false,
      dataDir: './data',
      logLevel: 'info',
      apple: { audiences: ['in.co.trainy.app', 'XTL-FYS9RNAGTV.in.co.trainy.app'], signInKey: undefined, services: undefined },
      push: { apnsKey: undefined, topic: 'in.co.trainy.app', fcm: undefined, maxRuns: 300, registrationsPerMinute: 30 },
      weather: { key: undefined },
    });
  });

  it('reads every variable', () => {
    expect(
      loadConfig({
        PORT: '9000',
        RAILRADAR_API_KEY: ' rg_live_abc ',
        RAILRADAR_BASE_URL: 'http://localhost:4010/v1',
        RAILRADAR_MONTHLY_BUDGET: '30000',
        RAILRADAR_TIMEOUT_MS: '2500',
        RAILRADAR_PER_MINUTE: '60',
        RAILRADAR_PACE_BURST: '500',
        IRCTCDEV_API_KEY: ' id_test_key ',
        IRCTCDEV_API_KEY_2: ' id_test_key_2 ',
        IRCTCDEV_BASE_URL: 'http://localhost:4011',
        IRCTCDEV_MONTHLY_BUDGET: '100000',
        IRCTCDEV_TIMEOUT_MS: '3000',
        IRCTCDEV_PER_MINUTE: '30',
        IRCTCDEV_PACE_BURST: '1000',
        PROVIDER_ORDER: ' RailRadar , irctcdev,railradar',
        PROVIDER_ORDER_LIVE: 'irctcdev',
        PROVIDER_ORDER_SEARCH: 'railradar,irctcdev',
        PROVIDER_ENRICH: 'false',
        STATION_POLL_CYCLE_MINUTES: '240',
        STATION_POLL_STATIONS: ' ndls, MMCT ,,',
        CIRCUIT_FAILURES: '5',
        CIRCUIT_COOLDOWN_SECONDS: '120',
        NODE_ENV: 'production',
        LIVE_REFRESH_SECONDS: '120',
        LIVE_REFRESH_MAX_SECONDS: '600',
        LIVE_LONG_STRETCH_MINUTES: '60',
        LIVE_LEAD_MINUTES: '20',
        PNR_PREDICTION: 'on',
        CACHE_MAX_ENTRIES: '50000',
        RATE_LIMIT_PER_MINUTE: '0',
        TRUST_PROXY: 'true',
        DATA_DIR: '/var/lib/trainy',
        LOG_LEVEL: 'debug',
        APPLE_AUDIENCES: ' in.co.trainy.app , in.co.trainy.app.beta',
        APPLE_SERVICES_ID: 'in.co.trainy.signin',
        APPLE_SERVICES_REDIRECT_URI: 'https://staging.trainy.co.in/v1/auth/apple/android',
        APPLE_TEAM_ID: 'FYS9RNAGTV',
        APPLE_SIGNIN_KEY_ID: 'ABC123DEFG',
        APPLE_SIGNIN_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nMIGT\\n-----END PRIVATE KEY-----',
        APNS_KEY_ID: 'PUSH123456',
        APNS_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nAPNS\\n-----END PRIVATE KEY-----',
        APNS_TOPIC: 'in.co.trainy.app.beta',
        FCM_SERVICE_ACCOUNT: JSON.stringify(SERVICE_ACCOUNT),
        WEATHERKIT_KEY_ID: 'WK12345678',
        WEATHERKIT_SERVICE_ID: 'in.co.trainy.weather',
        WEATHERKIT_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nWEATHER\\n-----END PRIVATE KEY-----',
        PUSH_MAX_RUNS: '50',
        PUSH_REGISTRATIONS_PER_MINUTE: '0',
      }),
    ).toEqual({
      port: 9000,
      host: '0.0.0.0',
      railradarApiKey: 'rg_live_abc',
      railradarBaseUrl: 'http://localhost:4010/v1',
      monthlyBudget: 30000,
      upstreamTimeoutMs: 2500,
      upstreamPerMinute: 60,
      paceBurst: 500,
      irctcdev: {
        apiKeys: ['id_test_key', 'id_test_key_2'],
        baseUrl: 'http://localhost:4011',
        monthlyBudget: 100_000,
        timeoutMs: 3000,
        perMinute: 30,
        paceBurst: 1000,
      },
      providerOrder: ['railradar', 'irctcdev'],
      providerOrderOverrides: {
        getLiveStatus: ['irctcdev'],
        searchTrains: ['railradar', 'irctcdev'],
        searchStations: ['railradar', 'irctcdev'],
      },
      enrich: false,
      stationPoll: { cycleMinutes: 240, stations: ['NDLS', 'MMCT'] },
      circuitFailures: 5,
      circuitCooldownMs: 120_000,
      production: true,
      liveRefresh: { baseMs: 120_000, maxMs: 600_000, longStretchMs: 3_600_000, leadMs: 1_200_000 },
      pnrPrediction: true,
      cacheMaxEntries: 50_000,
      rateLimitPerMinute: 0,
      trustProxy: true,
      dataDir: '/var/lib/trainy',
      logLevel: 'debug',
      apple: {
        audiences: ['in.co.trainy.app', 'in.co.trainy.app.beta', 'in.co.trainy.signin'],
        signInKey: { teamId: 'FYS9RNAGTV', keyId: 'ABC123DEFG', privateKey: '-----BEGIN PRIVATE KEY-----\nMIGT\n-----END PRIVATE KEY-----' },
        services: { id: 'in.co.trainy.signin', redirectUri: 'https://staging.trainy.co.in/v1/auth/apple/android' },
      },
      push: {
        apnsKey: { keyId: 'PUSH123456', teamId: 'FYS9RNAGTV', privateKey: '-----BEGIN PRIVATE KEY-----\nAPNS\n-----END PRIVATE KEY-----' },
        topic: 'in.co.trainy.app.beta',
        fcm: {
          projectId: 'trainy-app',
          clientEmail: 'fcm@trainy-app.iam.gserviceaccount.com',
          privateKey: '-----BEGIN PRIVATE KEY-----\nFCM\n-----END PRIVATE KEY-----\n',
          privateKeyId: 'abc123',
          tokenUri: 'https://oauth2.googleapis.com/token',
        },
        maxRuns: 50,
        registrationsPerMinute: 0,
      },
      weather: {
        key: {
          teamId: 'FYS9RNAGTV',
          serviceId: 'in.co.trainy.weather',
          keyId: 'WK12345678',
          privateKey: '-----BEGIN PRIVATE KEY-----\nWEATHER\n-----END PRIVATE KEY-----',
        },
      },
    });
  });

  it('reads the FCM service account as JSON or base64, and never echoes a bad one', () => {
    const base64 = Buffer.from(JSON.stringify(SERVICE_ACCOUNT)).toString('base64');
    expect(loadConfig({ FCM_SERVICE_ACCOUNT: base64 }).push.fcm?.projectId).toBe('trainy-app');
    for (const bad of ['{"project_id":"x"}', 'not json at all', JSON.stringify({ ...SERVICE_ACCOUNT, private_key: 'secret-but-no-pem' })]) {
      try {
        loadConfig({ FCM_SERVICE_ACCOUNT: bad });
        expect.unreachable();
      } catch (error) {
        expect((error as Error).message).toMatch(/Invalid configuration: FCM_SERVICE_ACCOUNT/);
        expect((error as Error).message).not.toContain('secret');
      }
    }
  });

  it('adds the Services ID to the audiences once, and reads the WeatherKit key in any of its forms', () => {
    expect(loadConfig({ APPLE_SERVICES_ID: 'in.co.trainy.app' }).apple.audiences).toEqual(['in.co.trainy.app', 'XTL-FYS9RNAGTV.in.co.trainy.app']);
    expect(loadConfig({ APPLE_SERVICES_ID: 'in.co.trainy.signin' }).apple.services).toEqual({
      id: 'in.co.trainy.signin',
      redirectUri: 'https://api.trainy.co.in/v1/auth/apple/android',
    });
    const pem = '-----BEGIN PRIVATE KEY-----\nMIGTAgEA\n-----END PRIVATE KEY-----';
    const weather = (key: string) =>
      loadConfig({ WEATHERKIT_KEY_ID: 'K', WEATHERKIT_SERVICE_ID: 'S', WEATHERKIT_PRIVATE_KEY: key, APPLE_TEAM_ID: 'TEAM' }).weather.key;
    expect(weather(pem)?.privateKey).toBe(pem);
    expect(weather(Buffer.from(pem).toString('base64'))?.privateKey).toBe(pem);
    expect(weather('MIGTAgEA')?.privateKey).toBe(pem);
    expect(weather(pem)?.teamId).toBe('TEAM');
    // Without APPLE_TEAM_ID, the APNs team.
    expect(loadConfig({ WEATHERKIT_KEY_ID: 'K', WEATHERKIT_SERVICE_ID: 'S', WEATHERKIT_PRIVATE_KEY: pem }).weather.key?.teamId).toBe('FYS9RNAGTV');
    expect(loadConfig({ WEATHERKIT_KEY_ID: 'K', WEATHERKIT_PRIVATE_KEY: pem }).weather.key).toBeUndefined();
  });

  it('honours the old LIVE_TTL_SECONDS name and never stretches below the base interval', () => {
    expect(loadConfig({ LIVE_TTL_SECONDS: '1200' }).liveRefresh).toMatchObject({ baseMs: 1_200_000, maxMs: 1_200_000 });
    expect(loadConfig({ LIVE_TTL_SECONDS: '1200', LIVE_REFRESH_SECONDS: '60' }).liveRefresh.baseMs).toBe(60_000);
  });

  it('treats empty variables as unset, as an untouched .env.example leaves them', () => {
    const config = loadConfig({ PORT: '', RAILRADAR_API_KEY: '', RAILRADAR_MONTHLY_BUDGET: ' ', LOG_LEVEL: '' });
    expect(config.port).toBe(8787);
    expect(config.railradarApiKey).toBeUndefined();
    expect(config.monthlyBudget).toBe(100_000);
    expect(config.logLevel).toBe('info');
  });

  it.each([
    [{ PORT: 'eighty' }, 'PORT'],
    [{ PORT: '70000' }, 'PORT'],
    [{ RAILRADAR_MONTHLY_BUDGET: '-1' }, 'RAILRADAR_MONTHLY_BUDGET'],
    [{ RAILRADAR_MONTHLY_BUDGET: '1.5' }, 'RAILRADAR_MONTHLY_BUDGET'],
    [{ RAILRADAR_BASE_URL: 'not a url' }, 'RAILRADAR_BASE_URL'],
    [{ LOG_LEVEL: 'chatty' }, 'LOG_LEVEL'],
    [{ LIVE_TTL_SECONDS: '5' }, 'LIVE_TTL_SECONDS'],
    [{ LIVE_REFRESH_SECONDS: '5' }, 'LIVE_REFRESH_SECONDS'],
    [{ PNR_PREDICTION: 'maybe' }, 'PNR_PREDICTION'],
    [{ TRUST_PROXY: 'yes' }, 'TRUST_PROXY'],
    [{ RATE_LIMIT_PER_MINUTE: '-3' }, 'RATE_LIMIT_PER_MINUTE'],
    [{ PROVIDER_ORDER: 'irctcdev,acme' }, 'PROVIDER_ORDER'],
    [{ PROVIDER_ORDER_LIVE: 'nobody' }, 'PROVIDER_ORDER_LIVE'],
    [{ IRCTCDEV_MONTHLY_BUDGET: '-5' }, 'IRCTCDEV_MONTHLY_BUDGET'],
    [{ CIRCUIT_FAILURES: '0' }, 'CIRCUIT_FAILURES'],
  ])('rejects %o, naming the variable', (env, name) => {
    expect(() => loadConfig(env)).toThrow(new RegExp(`Invalid configuration: .*${name}`));
  });

  it('never puts the API key in an error message', () => {
    try {
      loadConfig({ RAILRADAR_API_KEY: 'rg_secret', PORT: 'x' });
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain('rg_secret');
    }
  });
});

describe('.env.example', () => {
  const example = Object.fromEntries(
    readFileSync(new URL('../.env.example', import.meta.url), 'utf8')
      .split(/\r?\n/)
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );

  it('parses as it is, with no key set (sample provider)', () => {
    const config = loadConfig(example);
    expect(config.irctcdev.apiKeys).toEqual([]);
    expect(config.railradarApiKey).toBeUndefined();
    expect(config.providerOrder).toEqual(['irctcdev', 'railradar']);
    expect(config.providerOrderOverrides).toEqual({});
  });

  it('lists the provider variables', () => {
    for (const name of ['IRCTCDEV_API_KEY', 'IRCTCDEV_MONTHLY_BUDGET', 'IRCTCDEV_PER_MINUTE', 'IRCTCDEV_TIMEOUT_MS', 'PROVIDER_ORDER', 'PROVIDER_ENRICH', 'CIRCUIT_FAILURES', 'CIRCUIT_COOLDOWN_SECONDS', 'NODE_ENV']) {
      expect(example, name).toHaveProperty(name);
    }
    expect(example.IRCTCDEV_API_KEY).toBe('');
  });
});
