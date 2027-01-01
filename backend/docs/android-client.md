# Android client contract

What the Android app needs from the backend beyond what the iOS app already uses: Sign in with Apple through Apple's web flow, push through Firebase Cloud Messaging (alerts and Live Updates), and weather from WeatherKit REST. Everything else (trains, PNRs, shares, `/v1/me`, …) is the same contract as for iOS, described in [../README.md](../README.md).

Base URL: `https://api.trainy.co.in`. Errors always look like this (also for the routes below):

```json
{ "error": { "code": "bad_request", "message": "A sentence that can be shown to the user." } }
```

`code` is one of `bad_request` (400), `unauthorized` (401), `not_found` (404), `not_running` (404), `rate_limited` (429, with `Retry-After`), `upstream_unavailable` (503), `internal` (500). Every route except `/health` is limited per client IP (`RATE_LIMIT_PER_MINUTE`, default 300 per minute); push `PUT`s have a stricter one (`PUSH_REGISTRATIONS_PER_MINUTE`, default 30 per minute).

## 1. Sign in with Apple

### Flow

1. The app makes a random `state` (keep it to check step 4) and opens a Custom Tab on:

   ```
   https://appleid.apple.com/auth/authorize?client_id=<APPLE_SERVICES_ID>&redirect_uri=https%3A%2F%2Fapi.trainy.co.in%2Fv1%2Fauth%2Fapple%2Fandroid&response_type=code%20id_token&response_mode=form_post&state=<state>
   ```

   No `scope` (the server keeps no name or email).

2. After the user signs in, Apple POSTs `application/x-www-form-urlencoded` to `POST /v1/auth/apple/android` with `id_token`, `code`, `state` (and on the very first sign-in `user`).

3. The server does **not** sign in. It answers `303 See Other` with `Cache-Control: no-store` and one of these `Location`s (values percent-encoded with `encodeURIComponent` rules, parameters in this order):

   | Case | `Location` |
   |---|---|
   | Apple sent an `id_token` | `trainy://auth/apple?id_token=<id_token>&code=<code>&state=<state>` (`code` and `state` left out when Apple sent none) |
   | Apple sent `error` (e.g. `user_cancelled_authorize`) | `trainy://auth/apple?error=<error>&state=<state>` |
   | No `id_token` and no `error`, or a field too long (`id_token` > 8192, `code` > 1024, `state` > 512, `error` > 200 characters) | `trainy://auth/apple?error=invalid_response&state=<state>` |
   | Not a readable form at all, or a body over 32 KB | `trainy://auth/apple?error=invalid_request` |

   Apple's `user` field is never passed on. The app must handle the `trainy://auth/apple` deep link (intent filter, scheme `trainy`, host `auth`, path `/apple`) and compare `state` with the one it made.

4. The app calls the existing sign-in endpoint with the identity token and code from the deep link:

   `POST /v1/auth/apple`, `Content-Type: application/json`

   ```json
   { "identityToken": "<id_token>", "authorizationCode": "<code>" }
   ```

   `200`:

   ```json
   {
     "data": { "token": "<43-character session token>", "account": { "id": "<uuid>", "createdAt": "2026-12-10T12:00:00+05:30" }, "isNew": true },
     "meta": { "source": "irctcdev", "fetchedAt": "…", "readingAt": "…", "cached": false, "stale": false }
   }
   ```

   `401 unauthorized` ("Sign in with Apple could not be checked. Please try again.") when the token is not Apple's, has expired, or is not for an accepted audience. From then on send `Authorization: Bearer <token>` to `/v1/me`, `/v1/me/data` and `/v1/auth/signout`, exactly as on iOS. The code is single-use and expires after 5 minutes, so call this right away.

The web flow's token has the Services ID as audience. The server accepts it (the Services ID is added to `APPLE_AUDIENCES`), and swaps the code for a refresh token with `client_id` = Services ID and `redirect_uri` = the return URL above; deleting the account (`DELETE /v1/me`) revokes it with the same Services ID. The same Apple user signing in on iOS and Android gets the same account (Apple's `sub` is per team).

