# Porting TrainyCore (Swift) to :core (Kotlin)

`Sources/TrainyCore/X.swift` becomes `android/core/src/main/kotlin/app/trainy/core/X.kt`,
package `app.trainy.core`. `Tests/TrainyCoreTests/X.swift` becomes
`android/core/src/test/kotlin/app/trainy/core/X.kt`. No Android imports anywhere in :core.

Run: `cd android && ./gradlew :core:test --console=plain`

## Conventions

### Names and shapes
- Same type, property, function and enum-case names as the Swift (camelCase, `StatusKind.good`).
- Parameter names = the Swift argument label (`span(minutes:)` → `span(minutes = …)`).
  Unlabelled (`_ x`) → the Swift internal name. A label that is a Kotlin keyword → the internal
  name (`TicketText.pnrs(in text:)` → `pnrs(text)`).
- `struct` → `data class`; `let` → `val`, `var` → `var`; keep defaults. Optional `var`s with no
  default get `= null` (Swift's memberwise init gives them one). Callers use named arguments.
- Value semantics: Swift `var copy = x; copy.a = 1` → `x.copy(a = 1)`. Never mutate a `var`
  property of a value someone else holds. Arrays/sets/dicts → read-only `List`/`Set`/`Map`,
  "mutated" by reassigning (`journeyTokens = journeyTokens + t`).
- Swift `init` that normalises its arguments (trims, cuts) → `data class X private constructor(...)`
  annotated `@ExposedCopyVisibility`, plus `companion object { operator fun invoke(...) }`
  with the Swift init's signature. See `DeviceRegistration`, `DeviceFriendTrip`.
- Extra `init`s → secondary constructors (`ProAccess(records)`) or, for failable `init?`,
  companion factories returning null: `PushTripRef.fromUserInfo(map)`, `PushTripRef.fromUrl(uri)`,
  `ClockStyle.fromRawValue("24h")`.
- `enum` → `enum class` with identical case names; `sealed class` when cases carry values.
  `String` raw values → a `rawValue` property + `companion fun fromRawValue(String): X?`.
  `CaseIterable.allCases` → `entries`.
- Caseless `enum` namespaces (`IST`, `Format`, `CalendarPlan`…) → `object`. `static let` on a
  type → `companion object` (`const val` where possible).
- Computed properties → `val x get() = …`. Extensions → top-level extension functions; Swift
  extensions of `TrainyAPI` in other files → `suspend fun TrainyAPI.foo()` in that file's .kt.
- Named tuples → small `data class`es with the same labels, nested in the owner:
  `Format.countdown` → `Format.Countdown(big, small)`, `Punctuality.stations` →
  `List<Punctuality.Station(name, minutes)>`.
- `Identifiable` with `let id = UUID()` → last constructor param `val id: UUID = UUID.randomUUID()`
  (so `copy()` keeps it, as a Swift copy does). Computed `id` → `val id get() = …` in the body.
- Doc comments: `///` → KDoc `/** */`; `// MARK:` kept as plain comments.

### Foundation → Kotlin (helpers in `Foundation.kt`)
- `Date` → `java.time.Instant`.
- **`TimeInterval` → `Double` seconds** (`typealias TimeInterval = Double`). Not `Duration`: the
  Swift arithmetic ports line for line. Helpers: `Instant.addingTimeInterval(s)`,
  `Instant.timeIntervalSince(other)`, `Instant.timeIntervalSince1970`, `instantSince1970(s)`,
  `distantPast`, `distantFuture`.
- Calendar work in Indian time: `IST.zone` (`Asia/Kolkata`). There is no `IST.calendar`; use
  `date.atZone(IST.zone)` (`.hour`, `.toLocalDate()`, `.truncatedTo(DAYS)`, `plusDays`…).
- Date formatting: `IST.time/weekday/longDate/shortDate/monthDayYear/isoDay` and
  `IST.date(isoDay)` produce the same strings as the Swift (`Locale.US`, IST, `am`/`pm` lower
  case). Use them; don't build new `DateTimeFormatter`s for display.
- `Double.rounded()` (Swift: halves away from zero) is defined in Foundation.kt. Do NOT use
  `kotlin.math.round` (halves to even) or `Math.round`. `Int(x)` → `x.toInt()`.
- `Character.isNumber` → `Char.isNumber` (any Unicode number); `isASCII` → `Char.isASCII`.
- `trimmingCharacters(in: .whitespaces)` → `trimmingWhitespaces()`;
  `.whitespacesAndNewlines` → Kotlin `trim()`.
- `String.prefix(utf16:)` → `prefix(utf16 = n)`; grapheme clusters → `String.characters()`.
- `uppercased()`/`lowercased()` → `uppercase()`/`lowercase()` (locale-independent, like Swift).
- `UUID` → `java.util.UUID`; Swift `uuidString` (upper case) → `UUID.uuidString`.
- `URL` → `java.net.URI` (e.g. `trainy://` links). `Data` → `ByteArray`.
- `UserDefaults` → the `KeyValueStore` interface (`string(forKey)`, `set(value, forKey)`);
  `InMemoryKeyValueStore` for tests. The app backs it with SharedPreferences/DataStore.
- `@TaskLocal` `DisplayUnits.$scoped.withValue(u) { … }` → `DisplayUnits.withScoped(u) { … }`
  (a ThreadLocal; the block is not `suspend`). `DisplayUnits.current` is the global choice.
- SHA-256 → `MessageDigest` (`SHA256Digest.hash(ByteArray)`).

### JSON
- One shared config, `TrainyJson` (Json.kt), also reachable as `TrainyAPI.decoder`:
  `ignoreUnknownKeys = true, explicitNulls = false, coerceInputValues = true, encodeDefaults = true`.
  - `explicitNulls = false`: missing keys decode to `null` for optional properties, and `null`s
    are left out when encoding, exactly like Swift's synthesized `Codable`.
  - `encodeDefaults = true`: Swift encodes every stored property, even if equal to its default.
- `Codable` → `@Serializable`, property names = JSON keys (`@SerialName` only when they differ).
- Dates: files with `Instant` properties start with
  `@file:UseSerializers(InstantSerializer::class)`. It decodes with `TrainyAPI.parseDate`:
  ISO 8601 with an offset (`Z` or `+05:30`), seconds required, fractional seconds optional —
  the same as Swift's `.withInternetDateTime` (+ `.withFractionalSeconds`). Encodes ISO in UTC
  (Swift never encodes a `Date` to the server).
- Where a Swift `encode(to:)` writes `"key": null` on purpose (`encode` not `encodeIfPresent`),
  use `@Serializable(with = X.Serializer::class) @KeepGeneratedSerializer` and
  `internal object Serializer : NullsKeptSerializer<X>(generatedSerializer(), setOf("key"))`
  (needs `@file:OptIn(ExperimentalSerializationApi::class)`). See `SyncTripDTO`, `DeviceTrip`.
  For anything stranger, write a `KSerializer` on `JsonEncoder`/`JsonDecoder` (`ShareRequest`).
- A Swift `init(from:)` that tolerates unknown enum values → a custom `KSerializer` that falls
  back the same way.

### Networking (TrainyAPI.kt)
- `TrainyAPI(baseURL: URI, transport: HTTPTransport = OkHttpTransport(), timeout: Double = 12.0)`.
  Endpoints are `suspend fun`s. `throws` → exceptions: `APIError(kind, message)` with
  `APIError.Kind` cases identical to Swift. Coroutine cancellation is rethrown as
  `CancellationException`, never turned into `offline`.
- `HTTPTransport.send(request: okhttp3.Request, timeout): TransportResponse(data, status)`.
  Tests use `StubTransport` (test Fixtures.kt), which records the requests; MockWebServer
  also works since the base URL is injectable.
- Helpers for endpoints in other files (internal): `rawRequest(method, path, query, body, headers)`,
  `send(method, path, answer = X.serializer(), token)`, `send(method, path, body, bodySerializer, answer, token)`,
  `sendEmpty(...)`, `get(path, query, answer)` / reified `get<T>(path, query)`, and in the
  companion `TrainyAPI.unwrap(serializer, data)`, `decode`, `error(from = data, status)`,
  `shareKeyHeader`. Status check: `if (status !in 200 until 300) throw TrainyAPI.error(data, status)`.

### Tests
- JUnit4 + kotlin.test (`assertEquals(expected, actual)`), one Kotlin class per Swift `@Suite`,
  same class and method names. `async` tests → `= runTest { }`.
- `Fixtures` (test Fixtures.kt): the JSON strings, `Fixtures.decode(X.serializer(), json)`,
  `Fixtures.date(iso)`, `Fixtures.envelope(payload)`, and `StubTransport`.
- `LiveBackendTests` run only with `-Ptrainy.live` and `TRAINY_BACKEND_URL` set.

## Where things are (foundation port)

Ported: Models, DTO, TrainyAPI, Formatting, DisplayUnits, Layout, Accounts, Push, ProAccess,
WakeAlarm, CalendarEvents, TicketText, plus Foundation.kt and Json.kt.

Already ported ahead of their files, because DTO.swift and Push.swift use them —
**don't define them again**:
- **FriendPassportDTO.kt** holds the wire types of FriendPassport.swift: `PassportPeriodDTO`,
  `PassportRecentDTO`, `SharePassportDTO`, `ShareHiddenDTO`, `FriendAlertLevel`,
  `DeviceFriendTrip`. The rest of FriendPassport.swift (`Passport.summary`, the share-with-viewer,
  hide/unhide/hidden calls, `viewerCodeHeader`/`viewerKeyHeader`) goes in FriendPassport.kt.
- `String.prefix(utf16:)` (FriendPassport.swift) is in Foundation.kt.
- `PastTrip.syncRoutePoints` (Accounts.swift) is in `PastTrip`'s companion in Models.kt.

Left for other files:
- `TrainyAPI.stationStats(window, region)` → StationStats.kt, as
  `suspend fun TrainyAPI.stationStats(window: StatsWindow, region: StatsRegion): StationStatsDTO =
  get("v1/stations/stats", mapOf("window" to window.rawValue, "region" to region.rawValue))`.
