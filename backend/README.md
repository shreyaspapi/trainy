# Trainy backend

The server between the Trainy iOS app and third-party rail data. The app never talks to a rail API directly: it calls this backend, which calls the upstream provider, turns the answer into Trainy's own JSON contract, caches it, and guards a very small upstream quota.

Two upstream providers are supported: [irctc.dev](https://irctc.dev/docs) (about ₹99 per 100k requests) and [RailRadar](https://railradar.in/docs) (about ₹30 per 1k). A router asks the cheap one first and falls back to the other for what it cannot answer or when it fails (see [Providers and routing](#providers-and-routing)). Upstream requests cost money, so caching and a hard request budget per provider are part of the core design. Without any API key the backend runs on a built-in sample provider that needs no network, so everything works end to end from a fresh clone.

## Run it

Needs Node 24 or newer.

```sh
npm install
npm run dev         # watch mode on http://0.0.0.0:8787, sample provider
npm test            # offline, about a second
npm run typecheck
npm run build && npm start
```

`npm run dev` and `npm start` read `.env` if it exists. Copy `.env.example` to `.env` to change anything.

```sh
curl http://localhost:8787/health
curl http://localhost:8787/v1/trains/12951
```

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Port to listen on. The host is always `0.0.0.0`. |
| `PROVIDER_ORDER` | `irctcdev,railradar` | Order in which providers are asked. Only providers whose key is set are used. With no key at all the sample provider is used. |
| `PROVIDER_ORDER_<NAME>` | not set | Order for one kind of request; `<NAME>` is `SEARCH`, `TIMETABLE`, `ROUTE`, `LIVE`, `FORMATION`, `PNR`, `PNR_PREDICTION`, `BOARD`, `BETWEEN`, `PUNCTUALITY` or `DISRUPTIONS`. Naming only providers that cannot answer turns that part off (e.g. `PROVIDER_ORDER_ROUTE=irctcdev`). |
| `PROVIDER_ENRICH` | `true` | Fill a timetable's missing platforms, coach order and coordinates from the next provider, when it has budget. |
| `STATION_POLL_CYCLE_MINUTES` | `720` | How often each hub station's live board is read for the station delay board (`GET /v1/stations/stats`); `0` turns polling off. 60 hubs every 12 hours is about 120 requests a day. Every 3 hours is 480, about 14,900 a month: more than one irctc.dev key allows, and it left PNR and live lookups without any (December 2026). |
| `STATION_POLL_STATIONS` | built-in hubs | Comma-separated station codes to poll instead of the 60 built-in hubs. |
| `CIRCUIT_FAILURES` | `3` | Failures in a row after which a provider is skipped. |
| `CIRCUIT_COOLDOWN_SECONDS` | `60` | How long a failing provider is skipped before one trial request. |
| `NODE_ENV` | not set | `production` refuses to start without a provider key instead of serving sample data. |
| `IRCTCDEV_API_KEY` | not set | irctc.dev key. Never commit it. |
| `IRCTCDEV_API_KEY_2` | not set | A second irctc.dev key, used together with the first. Each key has its own monthly budget and rate limits; `/health` shows them added up. |
| `IRCTCDEV_BASE_URL` | `https://api.irctc.dev` | irctc.dev base URL. |
| `IRCTCDEV_MONTHLY_BUDGET` | `10000` | Most irctc.dev requests per calendar month (IST). The free 10,000 credits are a one-off grant, so set this to what you mean to spend monthly. |
| `IRCTCDEV_PER_MINUTE` | `10` | irctc.dev requests in any minute (the free plan's live limit). `0` = no cap. |
| `IRCTCDEV_TIMEOUT_MS` | `5000` | Timeout of one irctc.dev request. |
| `IRCTCDEV_PACE_BURST` | 3% of the budget, at least 20 | Pacing head start, as for RailRadar. |
| `RAILRADAR_API_KEY` | not set | RailRadar key. |
| `RAILRADAR_BASE_URL` | `https://api.railradar.in/v1` | Upstream base URL. |
| `RAILRADAR_MONTHLY_BUDGET` | `100000` | Most upstream requests allowed per calendar month (IST): the plan's own limit. RailRadar's remaining count, read from every answer, also moves it, so it follows the real plan. |
| `RAILRADAR_TIMEOUT_MS` | `8000` | Timeout of one upstream request. |
| `RAILRADAR_PER_MINUTE` | `300` | Upstream requests allowed in any minute: the plan's rate limit. `0` = no cap. |
| `RAILRADAR_PACE_BURST` | not set (no rationing) | Set it to ration RailRadar over the month: at most `budget × share of the month gone + this` may be used (see below). |
| `LIVE_REFRESH_SECONDS` | `300` | Shortest time between two live readings of one run, however many people watch it. Between readings the position is projected (see [Live readings and projection](#live-readings-and-projection)). The old name `LIVE_TTL_SECONDS` is still read. |
| `LIVE_REFRESH_MAX_SECONDS` | `900` | Longest time between two readings of a running train, used while the next stop is far away. Never below `LIVE_REFRESH_SECONDS`. |
| `LIVE_LONG_STRETCH_MINUTES` | `45` | A next stop expected further away than this allows `LIVE_REFRESH_MAX_SECONDS`. |
| `LIVE_LEAD_MINUTES` | `30` | No live reading before this long ahead of the scheduled departure. |
| `PNR_PREDICTION` | `off` | `on` asks RailRadar for a waitlisted ticket's confirmation chance (one call per PNR each time a passenger's status changes). Off, `confirmationChance` is always `null`. |
| `CACHE_MAX_ENTRIES` | `20000` | Cached answers kept in memory. |
| `RATE_LIMIT_PER_MINUTE` | `300` | Requests per client IP per minute; `0` = off. Generous because mobile carriers share IPs. |
| `TRUST_PROXY` | `false` | `true` behind a reverse proxy you control, so the rate limit sees real client IPs. |
| `DATA_DIR` | `./data` | Where `budget.json`, `shares.json`, `station-stats.json`, `accounts/`, `devices/`, `live-activities/`, `live-activity-starts/` and `live-updates/` are kept. Git-ignored. |
| `ADMIN_TOKEN` | unset | Turns on `GET /v1/admin/stats` (bearer token, 32+ characters) for the dashboard at trainy.co.in/admin. Unset = 404. |
| `ADMIN_ORIGINS` | trainy.co.in, www, localhost:3000 | Browser origins allowed to call the admin route (CORS). |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `APPLE_AUDIENCES` | `in.co.trainy.app,XTL-FYS9RNAGTV.in.co.trainy.app` | Bundle IDs whose Sign in with Apple tokens are accepted. The `XTL-` one is xtool's development signing. |
| `APPLE_SERVICES_ID` | not set | Services ID for Sign in with Apple's web flow, used by the Android app (see [Android client](docs/android-client.md)). Added to the accepted audiences; codes from it are exchanged and revoked with it as `client_id`. |
| `APPLE_SERVICES_REDIRECT_URI` | `https://api.trainy.co.in/v1/auth/apple/android` | The return URL registered for `APPLE_SERVICES_ID`. Apple posts the sign-in result to it, and wants it again when a web-flow code is exchanged. |
| `APPLE_TEAM_ID`, `APPLE_SIGNIN_KEY_ID`, `APPLE_SIGNIN_PRIVATE_KEY` | not set | A Sign in with Apple key (developer portal → Keys). With all three, Apple's grant is revoked when a user deletes their account, as App Review expects. The private key is the `.p8` contents, line breaks written as `\n`. Never commit it. |
| `APNS_KEY_ID`, `APNS_PRIVATE_KEY` | not set | An APNs auth key (developer portal → Keys, with Apple Push Notifications service enabled). With both, alerts and Live Activity updates are sent (see [Push notifications](#11-push-notifications-and-live-activities)); without them nothing is sent, but registrations are still stored. The private key is the `.p8` contents, line breaks written as `\n`. Never commit it. |
| `APNS_TEAM_ID` | `FYS9RNAGTV` | Team that owns the APNs key. |
| `APNS_TOPIC` | `in.co.trainy.app` | The app's bundle ID. Alerts go to it, Live Activity updates to `<APNS_TOPIC>.push-type.liveactivity`. |
| `FCM_SERVICE_ACCOUNT` | not set | Firebase service account JSON (Project settings → Service accounts → Generate new private key), as one line or base64. With it, alerts and Live Updates go to Android devices through FCM's HTTP v1 API; without it nothing is sent to Android, but registrations are still stored. Never commit it. |
| `PUSH_MAX_RUNS` | `300` | Most train runs the push watcher looks at per minute, nearest dates first. Runs beyond it are skipped (and a warning logged), so a flood of registrations cannot run up the rail quota. |
| `PUSH_REGISTRATIONS_PER_MINUTE` | `30` | `PUT` requests to the device, Live Activity, start-token and Live Update routes per client IP per minute, on top of `RATE_LIMIT_PER_MINUTE`; `0` = off. |
| `WEATHERKIT_KEY_ID`, `WEATHERKIT_SERVICE_ID`, `WEATHERKIT_PRIVATE_KEY` | not set | A WeatherKit key (developer portal → Keys, WeatherKit enabled) and a WeatherKit Services ID, for `GET /v1/weather`. The team is `APPLE_TEAM_ID`, else `APNS_TEAM_ID`. The private key is the `.p8` contents (line breaks as `\n`) or its base64. Without all three that route answers `503`. |

## HTTP contract

The iOS app is written against exactly these shapes. They are defined once, as zod schemas, in `src/domain/contract.ts`, and a contract test checks every sample response against them.

Rules that hold everywhere:

- Timestamps are ISO 8601 with the `+05:30` offset. Dates are `YYYY-MM-DD` in IST.
- A value that is not known is `null`. Fields are never left out.
- Station codes are upper-case. Station codes and share codes are accepted in any case.

Every successful response except `/health` is wrapped in an envelope:

```json
{
  "data": {},
  "meta": { "source": "sample", "fetchedAt": "2026-12-09T22:10:00+05:30", "readingAt": "2026-12-09T22:10:00+05:30", "cached": false, "stale": false }
}
```

| `meta` field | Meaning |
|---|---|
| `source` | The provider that answered: `"irctcdev"`, `"railradar"` or `"sample"`. For a train, the one behind its live part (or its timetable when there is no live part). `"irctcdev"` was added in December 2026; read it as an open string. |
| `fetchedAt` | When the data came from the provider. For a train this is the time of the live part when there is one, otherwise of the schedule. |
| `readingAt` | When the real reading behind the data was taken. For a train with a live part, the provider's own timestamp of that reading (`live.updatedAt`, else `fetchedAt`); everything else, `fetchedAt`. Added in December 2026. |
| `cached` | `true` when no provider call was made for this response. |
| `stale` | `true` when some part is older than its cache lifetime and is served only because the provider could not be asked (it failed, or the budget is spent). |

Errors use the matching HTTP status and this body:

```json
{ "error": { "code": "not_found", "message": "That train was not found." } }
```

| `code` | Status | When |
|---|---|---|
| `bad_request` | 400 (413 or 415 for an oversized or non-JSON body) | A parameter or body is missing or malformed. |
| `not_found` | 404 | Unknown train, PNR, station, share code or address. |
| `not_running` | 404 | The train is known but does not leave on the date asked for (`GET /v1/trains/:number?date=`). |
| `rate_limited` | 429 | An upstream limit is reached (monthly budget, pacing or per-minute) and nothing cached can stand in, or this client sent too many requests (with `Retry-After`). |
| `upstream_unavailable` | 503 | The provider failed, timed out or sent something unreadable, and nothing cached can stand in. |
| `internal` | 500 | A bug here. |

`message` is always a plain sentence that can be shown to a user.

### 1. `GET /health`

No envelope.

```json
{
  "status": "ok", "provider": "irctcdev", "budget": { "used": 412, "limit": 10000 },
  "providers": [
    { "name": "irctcdev", "budget": { "used": 412, "limit": 10000 }, "circuit": "closed" },
    { "name": "railradar", "budget": { "used": 37, "limit": 100 }, "circuit": "closed" }
  ]
}
```

`provider` and `budget` are the first provider's (kept for older clients). `providers` lists every provider in order; `circuit` is `closed` (in use), `open` (skipped after failures or a refused key) or `half_open` (one trial request allowed). The sample provider has `budget: null`; the top-level `budget` then reports the unused RailRadar budget, as before.

### 2. `GET /v1/trains/search?q=`

`q` is 2 to 50 characters. Matches train numbers and names. At most 10 results.

```json
{ "data": [ { "number": "12951", "name": "Mumbai Rajdhani" } ], "meta": {} }
```

(`meta` is shortened to `{}` in the examples from here on.)

### 3. `GET /v1/stations/search?q=`

```json
{ "data": [ { "code": "NDLS", "name": "New Delhi" } ], "meta": {} }
```

### `GET /v1/trains/running`

Returns the standard envelope with an array of `{ number, name, date, live }` objects. Each uses the same run date and live fields as the individual train endpoint. The iOS map reads this once per minute while Running is visible.

This is a partial view of runs the service has recently observed. It makes no upstream requests. The server retains at most 500 distinct runs in memory and starts empty after a restart. It drops completed and cancelled runs, positions without usable coordinates and readings aged 20 minutes or more. Projecting a position does not reset the reading's age. The response contains no phone locations, accounts, tickets or saved journey segments.

### 4. `GET /v1/trains/:number?date=YYYY-MM-DD[&from=CODE]`

`number` is 5 digits. `date` is the journey start date at the origin. With `from` as well, `date` is instead the day the train leaves the station `from` (a booking's boarding date, as a PNR gives it): the server goes back by that station's day in the timetable to the run's start date (trying the arrival's day too for a stop either side of midnight) and answers that run, so `data.date` can be earlier than `date`. A `from` not on the route answers `400 bad_request`; `from` without `date` is ignored. Without `date` the server picks the run from the timetable: the latest one that has left (or leaves within `LIVE_LEAD_MINUTES`) and is not over, else the next one to leave. A train that left yesterday evening and is still on the way is found at 2 am. A run is over once a reading says it arrived, or (with no such reading) an hour after its scheduled arrival, or its last known delay plus two hours after it.

```json
{
  "data": {
    "number": "12951", "name": "Mumbai Rajdhani", "date": "2026-12-09",
    "from": { "code": "MMCT", "name": "Mumbai Central" }, "to": { "code": "NDLS", "name": "New Delhi" },
    "distanceKm": 1386, "durationMinutes": 932,
    "stops": [
      { "code": "MMCT", "name": "Mumbai Central", "lat": 18.97, "lon": 72.82, "distanceKm": 0, "day": 1,
        "scheduledArrival": null, "scheduledDeparture": "2026-12-09T17:00:00+05:30",
        "expectedArrival": null, "expectedDeparture": "2026-12-09T17:00:00+05:30",
        "delayMinutes": 0, "platform": "5", "status": "departed", "passing": [] },
      { "code": "BRC", "name": "Vadodara Jn", "lat": 22.31, "lon": 73.18, "distanceKm": 392, "day": 1,
        "scheduledArrival": "2026-12-09T21:00:00+05:30", "scheduledDeparture": "2026-12-09T21:06:00+05:30",
        "expectedArrival": "2026-12-09T21:04:00+05:30", "expectedDeparture": "2026-12-09T21:10:00+05:30",
        "delayMinutes": 4, "platform": "1", "status": "departed",
        "passing": [
          { "code": "GDA", "name": "Godhra Jn", "lat": 22.78, "lon": 73.61, "distanceKm": 466,
            "scheduledPass": "2026-12-09T22:02:00+05:30", "expectedPass": "2026-12-09T22:04:00+05:30", "status": "passed" },
          { "code": "DHD", "name": "Dahod", "lat": 22.84, "lon": 74.25, "distanceKm": 540,
            "scheduledPass": "2026-12-09T22:59:00+05:30", "expectedPass": "2026-12-09T23:01:00+05:30", "status": "next" }
        ] }
    ],
    "route": [ [72.82, 18.97], [72.86, 19.23] ],
    "live": { "status": "running", "lat": 22.78, "lon": 73.61, "speedKmh": 118, "delayMinutes": 0,
              "lastStationCode": "BRC", "nextStationCode": "RTM", "description": "Near Godhra",
              "updatedAt": "2026-12-09T22:10:00+05:30", "estimated": false },
    "formation": [ "ENG", "LPR", "A5" ]
  },
  "meta": {}
}
```

- `stops[].status` is `departed`, `next` or `upcoming`. Exactly one stop is `next`, unless the train has arrived, when all are `departed`. A train standing at a station has that station as `next`.
- `stops` are halts only. `stops[].passing` (added in December 2026) lists the stations between that stop and the next where the train runs through without stopping, in running order; it is `[]` when there are none, on the last stop, and whenever the timetable came without them (see the provider notes below). Older apps ignore it. Each entry has `code`, `name`, `lat`/`lon` (`null` when unknown), `distanceKm` (always set, strictly between the two stops), `scheduledPass`, `expectedPass` and `status`:
  - `scheduledPass` is interpolated by distance between the scheduled departure from the stop before and the scheduled arrival at the stop after. `expectedPass` is that plus the delay at the stop after (the train's current delay while it runs that leg). Both are estimates, to the minute, and `null` when the two stops lack times or distances.
  - `status` is `passed`, `next` or `upcoming`. On every leg behind the train all are `passed`, on every leg ahead all `upcoming`. On the leg the train is running (the stop before is `departed`, the stop after `next`), the train's position along the route is estimated from the expected times, starting from the last place a live reading reported (by distance, code or name) when that place lies on this leg; stations up to it are `passed` and the first one after it is `next`. So at most one passing station is `next`, and only while the train is between two stops. Once it stands at the stop after, the whole leg is `passed`.
- `route` is a `[lon, lat]` polyline with at most 500 points. When the provider has no track geometry it is the stop coordinates.
- `live` is `null` when there is no live information for that run, which includes every run more than `LIVE_LEAD_MINUTES` before its departure. `live.status` is `running`, `not_started`, `arrived` or `cancelled`. `lastStationCode` and `nextStationCode` always name stops of the same response.
- `live.estimated` (added in December 2026) is `true` when the progress or position is projected from an earlier reading rather than reported just now; `meta.readingAt` says when that reading was taken. `live.updatedAt` stays the time of the reading.
- `formation` is the coach order from the engine, `[]` when unknown.
- Fields that can be `null` with RailRadar although the sample provider always fills them: `stops[].lat`, `stops[].lon`, `stops[].distanceKm`, `stops[].platform`, `distanceKm`, `live.lat`, `live.lon`, `live.speedKmh`.
- `stops[].passing` comes only from RailRadar, whose schedule lists the whole route (`isHalt: false` for stations without a stop). irctc.dev's schedule has halts only, so a timetable from irctc.dev has passing stations only when the timetable enrichment (step 5 of the router, below) reached RailRadar, which costs no extra request beyond that enrichment. Their distances are then moved onto irctc.dev's scale. Otherwise every `passing` is `[]`.
- With irctc.dev: `stops[].platform` is `null` unless filled from RailRadar. irctc.dev reports no position, so `live.lat`/`live.lon`/`live.speedKmh` are projected (and `estimated: true`) once the reading is more than 2 minutes old, which is nearly always. `live.description` names the last reported place, which may be between stops ("Departed from Vambori"); it is `null` once projection has moved the train past what the reading said.

### 5. `GET /v1/pnr/:pnr`

`pnr` is 10 digits.

```json
{
  "data": {
    "pnr": "8524631907", "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09",
    "from": { "code": "MMCT", "name": "Mumbai Central" }, "to": { "code": "NDLS", "name": "New Delhi" },
    "boarding": { "code": "MMCT", "name": "Mumbai Central" },
    "classCode": "3A", "className": "AC 3 Tier", "chartPrepared": true, "fare": 3085,
    "passengers": [
      { "index": 1, "bookingStatus": "CNF", "currentStatus": "CNF", "coach": "B4", "berth": 23,
        "berthType": "Side Lower", "confirmed": true }
    ],
    "confirmationChance": null
  },
  "meta": {}
}
```

`confirmationChance` is between 0 and 1. It is `null` when every passenger is confirmed, when the provider cannot give a prediction, and always while `PNR_PREDICTION=off` (the default).

### 6. `GET /v1/stations/:code/board?type=departures|arrivals&hours=2|4|8`

Defaults: `departures`, `4`.

```json
{
  "data": {
    "station": { "code": "NDLS", "name": "New Delhi" },
    "rows": [
      { "trainNumber": "12302", "trainName": "Howrah Rajdhani",
        "scheduledTime": "2026-12-09T22:34:00+05:30", "expectedTime": "2026-12-09T22:34:00+05:30",
        "delayMinutes": 0, "platform": "9",
        "origin": { "code": "NDLS", "name": "New Delhi" }, "destination": { "code": "HWH", "name": "Howrah Jn" },
        "status": "on_time" }
    ]
  },
  "meta": {}
}
```

`status` is `on_time`, `late` (delay above 0), `boarding` (at the platform, on a departures board), `arrived`, `departed` or `cancelled`. A cancelled row has `expectedTime`, `delayMinutes` and `platform` set to `null`. Rows are sorted by `scheduledTime`.

### 7. `GET /v1/trains/between?from=CODE&to=CODE&date=YYYY-MM-DD`

`date` is the departure date at `from`; it defaults to today in IST. `startDate` is the day that run left its origin, the date to follow it by with `GET /v1/trains/:number?date=`. It is earlier than `date` for a train that reaches `from` on day 2 or later.

```json
{
  "data": [
    { "number": "12952", "name": "Mumbai Rajdhani", "startDate": "2026-12-09",
      "departure": "2026-12-09T16:55:00+05:30", "arrival": "2026-12-10T08:35:00+05:30",
      "durationMinutes": 940, "averageDelayMinutes": 4,
      "classes": [ { "code": "3A", "status": "AVL 42", "fare": 3085 } ] }
  ],
  "meta": {}
}
```

With RailRadar and irctc.dev `classes` is `[]` and `averageDelayMinutes` is `null`: both would cost extra upstream requests per train.

### 8. `GET /v1/trains/:number/punctuality`

```json
{
  "data": {
    "averageDelayMinutes": 12, "onTimePercent": 71,
    "stations": [ { "code": "RTM", "name": "Ratlam Jn", "averageDelayMinutes": 9 } ],
    "recentRuns": [ { "date": "2026-12-08", "delayMinutes": 31 } ],
    "disruptions": [ { "title": "Diverted", "detail": "Running on a diverted route between Bhopal Jn and Bhusaval Jn." } ]
  },
  "meta": {}
}
```

Only RailRadar has punctuality. `recentRuns` is always `[]` (the upstream has no per-run history), and a train without any delay history answers `not_found`. Without a RailRadar key this endpoint answers `upstream_unavailable`.

### 9. Shares

Lets friends follow a traveller's trains without accounts. One share per traveller: a first name and their trains. Friends enter the code once and see trains added later too. Stored only on this server.

`POST /v1/shares` with a JSON body answers `201`:

```sh
curl -X POST http://localhost:8787/v1/shares -H 'content-type: application/json' \
  -d '{"name":"Aarav","trips":[{"trainNumber":"12952","date":"2026-12-09","fromCode":"NDLS","toCode":"MMCT"}]}'
```

```json
{
  "data": { "code": "K7Q2MX", "name": "Aarav",
            "trips": [{ "trainNumber": "12952", "date": "2026-12-09", "fromCode": "NDLS", "toCode": "MMCT" }],
            "createdAt": "2026-12-09T22:10:00+05:30", "updatedAt": "2026-12-09T22:10:00+05:30",
            "key": "<43 characters>" },
  "meta": {}
}
```

- `name` is 1 to 40 characters; `trips` is a list of at most 20, each with `trainNumber` 5 digits, `date` a real date at most 366 days ahead, and station codes of 1 to 10 letters or digits. Trips already over and repeats are dropped. Unknown body fields are ignored.
- `passport` (optional, added in December 2026) is the owner's travel passport summary, worked out by their phone (see [Friend passports](#friend-passports) below). Every share answer has a `passport` field: the stored one in the answers to `POST` and `PUT`, `null` when none was uploaded. The body may be up to 32 KB.
- `code` is 6 characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ` (no `0`, `O`, `1` or `I`).
- `key` is returned only here. The server keeps just its SHA-256; the app stores the key and sends it as `X-Share-Key` to change or delete the share.
- `GET /v1/shares/:code` answers the share without `key`, leaving out trips more than three days past their date, or `404` when it does not exist or has expired. Who is reading decides what else is in it (see [Friend passports](#friend-passports)).
- `PUT /v1/shares/:code` with `X-Share-Key` and the same body as `POST` replaces the name and trips and answers the share. A body without `passport` (older app versions) keeps the stored passport; `"passport": null` removes it. A wrong key answers `404`, like an unknown code.
- `DELETE /v1/shares/:code` with `X-Share-Key` answers `204` with no body, also when the code does not exist.
- Friends go both ways. `PUT /v1/shares/:code/follows/:friend` with the `X-Share-Key` of `:code` records on `:friend`'s share that its owner added that code, and answers `204` (repeating it is harmless). `DELETE` on the same path takes it back, and the owner can take someone off with `DELETE /v1/shares/:code/followers/:friend` and their own key, so another phone on their account doesn't add that person back. `GET /v1/shares/:code/followers` with `X-Share-Key` answers `{ "followers": ["K7Q2MX"] }`, oldest first, leaving out codes that have lapsed; the app adds those people back. Only the owner can read the list, `GET /v1/shares/:code` never shows it, and a share keeps at most 200 followers.
- A share is removed 45 days after its last update or its last trip, whichever is later.

#### Friend passports

Added in December 2026. The owner's phone uploads a summary of their passport with the share; friends see it.

```json
{
  "name": "Aarav",
  "trips": [],
  "passport": {
    "updatedAt": "2026-12-09T22:00:00+05:30",
    "firstTrip": "2024-03-02",
    "periods": [
      { "key": "all", "trips": 14, "distanceKm": 18250.5, "minutes": 14400, "stations": 31, "states": 9,
        "overnight": 6, "delayedTrips": 5, "delayMinutes": 212, "knownDelays": 12 },
      { "key": "2026", "trips": 6, "distanceKm": 7300, "minutes": 5900, "stations": 14, "states": 5,
        "overnight": 2, "delayedTrips": 2, "delayMinutes": 75, "knownDelays": 6 }
    ],
    "stationCodes": ["MMCT", "NDLS", "BRC"],
    "recent": [ { "month": "2026-11", "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "fromCode": "MMCT",
                  "toCode": "NDLS", "delayMinutes": 6, "cancelled": false } ]
  }
}
```

- `updatedAt` is any ISO 8601 timestamp with an offset (stored and answered with `+05:30`); `firstTrip` a date or `null`. `periods`: at most 30, `key` is `all` or a year (`2026`); every figure is a whole number of at least 0 except `distanceKm`, any number of at least 0. `stationCodes`: at most 1,000. `recent`: at most 12, `month` is `YYYY-MM`, `trainName` 1 to 60 characters, `delayMinutes` a whole number of at least 0 or `null`. Station codes are accepted in any case. Anything wrong answers `400` "The passport is not valid."
- **Who sees it.** `GET /v1/shares/:code` takes two optional headers, `X-Viewer-Code` and `X-Viewer-Key`: the reader's own share code and key. When both are there and the key is right for that code (a share that has not expired), the reader is a friend: they get `trips` and `passport` (`null` if none was uploaded). The owner (their own code with their key) gets the passport too. Without the headers, with only one, or with a wrong key, the reader is anonymous and gets `trips` with `"passport": null`; a bad viewer key is never refused.
- **Hiding from one friend.** The owner can hide their trains and passport from a friend. A hidden friend who proves their code gets `"trips": []` and `"passport": null`, the same as a share with nothing in it, so they cannot tell they are hidden. Anonymous readers are not affected. All three routes take the owner's `X-Share-Key` (`400` without it, `404` with a wrong one):
  - `PUT /v1/shares/:code/hidden/:friend` answers `204`. Repeating it is harmless; `:friend` need not exist; your own code answers `400`. At most 200 are kept, the oldest go first.
  - `DELETE /v1/shares/:code/hidden/:friend` answers `204`, also for a code that was not hidden.
  - `GET /v1/shares/:code/hidden` answers `{ "hidden": ["K7Q2MY"] }`, oldest first, so the owner's other phones can show the setting. `GET /v1/shares/:code` never shows it.

### 10. Accounts (Sign in with Apple)

Optional. Signed-in users get their trains, friends, passport and share code back on a new phone.

- `POST /v1/auth/apple` with `{ "identityToken": "...", "authorizationCode": "..." }` (the code is optional) checks the token against Apple's keys, issuer and `APPLE_AUDIENCES`, finds or creates the account, and answers `{ token, account: { id, createdAt }, isNew }`. A token Apple did not sign answers `401 unauthorized`.
- Every route below takes `Authorization: Bearer <token>` and answers `401` without a valid one. Sessions unused for 180 days stop working; an account keeps its 10 newest.
- `GET /v1/me` answers the account. `DELETE /v1/me` deletes it with its data and share, revokes Apple's grant when a key is configured, and answers `204`.
- `GET /v1/me/data` answers `{ data, updatedAt }` (`null` before the first save). `PUT /v1/me/data` replaces it: `name`, `savedTrips` (with PNRs), `friendCodes`, `friendTrains`, `pastTrips` (opaque app records, up to 3,000) and `myShare` (`{ code, key }` or `null`). Up to 2 MB. A save can name the copy it replaces, `If-Match: "<updatedAt>"` (or `If-None-Match: *` for none yet); when another device saved since, it is refused with `409 conflict` and the app reads the new copy, joins its own changes and saves again. Without either header (older apps) any copy is replaced. `updatedAt` always moves forward, at least a second per save.
- `POST /v1/auth/signout` ends that session and answers `204`.
- Android signs in through Apple's web flow: Apple posts the result to `POST /v1/auth/apple/android`, which redirects (`303`) to `trainy://auth/apple?id_token=…&code=…&state=…` without signing in; the app then calls `POST /v1/auth/apple` as above. Its tokens are issued to `APPLE_SERVICES_ID`, which is then the `client_id` of the code exchange (with `redirect_uri`) and of the revoke. See [docs/android-client.md](docs/android-client.md).

### 11. Push notifications and Live Activities

Alerts about a saved trip, and Lock Screen Live Activity updates and starts, sent by the server while the app is closed. No sign-in: the APNs token is the identifier. Tokens are hex, 64 to 200 characters, in any case. Every route answers `204` with no body, `400 bad_request` for a bad token or body, or `429 rate_limited` past `PUSH_REGISTRATIONS_PER_MINUTE` `PUT`s from one address (`DELETE`s are not counted).

`PUT /v1/devices/:token` replaces the device's registration:

```json
{
  "environment": "production",
  "prefs": { "platform": true, "delays": true, "chart": true, "arrival": true, "journey": true },
  "trips": [ { "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS", "pnr": "8524631907", "platform": true } ],
  "friendTrips": [ { "trainNumber": "12952", "date": "2026-12-09", "fromCode": "NDLS", "toCode": "MMCT",
                     "name": "Aarav", "friendID": "K7Q2MX", "level": "basics" } ]
}
```

- `environment` is `sandbox` (development builds) or `production` (TestFlight and the App Store); it picks the APNs host.
- `trips`: at most 20; `trainNumber` 5 digits; `date` a real date, the run's start date at the train's origin (as for `GET /v1/trains/:number?date=`); station codes 1 to 10 letters or digits, the user's own boarding and destination stations; `pnr` 10 digits or `null` (may be left out). Repeats are dropped; unknown fields are ignored.
- `prefs.platform` controls platform alerts across all journeys. Older clients may send a per-trip `platform` field, which is ignored.
- `prefs.journey` (optional, added in December 2026, `false` when left out): "Along the way" alerts (see the table below).
- `friendTrips` (optional, added in December 2026, `[]` when left out): friends' trains to alert about, at most 20, besides the user's own `trips` (they do not count against them). Each has `trainNumber`, `date` and the friend's own `fromCode`/`toCode` as for `trips`, `name` (1 to 40 characters, shown in the alert), `friendID` (1 to 64 characters, the app's own identifier for the friend, sent back in the payload) and `level`: `arrived`, `basics` or `everything` (see [Friends' trains](#friends-trains) below). Repeats (same `friendID` and journey) are dropped. A friend's trip is tracked apart from the user's own, even on the same journey, and a registration with only `friendTrips` is watched like any other.
- Send the whole list each time the trips, friends' trips or preferences change. What was already sent for a trip (or a friend's trip, by `friendID` and journey) that stays in the list is remembered, so re-registering never repeats an alert, also when a friend's `level` changes. A registration not updated for 30 days is removed, or 4 days after the start date of its last trip when that is later (tickets are sold 60 days ahead), never later than 120 days after its last update. Registrations stored before `journey` and `friendTrips` existed load with `false` and `[]`.
- A token new to the server (or moving to the other environment) is checked with Apple first: the server sends it a silent push (`apns-push-type: background`, priority 5, `{ "aps": { "content-available": 1 } }`). If APNs answers `BadDeviceToken`, `Unregistered`, `ExpiredToken` or `DeviceTokenNotForTopic` (or 410), the request is refused with `400 bad_request` ("This push token is not valid for Trainy.") and any old registration of the token removed. If APNs accepts it, the device is validated. Without the APNs settings, or when APNs could not be reached, the registration is stored but not watched; the watcher checks it again (at most every 15 minutes, 20 per minute). Only validated devices are watched, so an invented token never causes a rail lookup or a PNR check.
- `DELETE /v1/devices/:token` removes it, also when unknown, together with the push-to-start tokens tied to it.

`PUT /v1/live-activities/:token` with the Live Activity's push token registers one journey:

```json
{ "environment": "production", "deviceToken": "<the phone's device token>", "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" }
```

`deviceToken` (required) must be registered with `PUT /v1/devices/:token` in the same environment, else `404 not_found`. At most 20 Live Activities per device (`429 rate_limited` beyond). A Live Activity token cannot be checked with a test push (any push to it changes what the Lock Screen shows), so it is trusted through its device: it is watched only while that device is validated. It is removed once its journey ends (after the `end` push), 2 days after its last update, or by `DELETE /v1/live-activities/:token`.

`PUT /v1/live-activities/start-tokens/:token` with the app's push-to-start token (`Activity<TrainActivityAttributes>.pushToStartTokenUpdates`, iOS 17.2 and later) lists the trips whose Live Activity the server should start, about 3 hours before departure:

```json
{ "environment": "production", "deviceToken": "<the phone's device token>",
  "trips": [ { "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" } ] }
```

- At most 20 trips; `deviceToken` as for a Live Activity (a start token cannot be checked with a test push either: it would start an activity). One start token per device: a new one replaces the device's old one. Send the whole list each time it changes (trips the user wants live and that are not live yet); a trip that stays keeps its "started" mark, so it is never started twice. Removed on the same terms as a device registration, with its device, or by `DELETE /v1/live-activities/start-tokens/:token`.

**Alerts** (`apns-push-type: alert`, topic `APNS_TOPIC`, priority 10), each only when its preference is `true` and never twice. APNs gives up on a phone it cannot reach after an hour (12 hours for a cancellation, a chart or a friend's arrival), and a newer platform, delay or arrival alert takes the older one's place on the phone (`apns-collapse-id`):

```json
{ "aps": { "alert": { "title": "12951 Mumbai Rajdhani", "body": "Platform 5 at Mumbai Central",
                       "loc-key": "Platform %@ at %@", "loc-args": ["5", "Mumbai Central"] },
           "sound": "default", "thread-id": "12951-2026-12-09" },
  "trip": { "trainNumber": "12951", "date": "2026-12-09" } }
```

The body is shown in the app's language: `loc-key` is the English template (`%@` for each value, the key of the app's `Localizable.strings`, listed in `localization/sources/core-push.json`) and `loc-args` its values (names, codes, numbers, times, dates). An app without that key shows the template filled with the values, which is exactly `body`. A friend's title comes the same way as `title-loc-key` and `title-loc-args`; own trips' titles are the train's number and name.

| Preference | When | Example body |
|---|---|---|
| `platform` | Trips whose `platform` is `true` too. Once there is a live reading: the platform at `fromCode` is first known or changes before departure from it; after departure, the platform at `toCode` likewise. | `Platform 5 at Mumbai Central`, `Platform changed to 6 at Mumbai Central` |
| `delays` | The delay at the next relevant stop (`fromCode` before departure, then the next stop) reaches 15 min, or moves by 15 min or more since the last delay alert, either way. Also a cancellation: the trip stops being watched only once that notice went out (or APNs refused it for good), so a timeout, 429 or 5xx is tried again next minute. | `Running 25 min late. Departs Mumbai Central at 17:25.`, `Now running on time. Arrives New Delhi at 08:32.`, `Cancelled for the journey on 9 Dec.` |
| `chart` | Trips with a `pnr`: the chart is prepared. Looked up at most every 30 min per PNR, from 6 h before departure until departure. A PNR replaced while its lookup or notice is under way does not mark the new booking as announced. | `Chart prepared. Coach B4, berth 23.` |
| `arrival` | About 30 min before the expected arrival at `toCode` ("approaching", left out when the journey is first seen in its last 15 min), and about 15 min before it. | `About 28 min to New Delhi. Due at 08:32.`, `Arriving at New Delhi in about 15 min. Platform 3.` |
| `journey` | "Along the way", once there is a live reading: the train left `fromCode` (only within 30 min of it; a departure seen later is passed over), and `toCode` is the next stop (not on a one-stop journey, nor when an `arrival` alert goes out at the same time). | `Left Mumbai Central at 17:05, 5 min late. Arrives New Delhi at 08:37.`, `Next stop: New Delhi, about 25 min. Platform 3.` |

Times in alert text are IST.

#### Friends' trains

Alerts about a friend's journey (their `fromCode` and `toCode`), whatever the device's own `prefs`, by `level`:

| Alert | `arrived` | `basics` | `everything` | Example title and body |
|---|---|---|---|---|
| Arrived at `toCode` (live reading only, within an hour of it) | yes | yes | yes | `Aarav's train has arrived`, `12951 Mumbai Rajdhani reached New Delhi at 08:41, 6 min late.` |
| Cancelled | | yes | yes | `Aarav's train is cancelled`, `12951 Mumbai Rajdhani on 9 Dec is cancelled.` |
| Left `fromCode` (live reading only, within 30 min of it) | | yes | yes | `Aarav's train has left`, `12951 Mumbai Rajdhani left Mumbai Central at 17:00, on time. Due in New Delhi at 08:42.` |
| Delay: from 30 min, then each time it grows by 30 more | | yes | | `Aarav's train is running late`, `12951 Mumbai Rajdhani is running 35 min late. Due in New Delhi at 09:07.` |
| Delay: every change an own `delays` alert would announce (15 min either way) | | | yes | `Aarav's train is on time`, `12951 Mumbai Rajdhani is back on time. Due in New Delhi at 08:32.` |
| About 60 min before arrival at `toCode` (left out within the last 10 min) | | yes | yes | `Aarav's train is nearly there`, `12951 Mumbai Rajdhani is due in New Delhi at 08:52, in about 57 min.` |
| Platform at `toCode` first known or changed (for a pickup) | | | yes | `Platform for Aarav's train`, `Platform 3 at New Delhi for 12951 Mumbai Rajdhani.` |

The payload has the same `trip` as an own alert plus the friend; its own thread:

```json
{ "aps": { "alert": { "title": "Aarav's train has arrived", "body": "12951 Mumbai Rajdhani reached New Delhi at 08:41, 6 min late.",
                       "loc-key": "%@ reached %@ at %@, %@ min late.", "loc-args": ["12951 Mumbai Rajdhani", "New Delhi", "08:41", "6"],
                       "title-loc-key": "%@'s train has arrived", "title-loc-args": ["Aarav"] },
           "sound": "default", "thread-id": "friend-K7Q2MX-12951-2026-12-09" },
  "trip": { "trainNumber": "12951", "date": "2026-12-09" },
  "friend": { "name": "Aarav", "friendID": "K7Q2MX" } }
```

**Live Activity updates** (`apns-push-type: liveactivity`, topic `<APNS_TOPIC>.push-type.liveactivity`). Times are unix seconds:

```json
{ "aps": { "timestamp": 1796834400, "event": "update",
           "content-state": { "status": "running", "delayMinutes": 20, "nextStopName": "Kota Jn", "nextStopArrival": 1796853900,
                              "destinationArrival": 1796872920, "platform": "3", "progress": 0.324, "updatedAt": 1796834400 },
           "stale-date": 1796836200 } }
```

- `status`: `upcoming` (not yet left `fromCode`), `running`, `arrived` (reached `toCode`) or `cancelled`. `delayMinutes` is the delay at the next relevant stop, as for alerts. `nextStopName`/`nextStopArrival`: `fromCode` and its expected departure while upcoming, then the next stop and its expected arrival; `null` once over. `destinationArrival`: expected arrival at `toCode`. `platform`: at `fromCode` before departure from it, at `toCode` after. `progress`: 0 to 1 along the user's own journey, by distance (by stops when distances are unknown). `updatedAt`: when the reading behind it was taken.
- An `update` is sent when the status, platform or next stop changes, or when a new live reading changes anything shown; never for the same reading twice. `stale-date` is 30 min after the push.
- `end` is sent when the journey reaches `toCode` or the train is cancelled, with `dismissal-date` (and `stale-date`) 15 min after the push.
- Priority 10 for the first update, a platform change, a delay change of 15 min or more, the last 15 min before arrival and `end`; 5 otherwise.

**Live Activity starts** (push-to-start; same push type and topic, priority 10). For each trip of a start token, from 3 h before the expected departure at `fromCode`, once:

```json
{ "aps": { "timestamp": 1796823060, "event": "start",
           "content-state": { "status": "upcoming", "delayMinutes": 0, "nextStopName": "Mumbai Central", "nextStopArrival": 1796817600,
                              "destinationArrival": 1796872920, "platform": null, "progress": 0, "updatedAt": 1796821200 },
           "attributes-type": "TrainActivityAttributes",
           "attributes": { "trainNumber": "12951", "trainName": "Mumbai Rajdhani", "date": "2026-12-09", "fromCode": "MMCT",
                           "toCode": "NDLS", "fromName": "Mumbai Central", "toName": "New Delhi" },
           "alert": { "title": "12951 Mumbai Rajdhani",
                      "body": { "loc-key": "Leaves %@ at %@. Follow it live on your Lock Screen.", "loc-args": ["Mumbai Central", "17:00"] } },
           "input-push-token": 1, "stale-date": 1796824860 } }
```

- `attributes-type` is the Swift type's name and `attributes` has exactly its `Codable` keys (`Sources/TrainyCore/LiveActivity.swift`); `content-state` is the same as for updates. Apple requires the `alert` with a start. A Live Activity's alert takes the template as a `{ loc-key, loc-args }` dictionary in place of the text (the flat `loc-key` of ordinary alerts is not read there): `Leaves Mumbai Central at 17:00. Follow it live on your Lock Screen.` in English. `input-push-token: 1` asks iOS 18 and later for an update token for the new activity; the app receives it through `Activity.activityUpdates` and registers it with `PUT /v1/live-activities/:token` as usual.
- Not sent when the device already registered a Live Activity for that trip (the app started one itself), nor once the trip arrived or was cancelled. A failure on the network or with a 5xx or 429 is tried again next minute; a token APNs reports as gone is removed.

How the server watches (`src/push/PushWatcher.ts`): once a minute it looks at every trip (own or a friend's) with a validated device registration, a Live Activity or a start token of a validated device, groups them by train run, and reads each run whose watch window is open (from 6 h before the scheduled departure at `fromCode` until an hour after the arrival at `toCode`, plus the known delay) once, through `RailService`, so the cache and the live refresh rules apply: one live reading per run per `LIVE_REFRESH_SECONDS` to `LIVE_REFRESH_MAX_SECONDS` however many devices follow it, shared with app users. While every trip of a run is more than 2 h from departure (3 h for a Live Activity due to start), the run is read at most every 15 min. Track geometry and coach order are never fetched for it. Trips far from today cost nothing. At most `PUSH_MAX_RUNS` runs are looked at per minute, nearest dates first. A token APNs reports as gone (410, `BadDeviceToken`, `Unregistered`) is removed; a push that failed on the network or with a 5xx or 429 is tried again next minute. Without the APNs settings the watcher makes no upstream requests and sends nothing.

A friend's trip on a run someone already watches costs nothing more: a run is read once per minute however many own and friend trips are on it.

Expiry runs on its own timer every 10 minutes (and at start-up), with or without the APNs settings, so registrations never outlive the limits above.

#### Android

`PUT /v1/devices/:token` also takes `"platform": "android"` (default `ios`) with the FCM registration token as `:token` (kept exactly as sent) and no `environment`. The token is checked with an FCM `validate_only` send instead of a silent push. Android devices get the same alerts as FCM data messages, and Live Updates (`PUT /v1/live-updates/:token`, a list of trips per FCM token) get the Live Activity content state as data messages. Nothing reaches Android without `FCM_SERVICE_ACCOUNT`. The full contract is in [docs/android-client.md](docs/android-client.md).

### 11a. `GET /v1/weather?lat=&lon=&hours=true|false`

Current weather and up to 10 days of hourly forecast from WeatherKit REST, for the Android app. Not in the `{ data, meta }` envelope. Positions are rounded to 2 decimals and cached 20 minutes. `503 upstream_unavailable` when WeatherKit is not configured or fails with nothing cached. See [docs/android-client.md](docs/android-client.md).

### 12. `GET /v1/stations/stats?window=3h|today&region=all|north|west|south|east|central|northeast`

Added in December 2026. A delay board of stations, like an airport delay map. Defaults: `3h`, `all`. Wrapped in the envelope like shares (`meta.source` is the provider name, `cached: false`).

```json
{
  "data": {
    "window": "3h", "region": "all", "generatedAt": "2026-12-09T22:10:00+05:30",
    "stations": [
      { "code": "NDLS", "name": "New Delhi", "region": "north", "lat": 28.64, "lon": 77.22,
        "departures": { "count": 12, "onTimePercent": 58, "averageDelayMinutes": 24, "cancelledPercent": 0 },
        "arrivals": { "count": 9, "onTimePercent": 44, "averageDelayMinutes": 51, "cancelledPercent": 11 },
        "severity": "major" }
    ]
  },
  "meta": {}
}
```

- **No upstream request, ever.** The quotas are monthly and small, so the figures come only from data the server fetches anyway: every train it assembles with a live reading (for the app or the push watcher) and every station board. So they cover the trains and stations Trainy's users look at, not the whole network.
- Each arrival or departure seen there is one observation (station, train, IST date of the scheduled time, arrival or departure, minutes late with early as 0, cancelled, and when it happened or is now expected). Only events whose scheduled or expected time has come are recorded, so a prediction hours ahead never counts; a train already past its scheduled time counts with its expected delay. A later sighting of the same event replaces it. A train run or a board is recorded at most once a minute.
- `window`: `3h` is events in the last three hours (by when they happened or are now expected, so a train running late right now is included), `today` since 00:00 IST. A station is listed only with at least 3 observations in the window.
- `departures` and `arrivals` are `null` when there are none. `count` includes cancelled trains; `onTimePercent` (within 15 min) and `averageDelayMinutes` are over trains that ran (0 when none ran); percentages are whole numbers.
- `severity` is the worse of the two: `major` when the average delay is 45 min or more, under 50% are on time or 10% or more are cancelled; `minor` when the average is 20 min or more or under 75% are on time; else `good`. Stations are sorted `major` first, then by number of observations.
- `region` comes from a built-in table of about 260 major stations by state (`src/data/regions.ts`: north = Delhi, Punjab, Haryana, Himachal, J&K, Uttarakhand, Uttar Pradesh, Chandigarh, Rajasthan; west = Gujarat, Maharashtra, Goa; central = Madhya Pradesh, Chhattisgarh and Nagpur; east = Bihar, Jharkhand, West Bengal, Odisha; northeast = Assam and beyond; south = Telangana, Andhra Pradesh, Karnataka, Tamil Nadu, Kerala, Puducherry), else from the station's coordinates by a rough rule documented there, else `null` (such stations appear only under `all`). `name`, `lat` and `lon` are what the trains and boards said about the station (`lat`/`lon` `null` when no timetable gave coordinates).
- Observations are kept 36 hours, at most 50,000 (oldest dropped first), in memory, and written to `DATA_DIR/station-stats.json` at most once a minute and when the server stops, so a restart keeps them.
- A wrong `window` or `region` answers `400 bad_request`. The usual per-IP limit (`RATE_LIMIT_PER_MINUTE`) applies.

## Sample provider

Active when neither `IRCTCDEV_API_KEY` nor `RAILRADAR_API_KEY` is set, and never with `NODE_ENV=production`. It is never mixed with real providers, so a failing real provider is never answered with sample data. All times are generated relative to the time of the request, so the data always looks current:

| Train | Route | State | PNR |
|---|---|---|---|
| 12951 Mumbai Rajdhani | MMCT to NDLS | Left 5 h 10 min ago, near Godhra at 118 km/h, on time | `8524631907`: 3A, chart prepared, one passenger CNF B4 23 |
| 12302 Howrah Rajdhani | NDLS to HWH | Departs in 1 day 18 h | `6312084475`: 2A, two passengers CNF A2 15 and 16 |
| 12628 Karnataka Express | NDLS to SBC | Departs in 9 days 22 h | `2457719036`: 3A, two passengers on the waiting list, chance 0.82 (with `PNR_PREDICTION=on`) |

It also has station boards for `NDLS` and `MMCT`, trains between `MMCT`/`NDLS` and `NDLS`/`HWH` in both directions, and a search directory of 28 trains and 44 stations (`src/data/directory.ts`).

Every other train named on a board, in a between list or in the directory (32 of them, `src/providers/sample/services.ts`) has a generated daily timetable, so it can be opened and followed too. These leave at a fixed clock time every day, and the provider shows the run that is on the way right now, or else the next one to leave. A running one is placed between its last and next stop. Boards are generated relative to the request time and are not tied to these timetables, so a board time and the timetable of the same train can differ.

Any other train, PNR or station is `not_found`. The three trains above have one generated run each; asked for on another date they give the timetable for that date with `live: null`. The generated daily trains have live status on any date. As with real providers, `live` stays `null` until 30 minutes before a run's departure.

## Architecture

Ports and adapters. Dependencies point inwards: HTTP knows services, services know the provider port, and nothing knows a concrete provider except its adapter and the composition root.

```
src/
  domain/         contract.ts   the HTTP contract as zod schemas (single source of truth)
                  model.ts      provider-facing types (timetable, live snapshot, board entries)
                  time.ts stops.ts board.ts pnr.ts geo.ts errors.ts liveStops.ts    pure logic
  providers/
    RailProvider.ts             the port: one method per capability, `supports()`, `callSourced()`
    irctcdev/                   client.ts, schemas.ts, mappers.ts, IrctcDevProvider.ts
    railradar/                  client.ts (HTTP), schemas.ts (zod for upstream payloads),
                                mappers.ts (pure payload to domain), RailRadarProvider.ts
    router/                     ProviderRouter.ts (a RailProvider over an ordered list),
                                CircuitBreaker.ts, enrich.ts
    sample/                     SampleProvider.ts and its data
  services/       cache.ts (Cache port + in-memory TTL), CachedFetcher.ts, RailService.ts, assembleTrain.ts
  budget/         RequestBudget.ts and its stores (JSON file, memory)
  shares/         ShareRepository.ts (JSON file, memory), ShareService.ts
  stats/          StationStatsRepository.ts (JSON file, memory), StationStatsService.ts (station delay board,
                  fed by RailService through its `observer`)
  push/           model.ts, PushRepository.ts (file per token, memory), PushService.ts (registrations),
                  journey.ts (one user's journey, content state, alert texts), PushWatcher.ts (the scheduler),
                  ApnsSender.ts (HTTP/2 to APNs with a provider JWT)
  http/           app.ts (buildApp(deps)), routes.ts, validation.ts
  data/           directory.ts   well-known stations and trains
                  regions.ts     station regions for the delay board
  config.ts       environment parsing
  container.ts    composition root: Config to the object graph buildApp needs
  server.ts       entry point
test/             mirrors src/; fixtures/railradar holds RailRadar's documented examples,
                  fixtures/irctcdev trimmed real irctc.dev responses (and doc-* examples)
```

How a train request is answered (`RailService.getTrain`):

1. Fetch the timetable (date-independent, cached 24 h). This is the only essential part. Pick the run (`date`, or the current run, see above).
2. In parallel, fetch track geometry (7 days) and the live reading of that run, keyed by train and date so dated and undated requests share it. A reading is taken only from `LIVE_LEAD_MINUTES` before departure until the run is over (at most 12 h after its scheduled arrival), and at most once per refresh interval; outside that window the last reading, if any, is used without asking.
3. The coach order comes with the RailRadar schedule, so no separate request is made for it. Only a provider whose timetable has no formation is asked for it (cached 7 days).
4. `assembleTrain` projects the reading to now (`domain/projection.ts`) and merges the parts: scheduled times for the journey date, expected times and platforms from live data, the current delay carried to the stops ahead, and stop statuses. If geometry, live status or formation cannot be had, the response degrades (`route` from stop coordinates, `live: null`, `formation: []`) instead of failing.

### Live readings and projection

Live status is the bulk of upstream use, so it is read rarely, shared by everyone and carried forward in between, the way the RailOne app does (`domain/refresh.ts`, `domain/projection.ts`):

- **When a reading is taken.** From `LIVE_LEAD_MINUTES` (30) before the scheduled departure. While the train runs, every `LIVE_REFRESH_SECONDS` (5 min), stretched to `LIVE_REFRESH_MAX_SECONDS` (15 min) while the next stop is expected more than `LIVE_LONG_STRETCH_MINUTES` (45) away. Never again once a reading says the run arrived or was cancelled. Before the first reading `live` is `null` and the stops follow the timetable.
- **Never more often than that, whatever the number of users.** Every reading is cached per train and run, and concurrent requests share one call (a test fires 1,000 requests from 1,000 addresses and sees one upstream call).
- **Between readings** the last reading is projected to now: stops whose expected departure has passed become departed, the next stop follows, expected times ahead are the reading's own prediction or else scheduled plus the last known delay (held constant), and the position is interpolated by time between the last departed stop (or the reported position, when the reading had the train on that leg) and the next stop, along the track geometry when there is one. A stop the reading had not reached is not passed before the reading's time, so a train later than its delay says waits just short of that stop until the next reading. A projected `live` is flagged `estimated: true` and `meta.readingAt` gives the reading's time.

## Caching and the budget

Every provider call goes through `CachedFetcher`, in front of an in-memory TTL cache.

| Data | Lifetime |
|---|---|
| Live train status | 5 to 15 min while running (see above); none before `LIVE_LEAD_MINUTES` ahead of departure; kept 3 days once arrived or cancelled |
| Station board | 5 min, one reading per station (8 h window) for both views and every window |
| PNR status | 30 min while the chart is open; once it is prepared, until the journey ends (3 days after its date); after that, not asked again (30 days) |
| PNR confirmation chance (`PNR_PREDICTION=on`) | until the journey ends; asked again only when a passenger's status changes |
| Schedule, search, trains between, punctuality | 24 h |
| Route geometry, formation | 7 days |
| Disruptions | 6 h |
| Enrichment answers (the later provider's timetable: stations without a stop, platforms, coach order) | 14 days, kept apart from the schedule, so a train's schedule is re-read daily but RailRadar is asked about it about twice a month |

**Kept across restarts.** The long-lived entries (schedule, route, formation, search, trains between, punctuality, disruptions, enrichment answers) are written to `DATA_DIR/provider-cache.json` every 10 minutes and when the server stops, and read back at start, so a deploy doesn't send every train's first request back to the providers. PNRs, live readings and station boards are never written to disk.

Every cache key names the resource only (train and run, station, PNR, query text), never the caller: one reading serves every user.

Besides plain caching it does five things to save upstream requests:

- **Stale on failure.** When the provider fails or the budget is spent, an expired entry is served with `meta.stale: true`. Expired entries are kept for 7 days for this. With nothing to fall back on, the typed error is returned.
- **Not found is remembered** for up to an hour, so a mistyped train number costs one request, not one per retry.
- **Back-off.** After an upstream failure the same lookup is not tried again for 60 s.
- **One call for concurrent requests** for the same thing.
- **Shared calls.** Departures, arrivals and every window of a station board come from one cached upstream call. The network-wide disruption list is fetched once for all trains. A PNR prediction is requested only when some passenger is not confirmed, and is off by default.

The sample provider's data moves with the clock, so it caps every lifetime at 30 s (`RailProvider.maxCacheTtlMs`).

Each provider has its own budget (`src/budget`). It counts every upstream request before it is sent, retries included, because RailRadar counts every request made with a valid key whatever its status. At the cap (`RAILRADAR_MONTHLY_BUDGET`, `IRCTCDEV_MONTHLY_BUDGET`) no request leaves the server for that provider: the router asks the next one, and when none can be asked the caller gets stale data or `rate_limited`. The counts are written to `DATA_DIR/budget.json` (RailRadar) and `DATA_DIR/budget-irctcdev.json` on every request, so a restart does not reset them, and they start again when the calendar month changes in IST.

Two more limits sit in front of every upstream request. Both refuse with `rate_limited`, which callers turn into stale data where there is some:

- **Per minute** (`RAILRADAR_PER_MINUTE`, `IRCTCDEV_PER_MINUTE`): RailRadar's plans limit requests per minute and still count the refused ones, so the server never goes over. irctc.dev also sends `RateLimit-*` headers per endpoint group; when a window is used up (or a 429 arrives) that group is not asked again until it resets.
- **Pacing** (off for RailRadar unless `RAILRADAR_PACE_BURST` is set; on for irctc.dev): by any moment at most `budget × share of the month gone + RAILRADAR_PACE_BURST` may be used. A spike on day one cannot spend the whole month.

Each client IP is also limited to `RATE_LIMIT_PER_MINUTE` requests (429 with `Retry-After`; `/health` is exempt).

`loadtest/simulate.ts` replays an hour of 1k and 10k app users through the real service and router and counts upstream calls and rupees per provider (see [Cost](#cost)). `loadtest/http.ts` load-tests the built server with autocannon.

RailRadar bills by billing period rather than calendar month. To stay safe when the two differ, the client reads the `X-RateLimit-Remaining-Month` response header and raises the local count when the upstream reports less left than the local count implies.

Worst-case cost of one request, in upstream calls: train 3 with RailRadar alone, up to 4 through the router (timetable and its enrichment, geometry, live status; then one live call per run every 5 to 15 minutes, shared by everyone watching), PNR 1 (2 with `PNR_PREDICTION=on`), board 1, between 1, punctuality 2, search 1.

## Privacy

- Outbound requests carry the lookup itself (train number, station code, date, search text, PNR) and the API key (`Authorization` for RailRadar, `x-api-key` for irctc.dev). Nothing about the app user or their device is forwarded. Tests assert both header sets.
- A PNR is never logged in full: URLs and error text are masked to the last three digits (`*******907`) before logging, and Fastify's own request logging is switched off because it prints raw URLs.
- Share records (a first name, trains, the passport summary the owner's phone uploaded, the codes of friends who added them and of friends hidden from) stay in `DATA_DIR/shares.json` and are never sent upstream. The passport is shown only to readers who prove their own share code.
- Usage counts (`DATA_DIR/usage.json`) hold, per IST day, the number of requests and of distinct app clients by platform and build. A client is a hash of the IP address, platform and build with a random salt that is replaced at midnight IST, so a client cannot be linked across days. Only the current day's salt and hashes are kept (so a restart does not count anyone twice) and both are thrown away when the day changes. IP addresses are never stored. Days older than 120 are dropped.
- Station delay stats (`DATA_DIR/station-stats.json`) hold station codes, names and coordinates, train numbers, dates and delays only: nothing about who looked at them.
- Push registrations (for the privacy policy). A device registration (`DATA_DIR/devices/`, one file per device, named by a hash of the token) stores: the APNs device token, the APNs environment, whether Apple accepted the token, the five alert preferences, the trips the user saved (train number, date, boarding and destination station, the PNR when they entered one,) and the friends' trains they asked alerts for (train number, date, stations, the friend's first name, the app's identifier for the friend and the alert level), with what has been sent for each. It is replaced on every registration and removed by `DELETE`, or 30 days after its last update (4 days after the start of its last trip when that is later, never later than 120 days). A Live Activity registration (`DATA_DIR/live-activities/`) stores the Live Activity push token, the device token it belongs to, the environment, one trip (no PNR) and the last content sent; it is removed when the journey ends, by `DELETE`, or 2 days after its last update. A push-to-start registration (`DATA_DIR/live-activity-starts/`) stores the push-to-start token, the device token, the environment and up to 20 trips (no PNR) with whether each was started; it is removed with its device, by `DELETE`, or on the same terms as a device registration. An Android device registration is the same with the FCM registration token and `platform: "android"`; Android Live Updates (`DATA_DIR/live-updates/`) store the FCM token and up to 20 trips (no PNR) with the last content sent, removed by `DELETE`, with the device, when a journey ends, or 2 days after the last update. No account or device identifier other than the push token is stored, the only names are the first names of friends the user asked alerts for, and nothing is linked to an account. Tokens are sent only to Apple (APNs) or Google (FCM); the train and PNR lookups the watcher makes carry only the train, date or PNR, like any other lookup. Tokens, PNRs, the APNs key and its JWT are never logged (request logs show `/v1/devices/:token`); the watcher logs counts only. In memory only: the last PNR status per PNR (30 min) and the last delay per run.
- Weather requests send WeatherKit only the position rounded to 2 decimals (about 1 km); the request log leaves out the query (`/v1/weather`).
- Accounts store Apple's per-app user ID, hashed session tokens and the synced data, one file each in `DATA_DIR/accounts/`. No email address or name is taken from Apple. Request bodies and the `Authorization` header are never logged. Deleting an account removes its file and its share.

## Providers and routing

`src/container.ts` builds every provider whose key is set, in `PROVIDER_ORDER`, each with its own `RequestBudget` and circuit breaker, and puts a `ProviderRouter` (`src/providers/router`) in front of them. The router implements `RailProvider`, so the services do not know there is more than one.

What each provider serves:

| Capability | irctc.dev | RailRadar |
|---|---|---|
| Train search | names; a full 5-digit number through its schedule; partial numbers not (name search ignores digits) | yes |
| Station search, timetable, live status, station board, trains between, PNR status | yes | yes |
| Disruptions | cancellations only (`/trains/cancelled`) | cancellations, diversions, reschedules |
| Track geometry, coach formation, PNR confirmation chance, punctuality | no | yes |

For each request the router:

1. walks the capability's order (`PROVIDER_ORDER_<NAME>`, else `PROVIDER_ORDER`);
2. skips a provider that cannot answer that capability, whose budget is spent (monthly cap, pacing or per-minute), or whose circuit is open;
3. on a failure (error, timeout, unreadable answer) or a refusal (401/402/403 = key or credits refused, 429, our budget) asks the next one. "Not found" is an answer and is not asked elsewhere;
4. counts failures per provider: after `CIRCUIT_FAILURES` in a row the provider is skipped for `CIRCUIT_COOLDOWN_SECONDS`, then gets one trial request; success closes the circuit, failure opens it again. A refused key or credits opens it at once for at least 15 minutes (or the `Retry-After`). Rate limits and "unsupported" do not count as failures;
5. when the answer is a timetable without platforms, coach order or coordinates, and a later provider has budget, asks that one too and fills the gaps (`PROVIDER_ENRICH`), taking its stations without a stop (`stops[].passing`) along when the first answer has none. The merged timetable is what is cached, for 24 h;
6. reports the provider that answered as `meta.source`.

The sample provider is used only when no key is set, and never alongside real providers, so a real provider failing is never answered with made-up data. `NODE_ENV=production` without a key stops the server from starting.

### Cost

`npx tsx loadtest/simulate.ts` sends two hours of app traffic through the real service, cache and router: every user follows two trains (half of them followed undated, as the run on the way, half for a trip three days out), 40% have a PNR, the app refreshes every 90 s while a train moves, and each user opens a train's punctuality once an hour and a board or a search now and then. Trains are a synthetic network of 3,000 daily trains (random departure times, 4 to 30 h long, a halt every 20 to 120 min, a fixed delay), so the refresh rules see trains about to leave, running, on long stretches and done. The first hour warms the cache; the second is measured. Calls a month: the measured hour × 720 for live status, PNRs and boards (an upper bound: as if that hour lasted all day), and one call per resource per lifetime for everything cached longer. Prices: irctc.dev ₹0.99 per 1k, RailRadar ₹30 per 1k.

| Users | Rules | irctc.dev calls/month | RailRadar calls/month | ₹/month (irctc.dev + RailRadar) |
|---|---|---|---|---|
| 1k | before (live every 60 s from 48 h ahead, PNR every 10 min, chance on, boards 2 min, route 24 h, punctuality 6 h) | 14,453,880 | 1,354,800 | 54,953 (14,309 + 40,644) |
| 1k | after, defaults, uncapped | 2,574,600 | 98,074 | 5,491 (2,549 + 2,942) |
| 1k | after, `PNR_PREDICTION=on` | 2,574,600 | 106,084 | 5,731 |
| 1k | after, RailRadar only | 0 | 2,651,884 | 79,557 |
| 10k | before | 76,718,370 | 11,877,900 | 4,32,288 (75,951 + 3,56,337) |
| 10k | after, defaults, uncapped | 15,614,130 | 171,703 | 20,609 (15,458 + 5,151) |
| 10k | after, `PNR_PREDICTION=on` | 15,614,130 | 250,753 | 22,981 |
| 10k | after, RailRadar only | 0 | 15,714,343 | 4,71,430 |

What is left after the change, a month at 1k users: irctc.dev live 1.63M (was 11.97M), PNR status 0.75M (was 2.26M), boards 0.15M; RailRadar punctuality 74k, timetable enrichment 21k, route 3k (was 1.15M chances, 160k punctuality, 21k route). At 10k: live 7.2M, PNR 7.6M, boards 0.7M; RailRadar punctuality 90k, enrichment 71k, route 10k.

The uncapped rows are demand. With the default budgets (`IRCTCDEV_MONTHLY_BUDGET=10000`, `IRCTCDEV_PER_MINUTE=10`, `RAILRADAR_MONTHLY_BUDGET=100`, the free plan) spending stops at ₹13 a month, and in the simulation 43% (1k) and 69% (10k) of app requests get `rate_limited`, mostly from irctc.dev's 10 requests a minute: 1k users need about 60 a minute. Raise those two irctc.dev settings to the plan bought. RailRadar at 100 a month covers almost nothing at either size; what it does get goes first to whoever asks first (punctuality, route, coach order, timetable enrichment), never to confirmation chances unless `PNR_PREDICTION=on`.

## Adding another provider

For example one built on the RailKit Node SDK:

1. Create `src/providers/railkit/RailKitProvider.ts` implementing `RailProvider`. Keep the two halves separate as the other adapters do: a thin client that performs the calls, and pure mapper functions from the SDK's types to the domain types in `src/domain/model.ts` and `src/domain/contract.ts`. Throw the typed errors listed in `RailProvider.ts`; declare what it cannot answer with `supports()`; return timestamps in ISO 8601 `+05:30` and station codes in upper case; do no caching.
2. Add its name to `ProviderNameSchema` in `src/domain/contract.ts` and `PROVIDER_ORDER`'s allowed names in `src/config.ts`. This adds a `meta.source` value, so tell the app team.
3. Build it in `src/container.ts` with its own `RequestBudget` (call `budget.consume()` wherever one billable upstream request is made) and circuit breaker.
4. Save real or documented responses under `test/fixtures/<provider>/` and test each mapper against them, as `test/providers/irctcdev/mappers.test.ts` does. Run the HTTP layer over the new provider with a fake transport, as `test/http/irctcdev.test.ts` does, and validate each response with the contract schemas.

## irctc.dev mapping: what is verified

Written from the OpenAPI document (<https://irctc.dev/openapi.json>, which has examples but no response schemas), the fuller examples on <https://irctc.dev/docs>, and nine real requests made on 10 December 2026: live status of 12951 (today, not started) and of 12627 (today, not started; yesterday, under way), the 12951 schedule, the NDLS live board, a station search, MMCT→NDLS trains between, a name search for `12951` and one request without a key. Trimmed copies are under `test/fixtures/irctcdev/`; the `doc-*` files are documentation examples. PNR and cancellations were not called (no real PNR was to be used) and are marked `UNVERIFIED against live API` in `mappers.ts`.

What the real answers showed, and how it is handled:

| Finding | Handling |
|---|---|
| Live status names stops but gives no station codes, and the spelling and case differ from the schedule ("Ksr Bengaluru", "KSR Bengaluru", "V Lakshmibai Jhansi Jhs"). | Stops are matched to the timetable by name and distance in running order (`domain/liveStops.ts`); unmatched ones are dropped. |
| Live status lists the last reported place even where the train does not stop ("Vambori", status `current`). | Dropped by the matching; kept in `live.description`. |
| Live times are actual for passed stops and estimates for the rest; stop dates are `DD-Mon` without a year. | Read as expected times; the year comes from the run's start date. |
| Without `date`, live status answers for today's run even while yesterday's is still on the way. | Without a date the adapter asks for today and, when today's run has not started and yesterday's could still be running, for yesterday too (two requests). |
| No position, speed or platforms in the live status; no platforms or coach order in the schedule. | `null`/`[]`; the router fills platforms and coach order from RailRadar when it has budget. |
| Station board times are bare `HH:MM` (`*` = estimate), anchored only by `queryTime`. | Each time is placed on the date closest to `queryTime`. |
| Name search ignores train numbers (`12951` finds nothing). | A full number is looked up through the schedule; partial numbers go to the next provider. |
| `RateLimit-Policy` per endpoint group on the free plan: live train + station board 10 per 60 s, schedule 60 per 600 s, search/stations/between 600 per 600 s. No header reports the remaining credits. | Per-group back-off in the client; `IRCTCDEV_PER_MINUTE` defaults to 10. |
| Errors look like `{ "success": false, "error": "...", "code": "MISSING_API_KEY" }`. Status codes for running out of credits are not documented. | 401/402/403 (and a 429 that mentions credits or quota) are treated as "blocked": circuit open, next provider. |

Terms worth knowing (<https://irctc.dev/terms>, December 2026): the service is an independent, best-effort project with no SLA and is not affiliated with IRCTC or Indian Railways; commercial use needs a paid plan; data may be used only inside the subscriber's own applications; caching is allowed only temporarily, "to improve application performance", not "to avoid API usage", and long-term retention is prohibited. The 7-day stale-on-failure store and the 24 h timetable cache should be read against that.

## RailRadar mapping: what is verified

The adapter was written from the public documentation at <https://railradar.in/docs>, read in December 2026, including the OpenAPI description embedded in each endpoint page. The example response of every endpoint used is saved unchanged under `test/fixtures/railradar/` and each mapper is tested against it.

**No mapping has been run against the live API.** No key was available and the quota was not to be spent. Paths, parameters, the auth header and field names follow the documentation. The points below are where the documentation leaves the meaning open; each is marked `UNVERIFIED against live API` in `src/providers/railradar/mappers.ts` with the assumption made.

| Endpoint | Open point | Assumption |
|---|---|---|
| `GET /trains/{n}/live` | The example has no `currentLocation.coordinates` (optional in the schema). | Use them when present, else the coordinates of the reported station, else the last station behind the train. |
| `GET /trains/{n}/live` | Exact meaning of `previousHalt` and `nextHalt` while the train stands at a station. | Used only as a hint. Stop statuses come from the per-stop `status` values first. |
| `GET /pnr/{pnr}` | Whether `train.source` and `train.destination` are the ticket's endpoints or the train's. | `from` is `source`, `to` is `reservationUpto` (else `destination`), `boarding` is `boardingPoint` (else `source`). |
| `GET /pnr/{pnr}` | Only `WL/14/GN` and `CNF` are documented as status formats. | `X/n/...` becomes `X n`, anything starting with `CNF` becomes `CNF`. |
| `GET /stations/{code}/live` | `stop.day` is one number for both arrival and departure. | It is the day of the arrival. A departure with an earlier clock time than the arrival is on the next day. |
| `GET /trains/between/{from}/{to}` | `to.day` is in the example but not in the schema. | Arrival is departure plus `duration`. Without a duration, the day numbers, else "earlier clock time means next day". |
| `GET /trains/{n}/delay` | Which figure is "the" average delay. | `summary.averageArrivalDelayMinutes`, and `arrivalDelayMinutes` per station. |
| `GET /trains/exceptions` | Shape of a train with several exceptions. | One `MULTIPLE` entry whose parts are in `multipleExceptions`, unpacked one level. |

Differences between RailRadar and the contract that the mappers cannot close:

- The station board has no departures or arrivals switch and returns bare codes for origin and destination. The backend filters by type itself, and names come from the built-in directory, falling back to the code.
- The between list has no availability, fares or average delay.
- There is no per-run delay history.
- `GET /trains/{n}/coaches/{station}` (platform and coach order at one station) is mapped and tested but not called by any route: the schedule already carries both for every stop.

Before going live with a key, make one request per endpoint, compare it with the fixture, and remove the markers that hold.
