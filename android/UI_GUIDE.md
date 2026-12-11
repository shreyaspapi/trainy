# Trainy Android — UI guide

The Android app is a port of the iOS SwiftUI app in `Sources/Trainy/` to Jetpack
Compose + Material 3, drawn after the Figma file "Trainy-Android"
(screens exported to `android/design/screens/NN-name.png`, git-ignored; the
number matches the Figma frame "Trainy Android / NN ...").

**Behaviour comes from the Swift code, looks come from the Figma PNG.** When a
Figma screen and the Swift code disagree on *what* is shown, follow Swift; on
*how* it looks, follow Figma (Material 3, Roboto, Material Symbols Rounded).

## Modules and packages

| Where | What |
|---|---|
| `:core` `app.trainy.core` | Port of `Sources/TrainyCore` (no Android). Same names as Swift. See `core/PORTING.md`. |
| `:app` `app.trainy` | `MainActivity`, `TrainyApplication` |
| `app.trainy.store` | `AppStore` (port of `AppStore.swift`) and persistence |
| `app.trainy.services` | Push (FCM), live updates, location, wake alarm, calendar, purchases (Play Billing), weather, sign in with Apple |
| `app.trainy.ui.theme` | `TrainyTheme`, `TrainyColors`, `TrainyType` |
| `app.trainy.ui.map` | `TrainMap`, `MapScene`, `MapScenes`, `RouteLine`, `MapPin`, `MapRegions` |
| `app.trainy.ui.panel` | `PanelScaffold` (the Flighty sheet / side column), `LocalPanelLayout`, `LocalPanelController` |
| `app.trainy.ui.components` | Shared pieces: cards, avatar, platform badge, status text, train row, wavy progress, sheets |
| `app.trainy.ui.<feature>` | `home`, `train`, `journey`, `search`, `stations`, `friends`, `passport`, `reports`, `pro`, `settings`, `account`, `alerts`, `weather`, `welcome` |

## Interaction rules (from the user; do not break)

- One map stays on screen for the whole app. Changing tabs never swaps the page:
  the map glides to the new tab's scene and only the sheet changes.
- The tab sheet is `PanelScaffold`: at half height the content does not scroll,
  dragging up raises the sheet first, only the fully raised sheet scrolls,
  pulling down at the top lowers it.
- Tapping a train never pushes a screen. The map zooms to the route, the list
  sheet hides (`panelHidden = true`) and the train's own `PanelScaffold` slides up.
  While a train is open the nav bar is replaced by a floating toolbar (Pro,
  alerts, more menu) with a Share FAB (Figma 02).
- No navigation stack. Secondary pages are sheets over the map:
  - iOS `.sheet` → `TrainySheet` (M3 `ModalBottomSheet`, `skipPartiallyExpanded = true`) from `ui.components`.
  - iOS `.fullScreenCover` → `FullScreenPage` (full-screen dialog) from `ui.components`.
  - A page pushed inside a sheet (iOS `NavigationLink` in Settings) → swap the
    sheet's content with an animated in-sheet back stack (`SheetStack` in `ui.components`).
- Things drawn in Figma must exist in the app (floating map controls etc.).
- Trainy Pro is a paywall "redesigned on our own", rail-pass look in yellow on a
  night sky; opened only from the train toolbar's Pro button or from Profile, never on launch.

## Look

- Dark only. Colours: `MaterialTheme.colorScheme.*` (set from the Figma "Trainy M3"
  variables) plus `TrainyColors.Yellow / OnYellow / OnTime / Late / Cancelled / Route`.
- Cards: `surfaceContainer` (#1D2025) on the `surfaceContainerLow` sheet, radius 16–20dp.
  The Figma "Where's my train?" card uses a deep blue gradient; Passport cards are blue/red gradients.
- Status colours: `StatusKind.good` → OnTime, `warn` → Late, `bad` → Cancelled,
  `hot` → Yellow, `neutral` → onSurfaceVariant. Use `statusColor(kind)` from `ui.components`.
- Icons: `androidx.compose.material.icons.Icons.Rounded.*` (Material Symbols Rounded look).
  Map SF Symbols to the closest Material icon.
- Type: M3 type scale (Roboto). Big clock = `TrainyType.time`.
- Platform badge: yellow rounded square, "PF" small + number large (Figma 02).
- Touch targets ≥ 48dp, content descriptions on icon buttons.

## State

- `val store = LocalAppStore.current` gives the `AppStore` (Compose state inside, like
  `@Observable`). Read properties directly; call its suspend functions from
  `rememberCoroutineScope().launch {}` or `LaunchedEffect`.
- `@AppStorage` → `rememberPref(key, default)` from `app.trainy.store.Prefs`.
- Times: `java.time` (IST helpers live in core `IST`/`Format`).

## Build and check

```
cd android
./gradlew :core:test :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
The emulator is the AVD `Pixel_9_API_36` (Play Store image). Screenshots:
`adb exec-out screencap -p > shot.png`.

## Sharing files

A `FileProvider` is registered with authority `"${context.packageName}.fileprovider"`
for `cacheDir` (any path) and `filesDir/shared/`. Write the file there and share
`FileProvider.getUriForFile(...)` with `Intent.FLAG_GRANT_READ_URI_PERMISSION`.
