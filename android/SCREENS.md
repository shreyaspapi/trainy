# Screen ownership and entry points

Several agents build screens in parallel. These are the composables other code
calls; keep the signatures exactly (add optional parameters at the end only).
Swift → Kotlin: same names where sensible. Packages are under `app.trainy.ui`.

Already written (don't rewrite, small fixes OK): `RootScreen.kt`, `ui/map/*`,
`ui/panel/PanelScaffold.kt`, `ui/components/Components.kt`, `ui/theme/Theme.kt`,
`services/Purchases.kt`, `services/LocationCenter.kt`, `services/WakeAlarmCenter.kt`,
`services/AppleSignIn.kt`, `MainActivity.kt`, `TrainyApplication.kt`.
Shared components you add go in your own file `ui/components/<Feature>Parts.kt`
(not in Components.kt) unless it's a clear bug fix there.

## Home & train (agent "home")
Swift: HomeView.swift, TrainDetailView.swift (all but ShareTripView), ProGate.swift, SwipeToDelete.swift. Figma 01, 02, 02b, 21, 22, 25, 26.
- `ui.home.HomeView(selectedID: String?, onSelect: (String?) -> Unit)` — list panel, the open train's panel, and the floating toolbar + Share FAB that replaces the nav bar while a train is open; presents the detail sheets below, Alerts, Add train and Trainy Pro.
- `ui.home.TripRow(trip: Trip, modifier: Modifier = Modifier)` (reused by widgets/foldable).
- `ui.components.ProTeaser(icon: ImageVector, title: String, detail: String, onClick: () -> Unit)`.
- `ui.components.WavyProgress(progress: Float, modifier: Modifier = Modifier)` — the wavy live progress line (M3 expressive `LinearWavyProgressIndicator` is fine).

## Train detail sheets (agent "journey")
Swift: JourneyTimelineView.swift, BoardingView.swift, TicketView.swift, PunctualityView.swift, StationBoardView.swift, ShareTripView (in TrainDetailView.swift). Figma 03, 04, 05, 15, 17, 18, 19, 20.
- `ui.train.JourneyTimelineSheet(trip: Trip, onDismiss: () -> Unit)`
- `ui.train.BoardingSheet(trip: Trip, onDismiss: () -> Unit)`
- `ui.train.TicketSheet(trip: Trip, onDismiss: () -> Unit)`
- `ui.train.PunctualitySheet(trip: Trip, onDismiss: () -> Unit)`
- `ui.train.ShareTripSheet(trip: Trip, onDismiss: () -> Unit)`
- `ui.train.StationBoardSheet(code: String, name: String, onDismiss: () -> Unit)`

## Search, add, stations, alerts (agent "search")
Swift: SearchViews.swift, StationsView.swift, AlertsView.swift. Figma 06, 14, 16, 27, 30.
- `ui.search.SearchScreen(onClose: () -> Unit, onOpenTrain: (tripID: String) -> Unit)` — full-screen M3 search view (Figma 06) replacing the iOS SearchSheet.
- `ui.search.AddTrainSheet(onDismiss: () -> Unit, startWithPNR: Boolean = false)` — iOS AddTrainView (Figma 14).
- `ui.stations.StationsPanel(onClose: () -> Unit)` and `@Composable ui.stations.rememberStationsScene(open: Boolean): MapScene` (the map scene RootScreen shows while Stations is open; iOS StationsCenter + the `stationsOpen` branch of RootView.scene).
- `ui.alerts.AlertsSheet(onDismiss: () -> Unit)`.

## Friends (agent "friends")
Swift: FriendsView.swift, FriendManageViews.swift. Figma 07, 34–40, 59.
- `ui.friends.FriendsView(focusedID: String?, onFocus: (String?) -> Unit)`.

## Passport & reports (agent "passport")
Swift: PassportView.swift, PassportFriendsViews.swift, PassportMap.swift, ReportViews.swift. Figma 08, 44–49.
- `ui.passport.PassportView(onProfile: () -> Unit)` — Figma 08 is a full page (no grabber) over the map with the nav bar.

## Pro & weather (agent "pro")
Swift: TrainyProView.swift, WeatherLayerSheet.swift, WeatherCenter.swift, WeatherMapCenter.swift. Figma 09, 50, 29, 24 (menu exists in TrainMap).
- `ui.pro.TrainyProScreen(tripID: String?, onDismiss: () -> Unit)` — full-screen paywall, Play Billing via `LocalAppStore.current.purchases` (`services/Purchases.kt`; `buy(activity, productID, tripID)`).
- `ui.weather.WeatherLayerSheet(trip: Trip?, onDismiss: () -> Unit)`.
- `ui.weather.WeatherLayer` enum (`none`, plus the iOS cases) and `object ui.weather.WeatherMapCenter` with Compose state `var layer: WeatherLayer` (persisted), `val spots: List<MapWeatherSpot>`, `suspend fun load(trip: Trip?, layer: WeatherLayer)`.
- `object ui.weather.WeatherCenter` (Good to Know forecast for a trip) — same role as iOS, data from the backend `GET /v1/weather` (see backend/docs/android-client.md when it exists; otherwise: `{current:{celsius,conditionCode,condition,precipitationIntensity}, hours:[{date,celsius,conditionCode,condition,precipitationChance}], attribution:{serviceName,legalPageURL}}`). Map `conditionCode` to Material icons.

## Settings, account, welcome (agent "settings")
Swift: ProfileView.swift, SettingsView.swift, SettingsPages.swift, SettingsHelpPages.swift, SettingsServices.swift (UI parts), AlertSettingsViews.swift, AccountViews.swift (WelcomeView, sign in), WelcomeMap.swift, WelcomeMapData.swift. Figma 10, 13, 28, 31, 54–58, 60.
- `ui.account.ProfileSheet(onDismiss: () -> Unit)`.
- `ui.welcome.WelcomeScreen(onDone: () -> Unit)` — full-screen first-launch page (Figma 13/54): India on the night sky with the Mumbai to Delhi line and a pulsing train pin, a name field, optional Sign in with Apple.
- `ui.account.SignInWithAppleButton(onSignedIn: () -> Unit, modifier: Modifier = Modifier)` — uses `services/AppleSignIn.signIn(context)` then `store.signIn(identityToken, authorizationCode)`.

## Services (agent "services", later)
Push (FCM), live updates (Figma 11, 64), widgets (Figma 12, 65), calendar, wiring in `AppServices.kt`.
