# Trainy

A Flighty-style iPhone app for Indian trains: follow a train by PNR or number, see it move on the map, know the platform and where your coach stops.

| Part | Where | What it is |
|---|---|---|
| App | `Sources/Trainy` | SwiftUI, iOS 26. Built on Windows with [xtool](https://github.com/xtool-org/xtool) inside WSL. |
| Core | `Sources/TrainyCore` | Models, the API client and everything that turns server data into what a screen shows. No SwiftUI, so its tests run on Linux. |
| Backend | `backend` | Node 24, TypeScript, Fastify. Wraps the rail data provider behind Trainy's own JSON contract. See `backend/README.md`. |

The app only ever talks to the backend. Without a reachable backend it shows built-in sample data, so every screen can still be tried.

## Run the backend

```sh
cd backend
npm install
npm run build
npm start        # http://0.0.0.0:8787
```

Without `RAILRADAR_API_KEY` it serves sample data: three bookings (PNR `8524631907`, `6312084475`, `2457719036`) and about thirty other trains.

## Run the app on an iPhone

In WSL, from the repository:

```sh
xtool dev run --usb
```

The phone and this computer must be on the same network. The server address is set in the app under Profile (tap the round initials button); the default is `http://192.168.0.118:8787`.

## Tests

```sh
cd backend && npm test && npm run typecheck                       # backend
TRAINY_CORE_ONLY=1 swift test --scratch-path ~/trainy-core-build   # core, in WSL
```

With the backend running, add `TRAINY_BACKEND_URL=http://<address>:8787` to the second command. That also runs the tests that drive the app's client against the real server, which is what proves both sides agree on the JSON.
