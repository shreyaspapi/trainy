/**
 * Weather for the Android app, from Apple's WeatherKit REST API (the iOS app
 * uses WeatherKit on the phone; that framework does not exist on Android).
 *
 * - Auth: an ES256 developer JWT signed with the WeatherKit key (header `kid`
 *   and `id` = `<team>.<service ID>`; claims `iss` team, `sub` service ID),
 *   reused for 50 minutes of its hour.
 * - Positions are rounded to 2 decimals (about 1 km) and each is cached for
 *   20 minutes with the current conditions and 10 days of hourly forecast,
 *   so `hours=false` and `hours=true` share one upstream call. Concurrent
 *   requests share it too; when WeatherKit fails, a cached answer up to 3
 *   hours old is served instead.
 * - Not configured: every request is `503 upstream_unavailable`.
 */
import { SignJWT, importPKCS8 } from 'jose';
import { z } from 'zod';
import { UpstreamUnavailableError } from '../domain/errors.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, toIstIso, type Clock } from '../domain/time.js';
import { silentLogger, type Logger } from '../logger.js';
import { CachedFetcher } from '../services/CachedFetcher.js';
import { MemoryCache } from '../services/cache.js';

export const WEATHERKIT_BASE_URL = 'https://weatherkit.apple.com/api/v1/weather/en';
export const WEATHER_TTL_MS = 20 * MINUTE_MS;
export const WEATHER_HOURS_AHEAD_MS = 10 * DAY_MS;
const STALE_RETENTION_MS = 3 * HOUR_MS;
const JWT_REUSE_MS = 50 * MINUTE_MS;
const REQUEST_TIMEOUT_MS = 8000;

export const WEATHER_ATTRIBUTION = {
  serviceName: 'Apple Weather',
  legalPageURL: 'https://developer.apple.com/weatherkit/data-source-attribution/',
} as const;

export interface WeatherKitKey {
  teamId: string;
  serviceId: string;
  keyId: string;
  /** The `.p8` file's contents (PKCS #8 PEM). */
  privateKey: string;
}

export interface WeatherHour {
  /** Start of the hour, ISO 8601 in IST. */
  date: string;
  celsius: number;
  conditionCode: string;
  condition: string;
  /** 0 to 1. */
  precipitationChance: number;
}

export interface Weather {
  current: { celsius: number; conditionCode: string; condition: string; precipitationIntensity: number };
  hours: WeatherHour[];
  attribution: typeof WEATHER_ATTRIBUTION;
}

/** WeatherKit condition codes whose words read oddly when merely split. */
const CONDITION_NAMES: Record<string, string> = {
  MixedRainAndSleet: 'Rain and Sleet',
  MixedRainAndSnow: 'Rain and Snow',
  MixedRainfall: 'Rain',
  MixedSnowAndSleet: 'Snow and Sleet',
  ScatteredThunderstorms: 'Scattered Thunderstorms',
  SunFlurries: 'Flurries',
  SunShowers: 'Sun Showers',
  Smoky: 'Smoke',
  BlowingDust: 'Blowing Dust',
  Frigid: 'Frigid',
  Hot: 'Hot',
};

/** `PartlyCloudy` → `Partly Cloudy`, with a few names of our own. */
export function conditionName(code: string): string {
  return CONDITION_NAMES[code] ?? code.replace(/([a-z])([A-Z])/g, '$1 $2');
}

const CurrentWeather = z.object({
  temperature: z.number(),
  conditionCode: z.string(),
  precipitationIntensity: z.number().default(0),
});

const HourWeather = z.object({
  forecastStart: z.string(),
  temperature: z.number(),
  conditionCode: z.string(),
  precipitationChance: z.number().min(0).max(1).default(0),
});

const WeatherKitResponse = z.object({
  currentWeather: CurrentWeather,
  forecastHourly: z.object({ hours: z.array(HourWeather) }).optional(),
});

const round = (value: number, places: number): number => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/** UTC timestamp without milliseconds, as WeatherKit's examples write them. */
const utc = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export interface WeatherServiceOptions {
  /** Left out: weather is not configured and every request answers 503. */
  key?: WeatherKitKey | undefined;
  clock: Clock;
  fetch?: typeof fetch;
  logger?: Logger;
}