## 2. Push (FCM)

All push routes answer `204` with no body on success. Tokens are the FCM registration token, exactly as Firebase gave it (letters, digits, `_`, `-`, `:`; 32 to 512 characters; case is kept). URL-encode it in the path (it normally needs no encoding).

### Register the device: `PUT /v1/devices/:fcmToken`

```json
{
  "platform": "android",
  "prefs": { "platform": true, "delays": true, "chart": true, "arrival": true, "journey": true },
  "trips": [ { "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS", "pnr": "8524631907", "platform": true } ],
  "friendTrips": [ { "trainNumber": "12952", "date": "2026-12-09", "fromCode": "NDLS", "toCode": "MMCT",
                     "name": "Aarav", "friendID": "K7Q2MX", "level": "basics" } ]
}
```

- `platform` must be `"android"` (left out it means `ios`, which needs a hex APNs token and an `environment`). `environment` is not needed and is ignored.
- Everything else is exactly the iOS device body (README §11): at most 20 `trips` (`trainNumber` 5 digits, `date` the run's start date `YYYY-MM-DD`, station codes, `pnr` 10 digits or `null`, optional per-trip `platform`), `prefs.journey` optional (`false`), `friendTrips` optional (`[]`, at most 20; `level` `arrived` | `basics` | `everything`). Send the whole list whenever trips, friends' trips or preferences change, and at least once every 30 days (a registration not updated for 30 days is removed). Re-registering never repeats an alert already sent.
- A new token is checked with FCM (`validate_only`, nothing is shown on the phone). If FCM says it is unregistered, invalid or from another Firebase project: `400 bad_request` "This push token is not valid for Trainy.". If FCM could not be reached (or FCM is not configured on the server), the registration is stored and checked again later; it is only watched once FCM accepted it.
- Register again whenever Firebase gives a new token (`onNewToken`), and `DELETE` the old one.

`DELETE /v1/devices/:fcmToken` removes the registration and its Live Updates (`204`, also when unknown).

Errors: `400` for a bad token ("The push token must be an FCM registration token."), a bad platform ("The platform must be ios or android.") or body; `429` past the push registration limit.

### Alerts: FCM data messages

Every alert is a **data message** (no `notification` block), `android.priority = "high"`. The app builds and posts the notification itself. All values are strings.

| Field | Value |
|---|---|
| `kind` | What the alert is about (table below). Never `live` or `check`. |
| `title` | Notification title, e.g. `12951 Mumbai Rajdhani`, or `Aarav's train has arrived` for a friend's train. |
| `body` | Notification text in English, e.g. `Platform 5 at Mumbai Central`. Times in it are IST. |
| `bodyKey`, `bodyArgs` | The same text as a translation key and its values: `Platform %@ at %@` and `["5","Mumbai Central"]` (a JSON array of strings). Show `tr(bodyKey, *bodyArgs)` (the app's language); fall back to `body` when they are missing. The keys are in `localization/sources/core-push.json`. |
| `titleKey`, `titleArgs` | Only for a friend's train, the title likewise: `%@'s train has arrived` and `["Aarav"]`. |
| `threadId` | Group key, as iOS's `thread-id`: `12951-2026-12-09` for own trips, `friend-<friendID>-12951-2026-12-09` for a friend's. |
| `trainNumber`, `date` | The run (as in the registration). Same as iOS's `trip`. |
| `fromCode`, `toCode` | The journey's stations (as in the registration). |
| `friendID`, `friendName` | Only for a friend's train: the `friendID` and `name` from `friendTrips`. Same as iOS's `friend`. |

Example (own trip):

```json
{ "kind": "platform", "title": "12951 Mumbai Rajdhani", "body": "Platform 5 at Mumbai Central",
  "bodyKey": "Platform %@ at %@", "bodyArgs": "[\"5\",\"Mumbai Central\"]", "threadId": "12951-2026-12-09",
  "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" }
```

Example (friend's train):

```json
{ "kind": "friendArrived", "title": "Aarav's train has arrived", "body": "12951 Mumbai Rajdhani reached New Delhi at 08:41, 9 min late.",
  "bodyKey": "%@ reached %@ at %@, %@ min late.", "bodyArgs": "[\"12951 Mumbai Rajdhani\",\"New Delhi\",\"08:41\",\"9\"]",
  "titleKey": "%@'s train has arrived", "titleArgs": "[\"Aarav\"]",
  "threadId": "friend-K7Q2MX-12951-2026-12-09", "trainNumber": "12951", "date": "2026-12-09", "fromCode": "NDLS", "toCode": "MMCT",
  "friendID": "K7Q2MX", "friendName": "Aarav" }
```

| `kind` | Preference / level | When |
|---|---|---|
| `platform` | `prefs.platform` and the trip's `platform` | Platform at `fromCode` first known or changed before departure; after departure, at `toCode`. |
| `delay` | `prefs.delays` | Delay reaches 15 min or moves by 15 min or more. |
| `cancelled` | `prefs.delays` | The train is cancelled. |
| `chart` | `prefs.chart`, trip with `pnr` | Chart prepared. |
| `approaching` | `prefs.arrival` | About 30 min before arrival at `toCode`. |
| `arrival` | `prefs.arrival` | About 15 min before arrival at `toCode`. |
| `departed` | `prefs.journey` | The train left `fromCode`. |
| `nextStop` | `prefs.journey` | `toCode` is the next stop. |
| `friendArrived` | every level | A friend's train reached their `toCode`. |
| `friendCancelled` | `basics`, `everything` | A friend's train is cancelled. |
| `friendDeparted` | `basics`, `everything` | It left their `fromCode`. |
| `friendDelay` | `basics` (from 30 min, steps of 30), `everything` (15 min either way) | Its delay changed. |
| `friendApproaching` | `basics`, `everything` | About 60 min before arrival. |
| `friendPlatform` | `everything` | Platform at their `toCode` known or changed. |

Treat an unknown `kind` as a plain alert (show `title` and `body`). Open the trip (or the friend's trip) from `trainNumber`, `date`, `fromCode`, `toCode` (and `friendID`).

### Live Updates (Android's Live Activities)

The app shows its own ongoing notification for a journey followed live; the server feeds it.

`PUT /v1/live-updates/:fcmToken` replaces the journeys this device follows live:

```json
{ "trips": [ { "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS" } ] }
```

- `:fcmToken` must already be registered with `PUT /v1/devices/:fcmToken` and `"platform": "android"`, else `404 not_found` ("This device is not registered for Trainy alerts yet. Register it first."). It is watched only once that registration is validated.
- At most 20 trips ("At most 20 trips can be followed live."); repeats are dropped. A trip that stays keeps what was last sent, so it is not sent again. `{ "trips": [] }` stops them all.
- Send it whenever the list changes, and again at least once every 2 days while following (the record is removed 2 days after its last `PUT`). A trip is dropped by the server after its `end` message, or once its journey is long over.

`DELETE /v1/live-updates/:fcmToken` stops them all (`204`, also when unknown).

Each update is a data message, `android.priority = "high"`, `android.collapse_key = "live-<trainNumber>-<date>-<fromCode>-<toCode>"` (an undelivered update is replaced by the newer one), `android.ttl = "1800s"`:

| Field | Value |
|---|---|
| `kind` | `live` |
| `event` | `update`, or `end` once the journey reached `toCode` or the train was cancelled (the last message for that trip) |
| `state` | The content state as a JSON string (below). |
| `trainNumber`, `date`, `fromCode`, `toCode` | Which followed journey it is. |
| `timestamp` | Unix seconds when the server sent it (ignore one older than what is shown). |
| `staleDate` | Unix seconds after which the content should be shown as out of date: 30 min after `timestamp` (15 min for `end`). |
| `dismissalDate` | `end` only: unix seconds when to remove the notification (15 min after `timestamp`). |

```json
{ "kind": "live", "event": "update",
  "state": "{\"status\":\"running\",\"delayMinutes\":20,\"nextStopName\":\"Kota Jn\",\"nextStopArrival\":1796853900,\"destinationArrival\":1796872920,\"platform\":\"3\",\"progress\":0.324,\"updatedAt\":1796834400}",
  "trainNumber": "12951", "date": "2026-12-09", "fromCode": "MMCT", "toCode": "NDLS",
  "timestamp": "1796834400", "staleDate": "1796836200" }
```

`state` (exactly the iOS Live Activity `content-state`; times are unix seconds):

| Key | Type | Meaning |
|---|---|---|
| `status` | `"upcoming"` \| `"running"` \| `"arrived"` \| `"cancelled"` | Not yet left `fromCode`, on the way, reached `toCode`, cancelled. |
| `delayMinutes` | integer | Delay at the next relevant stop. |
| `nextStopName` | string or `null` | `fromCode`'s name while upcoming, then the next stop; `null` once over. |
| `nextStopArrival` | number or `null` | Expected departure from `fromCode` while upcoming, then expected arrival at the next stop. |
| `destinationArrival` | number | Expected arrival at `toCode`. |
| `platform` | string or `null` | At `fromCode` before departure, at `toCode` after. |
| `progress` | number 0…1 | Along the user's own journey. |
| `updatedAt` | number | When the reading behind it was taken. |

An update is sent only when something shown changes (status, platform, next stop, or a new reading that changes anything); never twice for the same reading. Push-to-start does not exist on Android: start the notification in the app when the user follows a journey, then `PUT /v1/live-updates/:fcmToken`.

### Messages the app may receive and should ignore

None in normal use: the server's token check is `validate_only` and never delivered. Ignore any `kind` you do not know.

### Tokens the server drops

When FCM answers `UNREGISTERED` (404) or `INVALID_ARGUMENT` (400) for a token, the device registration and its Live Updates are removed. The app should simply register again with its current token on every start (cheap: re-registering repeats nothing).

## 3. Weather: `GET /v1/weather?lat=&lon=&hours=`

| Parameter | |
|---|---|
| `lat` | Required, decimal degrees, -90 to 90. |
| `lon` | Required, decimal degrees, -180 to 180. |
| `hours` | `true` (default) or `false`. |

`200` (not wrapped in `{ data, meta }`):

```json
{
  "current": { "celsius": 27.1, "conditionCode": "PartlyCloudy", "condition": "Partly Cloudy", "precipitationIntensity": 0 },
  "hours": [
    { "date": "2026-12-10T12:30:00+05:30", "celsius": 27.5, "conditionCode": "MostlyClear", "condition": "Mostly Clear", "precipitationChance": 0.12 }
  ],
  "attribution": { "serviceName": "Apple Weather", "legalPageURL": "https://developer.apple.com/weatherkit/data-source-attribution/" }
}
```

- `celsius`: degrees Celsius, 1 decimal. `precipitationIntensity`: mm/h, 2 decimals. `precipitationChance`: 0 to 1, 2 decimals.
- `conditionCode`: WeatherKit's code (`Clear`, `MostlyClear`, `PartlyCloudy`, `Cloudy`, `Rain`, `Drizzle`, `Thunderstorms`, `Haze`, …), for picking an icon. `condition`: a label for it ("Partly Cloudy"; a few are reworded, e.g. `MixedRainAndSnow` → "Rain and Snow", `Smoky` → "Smoke").
- `hours`: hourly, from the current hour up to 10 days ahead; `date` is the start of the hour, ISO 8601 in IST (`+05:30`). `[]` with `hours=false`.
- Show the attribution (Apple requires it): "Apple Weather" linking to `legalPageURL`.
- The position is rounded to 2 decimals (about 1 km) and the answer cached 20 minutes, so polling more often than that gains nothing.

Errors: `400 bad_request` ("The lat is required.", "The lon must be between -180 and 180.", "The hours must be true or false.", …); `503 upstream_unavailable` ("Weather is not set up on this server." when WeatherKit is not configured, "Weather is not available right now." when it fails and nothing is cached).
