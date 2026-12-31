/** Environment parsing. Everything configurable is listed in `.env.example`. */
import { z } from 'zod';
import type { ProviderName } from './domain/contract.js';
import type { LiveRefreshPolicy } from './domain/refresh.js';
import type { Capability } from './providers/RailProvider.js';

/** Treats an empty variable (`KEY=`) the same as an unset one. */
const blankAsUnset = (value: unknown): unknown => (typeof value === 'string' && value.trim() === '' ? undefined : value);

const PROVIDER_NAMES = ['irctcdev', 'railradar', 'sample'] as const;

/** `irctcdev, railradar` → `['irctcdev', 'railradar']`; unknown names are rejected, repeats dropped. */
const providerList = z
  .string()
  .transform((value) => [...new Set(value.split(',').map((name) => name.trim().toLowerCase()).filter(Boolean))])
  .pipe(z.array(z.enum(PROVIDER_NAMES)).min(1));

/** `PROVIDER_ORDER_<NAME>` → the capabilities whose order it sets. */
export const ORDER_OVERRIDES: Record<string, Capability[]> = {
  SEARCH: ['searchTrains', 'searchStations'],
  TIMETABLE: ['getTimetable'],
  ROUTE: ['getRouteGeometry'],
  LIVE: ['getLiveStatus'],
  FORMATION: ['getFormation'],
  PNR: ['getPnrStatus'],
  PNR_PREDICTION: ['getPnrPrediction'],
  BOARD: ['getStationBoard'],
  BETWEEN: ['getTrainsBetween'],
  PUNCTUALITY: ['getPunctuality'],
  DISRUPTIONS: ['getDisruptions'],
};

/**
 * A `.p8` private key as written in a setting: the PEM with real or `\n`
 * line breaks, the base64 of the whole PEM file, or just its base64 body.
 */
export function readPrivateKey(value: string): string {
  const text = value.trim();
  if (text.includes('-----BEGIN')) return text.replaceAll('\\n', '\n');
  const decoded = Buffer.from(text, 'base64').toString('utf8');
  if (decoded.includes('-----BEGIN')) return decoded.trim();
  return `-----BEGIN PRIVATE KEY-----\n${text.replace(/\s+/g, '')}\n-----END PRIVATE KEY-----`;
}

/** What is used from a Firebase service account JSON (Project settings → Service accounts → Generate new private key). */
export interface FcmServiceAccount {
  projectId: string;
  clientEmail: string;
  /** PKCS #8 PEM. */
  privateKey: string;
  privateKeyId: string | undefined;
  /** Google's OAuth 2.0 token endpoint. */
  tokenUri: string;
}

const ServiceAccountJson = z.object({
  project_id: z.string().min(1),
  client_email: z.string().min(1),
  private_key: z.string().includes('-----BEGIN'),
  private_key_id: z.string().optional(),
  token_uri: z.url().default('https://oauth2.googleapis.com/token'),
});

