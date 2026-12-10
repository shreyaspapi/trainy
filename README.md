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

The app uses the production API. To try it against a backend on this computer, change `AppConfig.server` in `Sources/Trainy/AppStore.swift` to `http://<this computer's address>:8787` for that build (the phone and computer must be on the same network), and put it back before committing.

## Tests

```sh
cd backend && npm test && npm run typecheck                       # backend
TRAINY_CORE_ONLY=1 swift test --scratch-path ~/trainy-core-build   # core, in WSL
```

With the backend running, add `TRAINY_BACKEND_URL=http://<address>:8787` to the second command. That also runs the tests that drive the app's client against the real server, which is what proves both sides agree on the JSON.

## App Store Connect

`tools/appstore` sets up the App Store record through the App Store Connect API: bundle IDs, listing, price and availability, the In-App Purchases, screenshots and the review submission. Each command only changes what differs, and `--dry-run` shows the plan first.

```sh
cd tools/appstore && npm install
export ASC_KEY_ID=... ASC_ISSUER_ID=... ASC_KEY_PATH=/path/to/AuthKey_XXXX.p8
node index.js check
```

See `tools/appstore/README.md` for every command, and for the steps that still have to be done in the web UI.
