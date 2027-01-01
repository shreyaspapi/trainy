# Trainy

An iPhone app for Indian trains: follow a train by PNR or number, see it move on the map, know the platform and where your coach stops.

| Part | Where | What it is |
|---|---|---|
| App | `Sources/Trainy` | SwiftUI, iOS 26. Built on Windows with [xtool](https://github.com/xtool-org/xtool) inside WSL. |
| Core | `Sources/TrainyCore` | Models, the API client and everything that turns server data into what a screen shows. No SwiftUI, so its tests run on Linux. |
| Backend | `backend` | Node 24, TypeScript, Fastify. Wraps the rail data providers behind Trainy's own JSON contract. See `backend/README.md`. |
| Website | `website` | Next.js, exported as a static site. |

The app only ever talks to the backend, at `https://api.trainy.co.in`. Without a connection it keeps showing the last readings it loaded, and tries again about once a minute.

## Run the backend

```sh
cd backend
npm install
npm run build
npm start        # http://0.0.0.0:8787
```

Without provider keys in `backend/.env` (and without `NODE_ENV=production`) it serves sample data: three bookings (PNR `8524631907`, `6312084475`, `2457719036`) and about thirty other trains.

## Run the app on an iPhone

In WSL, from the repository:

```sh
xtool dev run --usb
```

### Widgets and Live Activity

`Sources/TrainyWidgets` is a WidgetKit app extension (`in.co.trainy.app.widgets`): the Lock Screen Live Activity with its Dynamic Island, and the home-screen widget. Code both it and the app use is in `Sources/TrainyShared`. The extension is declared under `extensions:` in `xtool.yml`, with its own `Extensions/TrainyWidgets-Info.plist` (the `com.apple.widgetkit-extension` point) and `Extensions/TrainyWidgets.entitlements` (App Group `group.in.co.trainy.app`). `xtool dev build` puts it at `Trainy.app/PlugIns/TrainyWidgets.appex`; `xtool dev generate-xcode-project` makes it an app-extension target embedded in the app. Keep the extension's version strings equal to the app's.

The server starts Live Activities by push (push-to-start) about 3 hours before departure, naming the type `TrainActivityAttributes` and sending its fields by their `Codable` keys. Renaming that struct or any of its properties breaks remote starts: change `backend/src/push/model.ts` (`ActivityAttributes`, `ACTIVITY_ATTRIBUTES_TYPE`) with it.

The app writes the saved trains to the App Group container for the widget. Development installs signed by xtool get prefixed IDs (`XTL-…`), so the group's name is worked out from the bundle ID at run time (`AppGroup.identifier`).

The app uses the production API. To try it against a backend on this computer, change `AppConfig.server` in `Sources/Trainy/AppStore.swift` to `http://<this computer's address>:8787` for that build (the phone and computer must be on the same network), and put it back before committing.

## Tests

```sh
cd backend && npm test && npm run typecheck                       # backend
TRAINY_CORE_ONLY=1 swift test --scratch-path ~/trainy-core-build   # core, in WSL
```

With the sample backend running and `PNR_PREDICTION=on`, add `TRAINY_BACKEND_URL=http://<address>:8787` to the second command. That also runs the tests that drive the app's client against the real server, which is what proves both sides agree on the JSON.

## Stations and running trains

Tap the station icon on My Trains to search all active stations offline, check regional delays or explore recent train positions. Tap a station to open its board or a train to see its route. The 3D control shows a stylized train or platform over MapKit terrain. Dragging the map stops camera tracking.

The station directory ships with the app. Rebuilding it with `backend/scripts/build-stations.mjs` also updates `Sources/Trainy/Stations.txt`. Stations without coordinates are searchable and have no map pin.

## Releasing to TestFlight

`.github/workflows/testflight.yml` builds the app on a GitHub macOS runner (Xcode 26.6, iOS 26 SDK), signs it for the App Store and uploads it to App Store Connect. Signing is cloud-managed: Apple holds the distribution certificate and profiles, and the workflow logs in with an App Store Connect API key. There are no certificates or profiles to export or renew.

How it builds: `xtool dev generate-xcode-project` turns `xtool.yml` and `Package.swift` into an Xcode project, `xcodebuild archive` builds it, and `xcodebuild -exportArchive` signs it. The app icon is compiled into an asset catalog on the way, because App Store Connect rejects the loose PNG that xtool uses for local installs. The app and every extension listed in `xtool.yml` are built, signed and checked the same way.

### One-time setup

1. **Bundle IDs and capabilities.** In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list) for team FYS9RNAGTV (xtool may have created some of these already when you ran the app on your phone; check that each one has the listed capabilities):
   - App Group `group.in.co.trainy.app`.
   - App ID `in.co.trainy.app` with **Sign in with Apple**, **Push Notifications** and **App Groups** (assign `group.in.co.trainy.app`).
   - App ID `in.co.trainy.app.widgets` (the widget extension) with **App Groups** (assign `group.in.co.trainy.app`).

   The API key cannot switch capabilities on, so do this by hand whenever an entitlements file gains a new one.