/** `FCM_SERVICE_ACCOUNT`: the service account JSON itself or its base64. The key never appears in an error. */
const serviceAccount = z.string().transform((value, context): FcmServiceAccount => {
  const text = value.trim();
  let json: unknown;
  try {
    json = JSON.parse(text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8'));
  } catch {
    json = null;
  }
  const parsed = ServiceAccountJson.safeParse(json);
  if (!parsed.success) {
    context.addIssue({ code: 'custom', message: 'must be the Firebase service account JSON, or its base64' });
    return z.NEVER;
  }
  return {
    projectId: parsed.data.project_id,
    clientEmail: parsed.data.client_email,
    privateKey: parsed.data.private_key.replaceAll('\\n', '\n'),
    privateKeyId: parsed.data.private_key_id,
    tokenUri: parsed.data.token_uri,
  };
});

const EnvSchema = z.object({
  PORT: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(65535).default(8787)),
  RAILRADAR_API_KEY: z.preprocess(blankAsUnset, z.string().trim().optional()),
  RAILRADAR_BASE_URL: z.preprocess(blankAsUnset, z.url().default('https://api.railradar.in/v1')),
  RAILRADAR_MONTHLY_BUDGET: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(100_000)),
  RAILRADAR_TIMEOUT_MS: z.preprocess(blankAsUnset, z.coerce.number().int().min(100).max(60_000).default(8000)),
  RAILRADAR_PER_MINUTE: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(300)),
  RAILRADAR_PACE_BURST: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).optional()),
  IRCTCDEV_API_KEY: z.preprocess(blankAsUnset, z.string().trim().optional()),
  /** A second key, used together with the first: each has its own `IRCTCDEV_MONTHLY_BUDGET` and rate limits. */
  IRCTCDEV_API_KEY_2: z.preprocess(blankAsUnset, z.string().trim().optional()),
  IRCTCDEV_BASE_URL: z.preprocess(blankAsUnset, z.url().default('https://api.irctc.dev')),
  IRCTCDEV_MONTHLY_BUDGET: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(10_000)),
  IRCTCDEV_TIMEOUT_MS: z.preprocess(blankAsUnset, z.coerce.number().int().min(100).max(60_000).default(5000)),
  IRCTCDEV_PER_MINUTE: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(10)),
  IRCTCDEV_PACE_BURST: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).optional()),
  PROVIDER_ORDER: z.preprocess(blankAsUnset, providerList.default(['irctcdev', 'railradar'])),
  ...Object.fromEntries(
    Object.keys(ORDER_OVERRIDES).map((name) => [`PROVIDER_ORDER_${name}`, z.preprocess(blankAsUnset, providerList.optional())]),
  ),
  /** How often each hub station board is read for the station delay board, in minutes; 0 turns it off. */
  STATION_POLL_CYCLE_MINUTES: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).max(10_080).default(720)),
  /** Comma-separated station codes to poll instead of the built-in hubs. */
  STATION_POLL_STATIONS: z.preprocess(blankAsUnset, z.string().trim().optional()),
  PROVIDER_ENRICH: z.preprocess(blankAsUnset, z.enum(['true', 'false', '1', '0']).default('true')),
  CIRCUIT_FAILURES: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(100).default(3)),
  CIRCUIT_COOLDOWN_SECONDS: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(86_400).default(60)),
  NODE_ENV: z.preprocess(blankAsUnset, z.string().optional()),
  LIVE_REFRESH_SECONDS: z.preprocess(blankAsUnset, z.coerce.number().int().min(15).max(3600).optional()),
  /** Old name of `LIVE_REFRESH_SECONDS`, still honoured. */
  LIVE_TTL_SECONDS: z.preprocess(blankAsUnset, z.coerce.number().int().min(15).max(3600).optional()),
  LIVE_REFRESH_MAX_SECONDS: z.preprocess(blankAsUnset, z.coerce.number().int().min(15).max(7200).default(900)),
  LIVE_LONG_STRETCH_MINUTES: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(720).default(45)),
  LIVE_LEAD_MINUTES: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).max(720).default(30)),
  PNR_PREDICTION: z.preprocess(blankAsUnset, z.enum(['on', 'off', 'true', 'false', '1', '0']).default('off')),
  CACHE_MAX_ENTRIES: z.preprocess(blankAsUnset, z.coerce.number().int().min(100).default(20_000)),
  RATE_LIMIT_PER_MINUTE: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(300)),
  TRUST_PROXY: z.preprocess(blankAsUnset, z.enum(['true', 'false', '1', '0']).default('false')),
  DATA_DIR: z.preprocess(blankAsUnset, z.string().default('./data')),
  /** Bearer token for `GET /v1/admin/stats`; unset turns the admin route off. At least 32 characters. */
  ADMIN_TOKEN: z.preprocess(blankAsUnset, z.string().trim().min(32).optional()),
  /** Browser origins allowed to call the admin route (the dashboard at trainy.co.in/admin). */
  ADMIN_ORIGINS: z.preprocess(blankAsUnset, z.string().default('https://trainy.co.in,https://www.trainy.co.in,http://localhost:3000')),
  /** Bundle IDs whose Sign in with Apple tokens are accepted. The XTL- one is xtool's development signing. */
  APPLE_AUDIENCES: z.preprocess(
    blankAsUnset,
    z
      .string()
      .default('in.co.trainy.app,XTL-FYS9RNAGTV.in.co.trainy.app')
      .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean))
      .pipe(z.array(z.string()).min(1)),
  ),
  /** Services ID of Sign in with Apple's web flow (the Android app); its tokens are accepted too. */
  APPLE_SERVICES_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  /** Return URL registered for that Services ID; Apple wants it again when the code is exchanged. */
  APPLE_SERVICES_REDIRECT_URI: z.preprocess(blankAsUnset, z.url().default('https://api.trainy.co.in/v1/auth/apple/android')),
  APPLE_TEAM_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  APPLE_SIGNIN_KEY_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  /** The Sign in with Apple `.p8` contents; `\n` escapes are accepted for one-line settings. */
  APPLE_SIGNIN_PRIVATE_KEY: z.preprocess(blankAsUnset, z.string().optional()),
  FCM_SERVICE_ACCOUNT: z.preprocess(blankAsUnset, serviceAccount.optional()),
  WEATHERKIT_KEY_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  WEATHERKIT_SERVICE_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  /** The WeatherKit `.p8`: PEM (`\n` escapes accepted) or base64. */
  WEATHERKIT_PRIVATE_KEY: z.preprocess(blankAsUnset, z.string().optional()),
  APNS_KEY_ID: z.preprocess(blankAsUnset, z.string().trim().optional()),
  APNS_TEAM_ID: z.preprocess(blankAsUnset, z.string().trim().default('FYS9RNAGTV')),
  /** The APNs `.p8` contents; `\n` escapes are accepted for one-line settings. */
  APNS_PRIVATE_KEY: z.preprocess(blankAsUnset, z.string().optional()),
  APNS_TOPIC: z.preprocess(blankAsUnset, z.string().trim().default('in.co.trainy.app')),
  PUSH_MAX_RUNS: z.preprocess(blankAsUnset, z.coerce.number().int().min(1).max(100_000).default(300)),
  PUSH_REGISTRATIONS_PER_MINUTE: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(30)),
  LOG_LEVEL: z.preprocess(blankAsUnset, z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')),
});

