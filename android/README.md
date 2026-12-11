# Trainy for Android

Native Kotlin + Jetpack Compose + Material 3 app, built after the
"Trainy-Android" Figma file. Application ID `in.co.trainy.app` (the same as iOS).

| Module | What |
|---|---|
| `core/` | Kotlin port of `Sources/TrainyCore` (models, backend client, trip building, passport, reports, live-update logic). Plain JVM; its tests are ported from `Tests/TrainyCoreTests`. |
| `app/` | The Android app. See `UI_GUIDE.md` for how it is put together and `SCREENS.md` for where each screen lives. |

## Build and run

Needs JDK 17 and the Android SDK (platform 36).

```sh
cd android
./gradlew :core:test                 # logic tests, any JVM
./gradlew :app:assembleDebug         # debug APK
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Keys live in `android/secrets.properties` (git-ignored) or environment
variables. Every one is optional for a debug build:

```properties
MAPS_API_KEY=...                 # Google Maps SDK for Android (blank map without it)
FCM_PROJECT_ID=...               # Firebase Cloud Messaging (no push without them)
FCM_APP_ID=...
FCM_API_KEY=...
FCM_SENDER_ID=...
TRAINY_KEYSTORE_PATH=...         # release signing (upload key)
TRAINY_KEYSTORE_PASSWORD=...
TRAINY_KEY_ALIAS=trainy-upload
TRAINY_KEY_PASSWORD=...
```

The upload keystore was generated on the developer machine at
`%USERPROFILE%\.trainy\android-upload.jks` (password in
`android-upload.properties` next to it). **Back both up somewhere safe**: with
Play App Signing a lost upload key can be reset through Play support, but it
takes days.

## Google Maps (free)

The Maps SDK for Android has no usage charge (Google lists the mobile "Maps
SDK" SKU as unlimited at no cost). Google still requires a billing account on
the Cloud project.

1. Google Cloud console → new project "Trainy" → link the billing account.
2. APIs & Services → enable **Maps SDK for Android** only (never Places,
   Directions or Geocoding from the app: those are paid).
3. Credentials → Create API key → restrict it:
   - Application restriction: Android apps → package `in.co.trainy.app` with
     the SHA-1 of the **Play app signing key** (Play Console → Test and release →
     App integrity) and of the upload key / debug key for local builds.
   - API restriction: Maps SDK for Android.
4. Billing → Budgets & alerts → a budget of ₹100 with alerts, so anything
   unexpected shows up at once.
5. Put the key in `MAPS_API_KEY` (locally) and the `MAPS_API_KEY` repository secret.

## Firebase Cloud Messaging (free)

1. Firebase console → add project (can reuse the Google Cloud project above) →
   add an Android app `in.co.trainy.app`.
2. From its `google-services.json` copy `project_id` → `FCM_PROJECT_ID`,
   `mobilesdk_app_id` → `FCM_APP_ID`, `api_key[0].current_key` → `FCM_API_KEY`,
   `project_number` → `FCM_SENDER_ID`. (The app sets Firebase up from these at
   runtime; the JSON file itself is not committed.)
3. Project settings → Service accounts → generate a private key; give the JSON
   to the backend as `FCM_SERVICE_ACCOUNT` (see `backend/README.md`).

## Sign in with Apple on Android

Android uses Apple's web flow, which needs a **Services ID**:

1. developer.apple.com → Identifiers → + → Services IDs → identifier
   `in.co.trainy.web`, description "Trainy (Android and web)".
2. Enable Sign in with Apple → Configure → primary App ID `in.co.trainy.app`,
   domain `api.trainy.co.in`, return URL `https://api.trainy.co.in/v1/auth/apple/android`.
3. The backend accepts the Services ID as an audience (`APPLE_SERVICES_ID`).

## Trainy Pro on Google Play

Play Console → Monetize → Products, with exactly these IDs (the same as iOS):

| ID | Type | Notes |
|---|---|---|
| `in.co.trainy.app.pro.journey` | One-time product, consumable | Journey Pass: Pro for one trip |
| `in.co.trainy.app.pro.lifetime` | One-time product | Lifetime |
| `in.co.trainy.app.pro.season` | Subscription, one yearly auto-renewing base plan | Season Ticket |

Products can only be created once the app has a bundle uploaded to any track.
A merchant account (Play Console → Settings → Payments profile) is required to
sell. For testing, add license testers (Settings → License testing) and use a
Play Store emulator image signed in with a tester account, installing the app
from the internal testing track.

Before the products exist, a **debug** build can unlock Pro on the emulator
(release builds ignore this):

```sh
adb shell am start -n in.co.trainy.app/app.trainy.MainActivity --ez debugPro true   # false to lock again
```

`tools/run.sh [name]` builds, installs and starts the debug app on the running
emulator and saves a screenshot to `design/runs/<name>.png`.

## Releasing on Google Play

`.github/workflows/android.yml` builds a signed bundle and uploads it:
Actions → Android → Run workflow (choose a track), or push a tag `android-v1.1.1`.

One-time setup:

1. Play Console → create the app "Trainy" (default language English (India),
   app, free with in-app purchases). Turn on Play App Signing (default).
2. **The first bundle must be uploaded by hand**: run the workflow with
   "Upload" unticked, download the `app-release.aab` artifact and upload it to
   Internal testing in Play Console. After that the workflow can upload.
3. Google Cloud → IAM → service account "play-publisher" → JSON key. In Play
   Console → Users and permissions → invite its email with "Release apps to
   testing tracks" (and production if wanted), for this app.
4. Repository secrets (Settings → Secrets and variables → Actions, environment
   `production`): `ANDROID_KEYSTORE_B64` (base64 of the .jks),
   `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`,
   `PLAY_SERVICE_ACCOUNT_JSON`, `MAPS_API_KEY`, and the four `FCM_*` values.
5. New personal developer accounts must run a closed test with at least 12
   testers for 14 days before production access is granted.