export class WeatherService {
  private readonly key: WeatherKitKey | undefined;
  private readonly clock: Clock;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private readonly fetcher: CachedFetcher;
  private jwt: { value: string; issuedAt: number } | null = null;

  constructor(options: WeatherServiceOptions) {
    this.key = options.key;
    this.clock = options.clock;
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? silentLogger;
    this.fetcher = new CachedFetcher({
      cache: new MemoryCache({ clock: options.clock, maxEntries: 5000, staleRetentionMs: STALE_RETENTION_MS }),
      clock: options.clock,
    });
  }

  get enabled(): boolean {
    return this.key !== undefined;
  }

  /** Current conditions and, with `hours`, the hourly forecast for up to 10 days. */
  async weather(lat: number, lon: number, hours: boolean): Promise<Weather> {
    if (!this.key) throw new UpstreamUnavailableError('Weather is not set up on this server.');
    const key = this.key;
    const roundedLat = round(lat, 2);
    const roundedLon = round(lon, 2);
    const { value } = await this.fetcher.fetch(`weather|${roundedLat}|${roundedLon}`, WEATHER_TTL_MS, () =>
      this.load(key, roundedLat, roundedLon),
    );
    const now = this.clock.now();
    return {
      current: value.current,
      // A cached forecast is up to 20 min old: hours already over are left out.
      hours: hours ? value.hours.filter((hour) => Date.parse(hour.date) + HOUR_MS > now) : [],
      attribution: WEATHER_ATTRIBUTION,
    };
  }

  private async load(key: WeatherKitKey, lat: number, lon: number): Promise<Omit<Weather, 'attribution'>> {
    const now = this.clock.now();
    const hourStart = Math.floor(now / HOUR_MS) * HOUR_MS;
    const url = new URL(`${WEATHERKIT_BASE_URL}/${lat}/${lon}`);
    url.searchParams.set('dataSets', 'currentWeather,forecastHourly');
    url.searchParams.set('timezone', 'Asia/Kolkata');
    url.searchParams.set('hourlyStart', utc(hourStart));
    url.searchParams.set('hourlyEnd', utc(hourStart + WEATHER_HOURS_AHEAD_MS));

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: { authorization: `Bearer ${await this.token(key)}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn({ err: (error as Error).name }, 'weatherkit request failed');
      throw new UpstreamUnavailableError('Weather is not available right now.', { cause: error });
    }
    if (!response.ok) {
      this.logger.warn({ status: response.status }, 'weatherkit refused');
      if (response.status === 401 || response.status === 403) this.jwt = null;
      throw new UpstreamUnavailableError('Weather is not available right now.');
    }
    const parsed = WeatherKitResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      this.logger.warn({}, 'weatherkit answer not understood');
      throw new UpstreamUnavailableError('Weather is not available right now.');
    }
    const { currentWeather, forecastHourly } = parsed.data;
    return {
      current: {
        celsius: round(currentWeather.temperature, 1),
        conditionCode: currentWeather.conditionCode,
        condition: conditionName(currentWeather.conditionCode),
        precipitationIntensity: round(currentWeather.precipitationIntensity, 2),
      },
      hours: (forecastHourly?.hours ?? []).flatMap((hour) => {
        const start = Date.parse(hour.forecastStart);
        if (Number.isNaN(start)) return [];
        return [
          {
            date: toIstIso(start),
            celsius: round(hour.temperature, 1),
            conditionCode: hour.conditionCode,
            condition: conditionName(hour.conditionCode),
            precipitationChance: round(hour.precipitationChance, 2),
          },
        ];
      }),
    };
  }

  /** The developer token WeatherKit wants, signed with the WeatherKit key. */
  private async token(key: WeatherKitKey): Promise<string> {
    const now = this.clock.now();
    if (this.jwt && now - this.jwt.issuedAt < JWT_REUSE_MS) return this.jwt.value;
    const privateKey = await importPKCS8(key.privateKey, 'ES256');
    const issuedAt = Math.floor(now / 1000);
    const value = await new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: key.keyId, id: `${key.teamId}.${key.serviceId}` })
      .setIssuer(key.teamId)
      .setSubject(key.serviceId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 3600)
      .sign(privateKey);
    this.jwt = { value, issuedAt: now };
    return value;
  }
}