export interface Config {
  port: number;
  /** Always all interfaces: the server runs behind a tunnel or in a container. */
  host: '0.0.0.0';
  /** `undefined` selects the sample provider. */
  railradarApiKey: string | undefined;
  railradarBaseUrl: string;
  monthlyBudget: number;
  upstreamTimeoutMs: number;
  /** Upstream requests allowed in any minute (the plan's rate limit); 0 means no cap. */
  upstreamPerMinute: number;
  /**
   * Head start over an even spread of the monthly budget. `undefined` means
   * the default: 3% of the budget, at least 20.
   */
  paceBurst: number | undefined;
  irctcdev: {
    /** Empty leaves irctc.dev out. Several are used together, each within the limits below. */
    apiKeys: string[];
    baseUrl: string;
    /** Per key. */
    monthlyBudget: number;
    timeoutMs: number;
    /** Requests allowed in any minute; 0 means no cap. */
    perMinute: number;
    /** `undefined` means the default: 3% of the budget, at least 20. */
    paceBurst: number | undefined;
  };
  /** Default provider order. Providers without a key are dropped when the container is built. */
  providerOrder: ProviderName[];
  /** Per-capability orders from `PROVIDER_ORDER_<NAME>`. */
  providerOrderOverrides: Partial<Record<Capability, ProviderName[]>>;
  /** Fill missing optional fields from a later provider that has budget. */
  enrich: boolean;
  /** Hub station boards read on a schedule for the station delay board. */
  stationPoll: { cycleMinutes: number; stations: string[] | undefined };
  /** Failures in a row that open a provider's circuit. */
  circuitFailures: number;
  /** How long an open circuit keeps a provider out before one trial request. */
  circuitCooldownMs: number;
  /** `NODE_ENV=production`: the sample provider is never used. */
  production: boolean;
  /**
   * When live readings are taken (the biggest lever on upstream use). Between
   * readings the position is projected from the last one.
   */
  liveRefresh: LiveRefreshPolicy;
  /** Ask for PNR confirmation chances (`PNR_PREDICTION=on`). */
  pnrPrediction: boolean;
  cacheMaxEntries: number;
  /** Requests per client IP per minute; 0 turns the limit off. */
  rateLimitPerMinute: number;
  trustProxy: boolean;
  dataDir: string;
  /** `GET /v1/admin/stats`; `undefined` when ADMIN_TOKEN is unset. */
  admin: { token: string; origins: string[] } | undefined;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  apple: {
    /** Bundle IDs, plus the Services ID when set. */
    audiences: string[];
    /** All three set: Apple grants are revoked when an account is deleted. */
    signInKey: { teamId: string; keyId: string; privateKey: string } | undefined;
    /** Sign in with Apple's web flow (Android): the Services ID and its return URL. */
    services: { id: string; redirectUri: string } | undefined;
  };
  /** WeatherKit REST; `undefined` (any of the three settings missing) makes `GET /v1/weather` answer 503. */
  weather: { key: { teamId: string; serviceId: string; keyId: string; privateKey: string } | undefined };
  push: {
    /** `undefined` (no `APNS_KEY_ID` or `APNS_PRIVATE_KEY`) turns sending off; registrations are still stored. */
    apnsKey: { keyId: string; teamId: string; privateKey: string } | undefined;
    /** The app's bundle ID. */
    topic: string;
    /** `undefined` (no `FCM_SERVICE_ACCOUNT`) turns sending to Android off; registrations are still stored. */
    fcm: FcmServiceAccount | undefined;
    /** Most train runs the watcher looks at per minute. */
    maxRuns: number;
    /** Push registrations per client IP per minute; 0 turns the limit off. */
    registrationsPerMinute: number;
  };
}

