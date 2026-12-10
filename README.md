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

The app writes the saved trains to the App Group container for the widget. Development installs signed by xtool get prefixed IDs (`XTL-…`), so the group's name is worked out from the bundle ID at run time (`AppGroup.identifier`).

The app uses the production API. To try it against a backend on this computer, change `AppConfig.server` in `Sources/Trainy/AppStore.swift` to `http://<this computer's address>:8787` for that build (the phone and computer must be on the same network), and put it back before committing.

## Tests

```sh
cd backend && npm test && npm run typecheck                       # backend
TRAINY_CORE_ONLY=1 swift test --scratch-path ~/trainy-core-build   # core, in WSL
```

With the backend running, add `TRAINY_BACKEND_URL=http://<address>:8787` to the second command. That also runs the tests that drive the app's client against the real server, which is what proves both sides agree on the JSON.