2. **The app record.** In [App Store Connect](https://appstoreconnect.apple.com/apps), add a new iOS app with bundle ID `in.co.trainy.app`. Under Business, accept the latest agreements (uploads fail while one is pending).
3. **The API key.** In App Store Connect, open Users and Access, then Integrations, then App Store Connect API, then **Team Keys**, and generate a key with the **Admin** role. Admin is needed because Apple only lets Admin keys use cloud-managed distribution certificates; an App Manager key archives fine and then fails at export with "Cloud signing permission error". Download the `AuthKey_<KEY_ID>.p8` file (it can only be downloaded once) and note the Key ID and the Issuer ID shown above the list.
4. **The secrets.** From the repository, in WSL:

   ```sh
   gh secret set ASC_KEY_ID --body "<KEY_ID>"
   gh secret set ASC_ISSUER_ID --body "<ISSUER_ID>"
   base64 -w0 AuthKey_<KEY_ID>.p8 | gh secret set ASC_KEY_P8
   ```

   Then delete the `.p8` file from your Downloads folder, or move it somewhere safe. If the key ever leaks, revoke it in the same App Store Connect page and repeat steps 3 and 4.

(If you would rather not give CI an Admin key, the alternative is manual signing: an Apple Distribution certificate and an App Store profile per bundle ID stored as secrets and imported into a temporary keychain. The workflow does not do this today.)

### Shipping a build

- **Any time:** Actions, then TestFlight, then Run workflow, or `gh workflow run testflight.yml`. Untick "Upload" (`-f upload=false`) to build, sign and check without uploading.
- **A release:** raise `CFBundleShortVersionString` in `Info.plist`, commit, then tag it. The tag must match the version, or the run stops.

  ```sh
  git tag v1.0.0 && git push origin v1.0.0
  ```

The build number is the workflow's run number (plus `BUILD_NUMBER_OFFSET` in the workflow), set only inside the build, so nothing is committed. App Store Connect refuses a build number it has seen before, so start a new run rather than re-running one whose upload already went through. Builds appear in TestFlight after Apple finishes processing them, usually 10 to 30 minutes. Each run keeps the `.ipa`, the logs, the signed entitlements and the dSYMs as an artifact for 14 days.

Push notifications: `Trainy.entitlements` can keep `aps-environment` set to `development` for builds you install with xtool. The release build is always signed with `production`, and the workflow checks the uploaded file to make sure.

### Adding an extension

Declare it in `xtool.yml` and the workflow picks it up; nothing in the workflow names a target:

```yaml
extensions:
  - product: TrainyWidgets            # a library product in Package.swift
    bundleID: in.co.trainy.app.widgets
    infoPath: TrainyWidgets-Info.plist
    entitlementsPath: TrainyWidgets.entitlements
```

Give the extension's App ID the capabilities its entitlements file asks for (step 1 above). The workflow embeds it in the app, gives it the app's version and build number, signs it with its own entitlements and checks it in the exported `.ipa`.

## App Store Connect

`tools/appstore` sets up the App Store record through the App Store Connect API: bundle IDs, listing, price and availability, screenshots and the review submission. Each command only changes what differs, and `--dry-run` shows the plan first.

```sh
cd tools/appstore && npm install
export ASC_KEY_ID=... ASC_ISSUER_ID=... ASC_KEY_PATH=/path/to/AuthKey_XXXX.p8
node index.js check
```

See `tools/appstore/README.md` for every command, and for the steps that still have to be done in the web UI.

## License

Trainy is open source under the [Apache License 2.0](LICENSE). The Trainy name, logo and app icon are not covered by the license, so a fork has to ship under its own name (see [NOTICE](NOTICE)).