/** Parses the environment; throws an `Error` naming every invalid variable. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  const values = parsed.data;
  const byName = values as Record<string, unknown>;
  const providerOrderOverrides: Partial<Record<Capability, ProviderName[]>> = {};
  for (const [name, capabilities] of Object.entries(ORDER_OVERRIDES)) {
    const order = byName[`PROVIDER_ORDER_${name}`] as ProviderName[] | undefined;
    if (order) for (const capability of capabilities) providerOrderOverrides[capability] = order;
  }
  return {
    port: values.PORT,
    host: '0.0.0.0',
    railradarApiKey: values.RAILRADAR_API_KEY,
    railradarBaseUrl: values.RAILRADAR_BASE_URL,
    monthlyBudget: values.RAILRADAR_MONTHLY_BUDGET,
    upstreamTimeoutMs: values.RAILRADAR_TIMEOUT_MS,
    upstreamPerMinute: values.RAILRADAR_PER_MINUTE,
    paceBurst: values.RAILRADAR_PACE_BURST,
    irctcdev: {
      apiKeys: [...new Set([values.IRCTCDEV_API_KEY, values.IRCTCDEV_API_KEY_2].filter((key) => key !== undefined))],
      baseUrl: values.IRCTCDEV_BASE_URL,
      monthlyBudget: values.IRCTCDEV_MONTHLY_BUDGET,
      timeoutMs: values.IRCTCDEV_TIMEOUT_MS,
      perMinute: values.IRCTCDEV_PER_MINUTE,
      paceBurst: values.IRCTCDEV_PACE_BURST,
    },
    providerOrder: values.PROVIDER_ORDER,
    providerOrderOverrides,
    enrich: values.PROVIDER_ENRICH === 'true' || values.PROVIDER_ENRICH === '1',
    stationPoll: {
      cycleMinutes: values.STATION_POLL_CYCLE_MINUTES,
      stations: values.STATION_POLL_STATIONS?.split(',').map((code) => code.trim().toUpperCase()).filter(Boolean),
    },
    circuitFailures: values.CIRCUIT_FAILURES,
    circuitCooldownMs: values.CIRCUIT_COOLDOWN_SECONDS * 1000,
    production: values.NODE_ENV === 'production',
    liveRefresh: (() => {
      const baseMs = (values.LIVE_REFRESH_SECONDS ?? values.LIVE_TTL_SECONDS ?? 300) * 1000;
      return {
        baseMs,
        // The stretched interval is never shorter than the base one.
        maxMs: Math.max(baseMs, values.LIVE_REFRESH_MAX_SECONDS * 1000),
        longStretchMs: values.LIVE_LONG_STRETCH_MINUTES * 60_000,
        leadMs: values.LIVE_LEAD_MINUTES * 60_000,
      };
    })(),
    pnrPrediction: ['on', 'true', '1'].includes(values.PNR_PREDICTION),
    cacheMaxEntries: values.CACHE_MAX_ENTRIES,
    rateLimitPerMinute: values.RATE_LIMIT_PER_MINUTE,
    trustProxy: values.TRUST_PROXY === 'true' || values.TRUST_PROXY === '1',
    dataDir: values.DATA_DIR,
    admin: values.ADMIN_TOKEN
      ? { token: values.ADMIN_TOKEN, origins: values.ADMIN_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean) }
      : undefined,
    logLevel: values.LOG_LEVEL,
    apple: {
      audiences: [...new Set([...values.APPLE_AUDIENCES, ...(values.APPLE_SERVICES_ID ? [values.APPLE_SERVICES_ID] : [])])],
      services: values.APPLE_SERVICES_ID ? { id: values.APPLE_SERVICES_ID, redirectUri: values.APPLE_SERVICES_REDIRECT_URI } : undefined,
      signInKey:
        values.APPLE_TEAM_ID && values.APPLE_SIGNIN_KEY_ID && values.APPLE_SIGNIN_PRIVATE_KEY
          ? {
              teamId: values.APPLE_TEAM_ID,
              keyId: values.APPLE_SIGNIN_KEY_ID,
              privateKey: values.APPLE_SIGNIN_PRIVATE_KEY.replaceAll('\\n', '\n'),
            }
          : undefined,
    },
    push: {
      apnsKey:
        values.APNS_KEY_ID && values.APNS_PRIVATE_KEY
          ? { keyId: values.APNS_KEY_ID, teamId: values.APNS_TEAM_ID, privateKey: values.APNS_PRIVATE_KEY.replaceAll('\\n', '\n') }
          : undefined,
      topic: values.APNS_TOPIC,
      fcm: values.FCM_SERVICE_ACCOUNT,
      maxRuns: values.PUSH_MAX_RUNS,
      registrationsPerMinute: values.PUSH_REGISTRATIONS_PER_MINUTE,
    },
    weather: {
      key:
        values.WEATHERKIT_KEY_ID && values.WEATHERKIT_SERVICE_ID && values.WEATHERKIT_PRIVATE_KEY
          ? {
              // The WeatherKit key belongs to the same team as the app.
              teamId: values.APPLE_TEAM_ID ?? values.APNS_TEAM_ID,
              serviceId: values.WEATHERKIT_SERVICE_ID,
              keyId: values.WEATHERKIT_KEY_ID,
              privateKey: readPrivateKey(values.WEATHERKIT_PRIVATE_KEY),
            }
          : undefined,
    },
  };
}
