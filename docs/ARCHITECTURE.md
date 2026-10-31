# Architecture

PAQESTRA is a **local-only** Windows desktop application. An Electron shell owns
the window, settings and files; a bundled Python sidecar owns all iOS
communication. The two talk over a private, line-delimited JSON-RPC 2.0 channel
on the sidecar's stdin/stdout — **no TCP port is opened**, and nothing leaves the
machine except map tiles and the optional GitHub release check.

Normative references:

- [`docs/RPC.md`](RPC.md) — the JSON-RPC contract (source of truth for methods,
  events, limits and error payloads).
- `app/src/shared/types.ts`, `app/src/shared/errors.ts` — TypeScript mirror.
- `sidecar/paqestra_sidecar/models.py`, `sidecar/paqestra_sidecar/errors.py` —
  Python mirror.

```
┌─────────────────────────────── Windows desktop ───────────────────────────────┐
│                                                                               │
│  Electron main process                     Renderer (sandboxed)               │
│  ┌──────────────────────────┐   IPC      ┌─────────────────────────────┐      │
│  │ window / tray / prefs    │◄──────────►│ React + Ant Design + Leaflet│      │
│  │ logger / files / update  │  (whitelisted preload API, zod validated) │      │
│  │ SidecarManager           │            └─────────────────────────────┘      │
│  └──────────┬───────────────┘                                                 │
│             │ stdio JSON-RPC 2.0 (one JSON object per line, 8 MiB cap)        │
│  ┌──────────▼───────────────┐                                                 │
│  │ Python sidecar           │  pymobiledevice3 11.49.0                        │
│  │ JSON-RPC dispatcher      │                                                 │
│  │ device / location /      │─── usbmuxd / lockdown ───► iPhone (USB)          │
│  │ route engine / storage   │─── DDI mount / RSD tunnel ─► iPhone              │
│  └──────────────────────────┘                                                 │
└───────────────────────────────────────────────────────────────────────────────┘
```

## 1. Process model

| Process | Runtime | Responsibility | Privilege |
| --- | --- | --- | --- |
| Main | Electron (Node.js) | Window, tray, preload host, preferences, logging, file dialogs and guarded file I/O, update check, sidecar lifecycle, RPC client | Runs as the current user; no elevation |
| Renderer | Chromium | React UI, i18n, theme, map, route editing, charts/state (zustand) | Sandboxed, no Node.js, no direct filesystem |
| Preload | Electron isolated world | Exposes the typed `window.paqestra` API via `contextBridge`; nothing else | `sandbox: true`, isolated context |
| Sidecar | Python 3.12 (PyInstaller onedir when packaged) | Device discovery, DDI mount, RSD tunnel, location set/clear, route simulation, SQLite storage, diagnostics, log stream | Current user; creates the tunnel/socket it needs |

The app is a single-instance application. Closing the window can hide it to the
tray (user preference); quitting sends `sim.stop`/`location.clear` best-effort
before terminating the sidecar.

## 2. Sidecar lifecycle

- **Development**: main spawns `python -m paqestra_sidecar --rpc --data-dir
  <dataDir> --log-level <level>` with `cwd=sidecar/`.
  `PAQESTRA_PYTHON` overrides the interpreter and
  `PAQESTRA_SIDECAR_PATH` overrides the executable (validated to be a regular
  file).
- **Packaged**: main spawns
  `<resources>/sidecar/paqestra-sidecar.exe` (PyInstaller onedir) with the same
  arguments. The path is checked against the `resources/sidecar` directory.
- Environment: `PYTHONUNBUFFERED=1`, `PYTHONIOENCODING=utf-8`,
  `PAQESTRA_DATA_DIR=<dataDir>`; the sidecar also receives `--data-dir`.
- Startup handshake: the sidecar must send a `sidecar.ready` notification within
  **20 s**, otherwise the main process treats startup as failed and restarts it.
- Crash policy: pending requests fail with `E_SIDECAR_CRASHED`; the manager
  restarts automatically at most **3 times in a rolling 30 s window** with a
  growing delay, then reports a crash loop and disables automatic restarts.
- Shutdown: main sends `sim.stop {clear:true}` (6 s cap) and
  `location.clear` (4 s cap), ends stdin, and force-kills the process after 3 s.
  The sidecar additionally handles `SIGINT`/`SIGTERM`/`atexit` to clear the
  simulated location best-effort.

## 3. Transport: stdio JSON-RPC 2.0

- One UTF-8 JSON object per line (`\n`). A single line is capped at **8 MiB**
  (`MAX_RPC_LINE_BYTES`); an oversized line is a protocol error and the sidecar
  is restarted.
- Requests carry an incrementing integer `id`; sidecar→main notifications carry
  no `id`. `jsonrpc` is always `"2.0"`.
- Timeouts: **120 s** for ordinary methods, **240 s** for device-heavy methods
  (`device.connect`, `device.info`, `diagnostics.report`, `location.set`,
  `location.clear`). A timed-out id is removed; a late response is discarded.
- Requests are multiplexed over one pipe; the main process matches responses by
  `id` and forwards notifications to the renderer as typed events.
- `stderr` is not protocol data: it is read line by line and written to the log
  at `debug` level (`sidecar-stderr`).

Application errors use JSON-RPC `code = -32000` with an `AppErrorPayload` in
`data`; protocol errors use the standard codes (`-32700`, `-32600`, `-32601`,
`-32602`, `-32603`). See [§7](#7-error-model).

## 4. Event flow

```
sidecar  ──notification (JSON line)──►  SidecarManager ──► RpcEvent ──ipc──►  Renderer
                                            │
                                            ├─ log entries ──► LogStore (ring + file + renderer stream)
                                            └─ error events ──► toast/notification + log
```

Event names are defined in `docs/RPC.md` §4: `sidecar.ready`, `device.added`,
`device.removed`, `device.status`, `sim.progress`, `sim.state`, `tunnel.status`,
`error`, `log`, `state.dirty`.

`sim.progress` is capped at 5 Hz by the sidecar; the renderer keeps the latest
progress in the simulation store and renders at animation speed.

## 5. iOS communication

All iOS protocol work is done by **pymobiledevice3 11.49.0**; PAQESTRA never
implements lockdown, DTX or RSD itself.

### 5.1 Discovery and trust

- USB discovery through `usbmuxd` (`Apple Mobile Device Service` on Windows).
  The Microsoft Store "Apple Devices" package does not provide the service used
  for discovery; the classic iTunes installer does.
- Device trust is the standard lockdown pairing; an untrusted device surfaces as
  `E_DEVICE_NOT_TRUSTED` with the "unlock and tap Trust" hint.
- Multi-device: the list can contain several devices, but exactly **one**
  simulation session may be active; the UI marks the target device.

### 5.2 Developer Disk Image (iOS 16)

For iOS 16 and below the legacy location service (`DtSimulateLocation`,
`com.apple.dt.simulatelocation`) requires a mounted Developer Disk Image:

1. `device.connect` checks trust, developer mode (required on iOS 16+,
   `E_DEVELOPER_MODE_DISABLED` when off) and the iOS version.
2. The sidecar asks pymobiledevice3 to mount the matching DDI, obtaining the
   image through the library's public channels (network fetch) if it is not
   already cached.
3. The mounted image is reported via `DeviceStatus.ddiMounted` and diagnostics
   item `ddi`; failures surface as `E_DDI_UNAVAILABLE` (could not obtain) or
   `E_DDI_MOUNT_FAILED` (obtained but mount failed).
4. DDI images are **never** bundled with PAQESTRA or committed to the repo.

Cache layout under the data directory:

```
%LOCALAPPDATA%\PAQESTRA\ddi\
├─ xcode\Contents\Developer\Platforms\iPhoneOS.platform\DeviceSupport\
│  └─ <iOS major.minor>\DeveloperDiskImage.dmg (+ .signature)   # iOS <= 16 classic DDI
└─ personalized\
   ├─ Image.dmg
   ├─ BuildManifest.plist
   └─ Image.trustcache                                        # iOS 17/18 personalized image
```

The iOS 17/18 personalized DMG is downloaded by pymobiledevice3 first and then
mirrored into `ddi\personalized\` for mounting. pymobiledevice3's own pairing
records stay in `%USERPROFILE%\.pymobiledevice3` (a fixed library path that is
not moved into the PAQESTRA data directory).

Wire format for the legacy channel: `set` writes a big-endian `u32(0)` followed
by length-prefixed latitude and longitude strings; `clear` writes a big-endian
`u32(1)`. PAQESTRA does not reimplement this itself — it calls
`DtSimulateLocation` from pymobiledevice3.

### 5.3 RSD tunnel and DVT (iOS 17+)

iOS 17 and later use the DVT `LocationSimulation` service
(`com.apple.instruments.server.services.LocationSimulation`, selectors
`simulateLocationWithLatitude:longitude:` and `stopLocationSimulation`), reached
through a Remote Service Discovery (RSD) tunnel:

1. `device.connect` checks developer mode (`E_DEVELOPER_MODE_DISABLED` if off).
2. The sidecar asks pymobiledevice3 to establish a tunnel:
   - **iOS 17.4+**: user-space tunnel, no root required (default).
   - **iOS 17.0–17.3 on Windows**: requires `tunneld` running as administrator
     plus its network driver. The sidecar first probes for an already-running
     `tunneld`; if absent it reports `E_TUNNEL_NOT_SUPPORTED` and asks the user to
     start tunneld as administrator. It **never** elevates itself.
3. Tunnel progress is streamed as `tunnel.status` (`idle` → `starting` → `up` /
   `failed`) and shown in diagnostics.
4. Once the tunnel is up, the DVT provider connects and creates the location
   simulation channel; failure is `E_TUNNEL_FAILED` or
   `E_LOCATION_SERVICE_UNAVAILABLE`.

### 5.4 Channel selection

`locationChannel` is derived per device and exposed on `DeviceStatus`:

| iOS version | Condition | Channel | Transport |
| --- | --- | --- | --- |
| <= 16.x | developer mode on + DDI mounted | `legacy` | `DtSimulateLocation` over lockdown |
| >= 17.x | developer mode + RSD tunnel | `dvt` | `DvtProvider` + `LocationSimulation` |
| other / prerequisites missing | — | `unavailable` | Error carries the specific code |

`location.set {lat,lng}` sends one coordinate; `location.clear` restores the
device's real location. Both round coordinates to 6 decimal places and never
send NaN/Infinity (validated on both sides).

## 6. Route engine

Implemented in `sidecar/paqestra_sidecar/route_engine.py`, driven by an asyncio
task and a monotonic clock.

### 6.1 Geometry

- Distance: haversine with mean Earth radius `6371008.8 m`.
- Interpolation: great-circle (slerp) parameterised by **arc length**, so the
  position advances equally in meters and stays correct across the antimeridian
  and near the poles. Near-antipodal points use a deterministic great circle.
- A precomputed `RouteGeometry` stores segment lengths and cumulative distance;
  `point_at(distance)` uses binary search and returns `(segment_index, point)`.
- Validation (`route.validate`): 2–10 000 points, every segment > 0.5 m, speed
  0.5–30 m/s, tick interval 200–60 000 ms; warnings for routes < 10 m, segments
  > 50 km and routes with > 5000 points.

### 6.2 State machine

```
                 sim.start
       idle ─────────────────► running ◄────────────┐
                                 │  │              │ sim.resume
                         pause   │  │  tick        │
                                 ▼  │              │
                               paused ─────────────┘
                                 │
        stop / route end / error │ (stop or failure → stopping)
                                 ▼
                              stopping ──► idle
```

- Only one session at a time (`E_SIM_ALREADY_RUNNING` / `E_SIM_NOT_RUNNING`).
- The first position is sent immediately on `sim.start`, then one update per
  tick (default 1000 ms).
- Elapsed time is measured with `time.monotonic()` and excludes paused periods;
  the advance per tick uses the real elapsed time, so a delayed event loop does
  not slow the simulation down.
- **At most one `clear` per session.** `_clear_once()` records the attempt before
  awaiting and is the only code path that talks to the location sink about
  clearing — stop, route completion, errors, device loss and shutdown all go
  through it.
- Loop mode wraps the lap distance and increments `loopsCompleted`; the total
  `distance` keeps growing while `remaining`/`progress` describe the current lap.
- Non-loop mode sends the final position, then clears and returns to `idle`.
- On a location-channel exception the engine clears best-effort, returns to
  `idle` and emits an `error` event (`E_LOCATION_SERVICE_UNAVAILABLE` unless the
  failure was already an `AppError`).

### 6.3 Dirty-state recovery

On launch the sidecar checks whether a previous run ended while a simulated
location may still be active (no confirmed clear). It emits `state.dirty`; the
renderer shows a banner with a "restore real location" action. This protects the
user if the app or sidecar was killed.

## 7. Error model

Every failure carries a stable `code`, an English `message`, an actionable
`hint`, optional `detail` and `retriable`. The renderer localizes known codes;
logs and diagnostics keep the English text. Full list in
[`docs/RPC.md`](RPC.md#2-错误模型) and `app/src/shared/errors.ts`.

| Category | Codes | Typical cause |
| --- | --- | --- |
| Environment / service | `E_SERVICE_UNAVAILABLE` | AMDS/usbmuxd missing, stopped or not installed |
| Device presence / trust | `E_DEVICE_NOT_FOUND`, `E_DEVICE_NOT_TRUSTED`, `E_DEVICE_DISCONNECTED` | Cable, lock screen, pairing, unplug during a run |
| iOS prerequisites | `E_DEVELOPER_MODE_DISABLED`, `E_IOS_UNSUPPORTED`, `E_DDI_UNAVAILABLE`, `E_DDI_MOUNT_FAILED` | Developer mode off (iOS 16+), iOS outside 16/17/18, DDI unavailable/failed |
| Tunnel / channel | `E_TUNNEL_FAILED`, `E_TUNNEL_NOT_SUPPORTED`, `E_LOCATION_SERVICE_UNAVAILABLE` | tunneld missing on 17.0–17.3, RSD connect failure, DVT service unreachable |
| Simulation state | `E_SIM_ALREADY_RUNNING`, `E_SIM_NOT_RUNNING`, `E_INVALID_ROUTE` | Conflicting commands, bad point list/speed/tick |
| I/O and storage | `E_IO`, `E_DB` | Data directory permissions, disk full, corrupt DB |
| Transport / protocol | `E_INVALID_PARAMS`, `E_TIMEOUT`, `E_CANCELLED` | Schema violation, 120/240 s deadline, cancellation |
| Sidecar / internal | `E_SIDECAR_UNAVAILABLE`, `E_SIDECAR_CRASHED`, `E_INTERNAL`, `E_UPDATE_CHECK_FAILED` | Not ready, crash loop, node bug, offline update check |

Rules: never silently swallow an error that reaches the user; no error message
may contain an unredacted UDID; a retryable failure is safe to retry without
changing state.

## 8. Storage layout

Everything lives under `%LOCALAPPDATA%\PAQESTRA` (Electron's `userData` and
`sessionData` are relocated there):

| Path | Contents |
| --- | --- |
| `%LOCALAPPDATA%\PAQESTRA\preferences.json` | UI-shell preferences: language, theme, disclaimer acceptance/version, window bounds, tray/login flags; written atomically by the main process |
| `%LOCALAPPDATA%\PAQESTRA\paqestra.db` | Sidecar SQLite database: `settings` key/value and `favorites` (locations/routes), schema versioned via `PRAGMA user_version` |
| `%LOCALAPPDATA%\PAQESTRA\state.json` | Simulation crash marker (`active`/`acknowledged`/session) used for dirty-state recovery |
| `%LOCALAPPDATA%\PAQESTRA\logs\paqestra-YYYY-MM-DD[-n].log` | Rotating Electron app logs (8 MiB per file, at most 14 files retained) |
| `%LOCALAPPDATA%\PAQESTRA\logs\sidecar.log` | Sidecar log file with 3 rotated backups (2 MiB per file) written by `logging_setup.py`; a 2 000-entry in-memory ring is exposed via `log.tail` |
| `%LOCALAPPDATA%\PAQESTRA\ddi\xcode\…\<iOS>\DeveloperDiskImage.dmg` | Classic Developer Disk Image cache for iOS ≤ 16 (plus `.signature`) |
| `%LOCALAPPDATA%\PAQESTRA\ddi\personalized\` | Personalized image cache for iOS 17/18 (`Image.dmg`, `BuildManifest.plist`, `Image.trustcache`) |
| `%USERPROFILE%\.pymobiledevice3\` | pymobiledevice3 pairing records (library-owned fixed path, outside the data directory) |

The sidecar resolves its data directory in this order: `--data-dir` →
`PAQESTRA_DATA_DIR` → `%LOCALAPPDATA%\PAQESTRA`. The packaged app always passes
`--data-dir` pointing at `%LOCALAPPDATA%\PAQESTRA`.

`state.json` is written when a simulation starts and marked inactive on a clean
stop. If the process dies while a simulation may still be active, the next start
reads the marker, emits `state.dirty`, and keeps it until the user successfully
clears or stops the simulated location — PAQESTRA never re-applies a simulated
position automatically on startup.

Exported artifacts (log bundle zip, diagnostics text, route files) go wherever
the user picks in the native save dialog. The renderer cannot choose arbitrary
paths: the main process only allows paths the user selected in a dialog plus the
data directory (`PathGuard`).

## 9. Security model

PAQESTRA is a local tool with device-level capabilities, so the boundary is
deliberate and layered.

### 9.1 Renderer isolation

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`,
  `webviewTag: false`; window opened via a preload script only.
- The preload exposes exactly the `PaqestraApi` surface (app/window/prefs/rpc/
  logs/dialogs/files/update/diagnostics/settings/shell). No `ipcRenderer`, no
  `require`, no Node primitives leak into the page.
- Navigation and new windows are blocked: `setWindowOpenHandler` denies all and
  only opens `https:` URLs externally; `will-navigate` only allows the dev server
  and the packaged renderer.
- Permission requests (camera, geolocation, notifications, …) are denied.
- **CSP**: production allows only `'self'` for scripts, `'self'`+inline styles,
  images from self/data/blob and the configured map tile hosts, no frames, no
  objects, `connect-src 'self'` (the update check goes through the main
  process); the dev server uses a relaxed variant for HMR. Templates live in
  `app/electron.vite.config.ts`.

### 9.2 IPC validation and file access

- Every renderer→main call is a named `ipcMain.handle` channel with a **zod**
  schema (`app/src/main/validation.ts`); unknown channels are not registered and
  invalid arguments return `E_INVALID_PARAMS`.
- The sender is verified to be the known window's `webContents`
  (`assertTrustedSender`).
- Renderer→sidecar RPC calls are additionally checked against a per-method schema
  and an allowlist of method names before being forwarded; the sidecar validates
  every parameter again (`models.py`).
- File reads/writes are limited to files the user chose in a native dialog or
  paths inside the data directory, capped at 10 MiB, rejected if binary, and
  write extensions are restricted to `.json`, `.gpx`, `.txt`, `.log`, `.md`.
- External links are restricted to an allowlist of https origins (`github.com`
  family, `gnu.org`, `ant.design`, `leafletjs.com`).

### 9.3 Sidecar boundary

- Spawned by absolute path, with a fixed argument list; the packaged path is
  verified to be inside `resources/sidecar`.
- Protocol lines are JSON-validated, size-capped and matched by pending request
  id; unknown notifications are logged and ignored.
- The sidecar contains no network listener. It fetches DDI images and connects
  to the device through pymobiledevice3's documented interfaces only.
- No elevation: PAQESTRA does not request administrator rights. `tunneld` for
  iOS 17.0–17.3 is the only component that needs an administrator-started
  service, and it is a separate, user-launched tool.

### 9.4 Privacy

- No telemetry, accounts, analytics or licensing. The only outbound requests are
  map tiles (visible in the map view), the DDI/personalized image fetches
  performed by pymobiledevice3, and an optional GitHub Releases `HEAD`/API check
  that sends no user data.
- UDIDs are redacted to `***` + last 4 characters in logs, diagnostics and copied
  text (`redactText` on both sides). Diagnostics `facts` are already-redacted
  key/value pairs; the report is plain text and user-reviewable before sharing.
- The disclaimer acceptance state and its text version are stored locally;
  bumping `DISCLAIMER_VERSION` forces re-acceptance.

## 10. Build and test topology

The renderer map is a direct Leaflet integration: `MapView.tsx` creates the
Leaflet map imperatively and manages markers/polylines itself. `react-leaflet`
is deliberately not used — its Hippocratic-2.1 license is not GPL-compatible.

| Layer | Tool | Scope |
| --- | --- | --- |
| Renderer/shared unit | Vitest (jsdom) | route formats, coordinate conversion, state helpers |
| Sidecar unit | pytest | geometry, state machine, validation, RPC dispatch, storage |
| UI end-to-end | Playwright | app against a mock sidecar, screenshots |
| Type safety | `tsc --noEmit` (node + web projects) | full TS surface |
| Lint/format | ESLint, Prettier, ruff | style and correctness |
| Packaging smoke | electron-builder `--dir` | installer payload assembles and starts |

## 11. Deliberate non-goals (1.0)

- macOS/Linux host support, Wi-Fi device discovery, per-segment speeds,
  multi-device parallel simulation and signed auto-update are out of scope for
  1.0 (see [CHANGELOG.md](../CHANGELOG.md#known-limitations)).
- No anti-detection, jitter, spoofing of other sensors or bypass of any
  platform/anti-cheat mechanism. PAQESTRA only uses the documented developer
  location simulation services.
