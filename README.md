# PAQESTRA

**Run with your own rhythm.**

**Open-source iPhone location simulation and route debugging for Windows.**

Simulate a GPS location, play a route at a realistic speed and debug
location-aware apps on an iPhone that you own or are authorized to test — over
USB, with a proper diagnostics chain, route editing, JSON/GPX/TXT import/export
and a bilingual UI.

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![CI](https://github.com/paqestra/paqestra/actions/workflows/ci.yml/badge.svg)](https://github.com/paqestra/paqestra/actions/workflows/ci.yml)
![Platform: Windows 10/11 x64](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D4)
[![Latest release](https://img.shields.io/github/v/release/paqestra/paqestra)](https://github.com/paqestra/paqestra/releases)

> [!WARNING]
> **PAQESTRA is an unofficial project and is not affiliated with, endorsed by or
> sponsored by Apple Inc.** Use it only on devices you own or are explicitly
> authorized to test, and only for legitimate development and testing.
>
> **Prohibited:** campus "running errands"/paid running services, falsifying
> fitness or sports data, inflating records, examination cheating, or any use
> that violates school rules, platform policies or the law. You are responsible
> for your actions and any consequences (account bans, device issues, data loss,
> disciplinary action, legal liability).
>
> [中文说明](README.zh-CN.md) · [Full disclaimer](DISCLAIMER.md)

## Contents

- [What it does](#what-it-does) · [Screenshots](#screenshots) ·
  [Requirements](#requirements) · [Download and install](#download-and-install)
- [Quick start](#quick-start) · [Compatibility](#compatibility) ·
  [Diagnostics](#diagnostics) · [Route files](#route-files)
- [FAQ](#faq) · [Build from source](#build-from-source) ·
  [Real-device test checklist](#real-device-test-checklist-release-gate) ·
  [Privacy and security](#privacy-and-security) · [License](#license)

## What it does

PAQESTRA connects to a USB-attached iPhone and drives Apple's **developer
location simulation** services — the same documented mechanism Xcode uses:

- **Single point** — type coordinates or click the map, then `Set` or `Clear`.
  Clearing restores the device's real location.
- **Route simulation** — follow a polyline at 0.5–30 m/s, one-shot or looping,
  with pause/resume/stop, live progress, distance and ETA.
- **Route editing** — click/drag/delete points, undo/redo, paste coordinates,
  import/export **JSON**, **GPX 1.1** and **TXT**; WGS84/GCJ-02/BD-09 conversion
  for map providers that need it.
- **Diagnostics first** — a per-step report (`iTunes service → USB → trust →
  developer mode → DDI → tunnel → location service`) with what failed, why, and
  how to fix it. Open it from the Devices page or Settings, and copy the redacted
  report with one click.
- **Safe by default** — stop, disconnect, crash or app exit all attempt to clear
  the simulated location once; a dirty-state banner helps recover after a crash.

Everything is local: no accounts, no telemetry, no licensing, no server. The only
network traffic is map tiles, the optional GitHub release check, and the
Developer Disk Image fetches performed at runtime by the bundled open-source
Python tooling (iOS 16 classic DDI and the iOS 17/18 personalized image).

## Screenshots

| Devices | Map workspace |
| --- | --- |
| ![Devices](docs/screenshots/devices.png) | ![Map](docs/screenshots/map.png) |

| Routes | Simulator |
| --- | --- |
| ![Routes](docs/screenshots/routes.png) | ![Simulator](docs/screenshots/simulator.png) |

More: [diagnostics](docs/screenshots/diagnostics.png),
[logs](docs/screenshots/logs.png), [settings](docs/screenshots/settings.png),
[about](docs/screenshots/about.png),
[first-run disclaimer](docs/screenshots/disclaimer.png). Screenshot list and
regeneration instructions: [docs/screenshots/README.md](docs/screenshots/README.md).

## Features

### Device management

- Automatic and manual USB device discovery (Apple Mobile Device Service).
- Device cards with name, model, iOS version and connection type.
- Connect/disconnect with per-device status: trusted, developer mode, DDI
  mounted, tunnel state, active location channel.
- Multiple devices can be listed; exactly one simulation runs at a time, and the
  UI makes the target device explicit.

### Location simulation

- `Set` / `Clear` for a single coordinate (map click or typed).
- Route simulation: speed 0.5–30 m/s, loop, pause/resume/stop, configurable tick
  rate (1000 ms default; 200–5000 ms in the UI, protocol max 60 000 ms),
  progress, traveled distance and ETA.
- iOS 16 and below: legacy `DtSimulateLocation` channel (requires Developer Disk
  Image, fetched at runtime).
- iOS 17 and later: DVT `LocationSimulation` channel over an RSD tunnel
  (user-space, no root on iOS 17.4+).
- Best-effort `clear` on stop, disconnect, sidecar crash and app exit; a
  dirty-state marker warns if the previous run may still be simulating.

### Map and routes

- Leaflet workspace with OpenStreetMap tiles; attribution is always visible.
- Click to add points, drag to move, delete, undo/redo, clear; distance shown.
- Ordered point list, bulk paste of `lat,lng` pairs, import/export JSON, GPX 1.1
  and TXT.
- WGS84 ↔ GCJ-02 ↔ BD-09 conversion in the renderer (unit tested). Built-in
  OpenStreetMap, AMap and Tencent tile providers need no key; the custom tile
  mode accepts your own URL template and optional key — **no map key is bundled**.

### Favorites, logs, settings

- Favorites for locations (Map page) and routes (Routes page) stored locally in
  SQLite.
- Logs page: level filter, clear, export a zip with redacted UDIDs.
- Settings: language (English/Simplified Chinese), theme (light/dark/system),
  units, default speed, tick interval, map provider/key, update checks,
  tray/close behaviour, launch at login.
- About page: version/build info, GPL license, third-party licenses and the
  disclaimer.

### Windows integration

- Frameless window with a custom title bar, single-instance lock, system tray
  (open/quit), optional close-to-tray and launch-at-login.
- Per-user NSIS installer (no administrator rights) and a portable zip.

## Requirements

| Requirement | Details |
| --- | --- |
| OS | Windows 10 or 11, **x64** |
| iTunes | **Classic iTunes** from apple.com, which provides Apple Mobile Device Service. The Microsoft Store "Apple Devices" app is **not** sufficient for USB discovery |
| Device | iPhone running **iOS 16, 17 or 18**, connected over USB |
| Trust | Unlock the iPhone and tap "Trust" when asked |
| Developer mode | Required on iOS 16+ (Settings → Privacy & Security → Developer Mode → on → restart) |
| iOS 16 | Developer Disk Image, fetched automatically at runtime (needs internet the first time; never bundled) |
| iOS 17.0–17.3 on Windows | `tunneld` running as administrator with its network driver is required; iOS 17.4+ needs nothing extra |
| Data directory | `%LOCALAPPDATA%\PAQESTRA` (created on first run) |

## Download and install

1. Open the [Releases](https://github.com/paqestra/paqestra/releases) page.
2. Download either:
   - `PAQESTRA-Setup-<version>.exe` — per-user installer, **no administrator
     rights required**, or
   - `PAQESTRA-<version>-portable.zip` — extract to a writable folder and run
     `PAQESTRA.exe`.
3. Verify the download against `sha256.txt`:

   ```powershell
   Get-FileHash .\PAQESTRA-Setup-1.0.0.exe -Algorithm SHA256
   # compare with the matching line in sha256.txt
   ```

4. Run it. **The build is not code signed**, so Windows SmartScreen may show
   "Windows protected your PC" — click **More info → Run anyway** if and only if
   the checksum matches and you downloaded from the official Releases page.

The uninstaller asks whether to keep `%LOCALAPPDATA%\PAQESTRA` (favorites,
routes, settings, logs).

## Quick start

1. **Install classic iTunes** (if not already). Make sure **Apple Mobile Device
   Service** is running (`services.msc`).
2. **Connect the iPhone over USB**, unlock it, and tap **Trust** → enter the
   passcode.
3. **Enable Developer Mode** (required on iOS 16+; on iOS 17/18: Settings →
   Privacy & Security → Developer Mode → on → restart → confirm).
4. **Launch PAQESTRA**, accept the first-run disclaimer, open **Devices** and
   click the device → **Connect**.
5. If anything fails, open **Diagnostics** (Devices page or Settings) and follow
   the failing item's advice. The chain is: Apple service → USB → trust →
   developer mode → DDI → tunnel → location service → data directory.
6. **Single point:** open **Map**, click a location (or type coordinates) and
   press **Set**. Check the location in Apple Maps. Press **Clear** to restore
   the real location.
7. **Route:** open **Routes**, add points or import a GPX/JSON/TXT file, then
   start it in **Simulator** with a speed (0.5–30 m/s, update interval
   200–5000 ms). Pause/resume/stop from the HUD; stop restores the real location.
8. **iOS 17.0–17.3 on Windows only:** start `tunneld` as administrator before
   connecting; otherwise you will see `E_TUNNEL_NOT_SUPPORTED`.

## Compatibility

Implemented channels by iOS version. The repository does not claim results that
were not actually tested on hardware; each release records the tested
configurations in its release notes. The sidecar protocol interface and
lifecycle are covered by automated tests with fake device backends, but the
real-device paths in the table below are **not yet validated on hardware** and
are marked **needs real-device verification**.

| iOS | Channel | Requirements | Status |
| --- | --- | --- | --- |
| 16.x | `legacy` (`DtSimulateLocation`) | trust + developer mode + DDI (automatic fetch) | Implemented; needs real-device verification |
| 17.0–17.3 | `dvt` (`LocationSimulation`) | developer mode + `tunneld` (admin) + driver on Windows | Implemented; needs real-device verification |
| 17.4–17.x | `dvt` | developer mode + user-space RSD tunnel | Implemented; needs real-device verification |
| 18.x | `dvt` | developer mode + user-space RSD tunnel | Implemented; needs real-device verification |
| <= 15, >= 19 | — | — | Not supported (`E_IOS_UNSUPPORTED`) |

Other limitations for 1.0: USB only (no Wi-Fi discovery), no macOS/Linux host,
no code signature, no auto-update (the app only links to the release page).

## Diagnostics

The Diagnostics page — opened from the Devices page or Settings — checks each
link in the chain and returns `ok` / `warn` / `error` / `skipped` with a reason
and a fix:

1. **Sidecar** — the Python service and its runtime.
2. **Service** — Apple Mobile Device Service / usbmuxd.
3. **USB** — the device is visible.
4. **Trust** — pairing/trust state.
5. **Developer mode** — required on iOS 16+ (the DVT channel on iOS 17+ also
   requires it).
6. **DDI** — Developer Disk Image (iOS 16 and below).
7. **Tunnel** — RSD tunnel for iOS 17+.
8. **Location service** — the simulation service is reachable.
9. **Data directory** — `%LOCALAPPDATA%\PAQESTRA` is writable.

The report is plain text with UDIDs redacted to `***abcd`; copy or save it and
attach it to an issue. See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) for
error codes.

## Route files

Routes are imported/exported in the renderer; files always contain **WGS84**
coordinates. Conversion to GCJ-02/BD-09 happens only when displaying the map.

**JSON**

```json
{
  "name": "Demo route",
  "points": [
    { "lat": 37.3349, "lng": -122.009 },
    { "lat": 37.3351, "lng": -122.0087 }
  ],
  "speedMps": 5,
  "createdAt": "2026-10-31T00:00:00.000Z"
}
```

**GPX 1.1**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PAQESTRA">
  <trk>
    <name>Demo route</name>
    <trkseg>
      <trkpt lat="37.3349" lon="-122.0090"><ele>10</ele></trkpt>
      <trkpt lat="37.3351" lon="-122.0087"><ele>11</ele></trkpt>
    </trkseg>
  </trk>
</gpx>
```

Elevation (`<ele>`) and time (`<time>`) are not used by the simulator; imported
values are ignored and exports contain latitude/longitude only. Files without
`<trk>` are accepted if they contain `<wpt>` points.

**TXT** — one `lat,lng` pair per line; blank lines and `#` comments are ignored:

```
# latitude,longitude (WGS84)
37.3349,-122.0090
37.3351,-122.0087
```

Limits: 2–10 000 points, consecutive points more than 0.5 m apart, coordinates
in `[-90, 90]`/`[-180, 180]`, 6 decimal places on the wire and in the simulator.

## FAQ

**Is this an official Apple tool?**
No. PAQESTRA is an independent open-source project and is not affiliated with
Apple. It uses the developer location-simulation services that Xcode exposes
through the open-source pymobiledevice3 library.

**Does it work over Wi-Fi?**
Not in 1.0. Connect the iPhone over USB. (Wi-Fi discovery is a possible future
feature; see [CHANGELOG.md](CHANGELOG.md).)

**Why do I get "Apple Mobile Device Service is not available"?**
Install classic iTunes from apple.com. The Microsoft Store "Apple Devices" app
does not provide the service used for USB discovery.

**Why does iOS 16 ask for a Developer Disk Image?**
The legacy location service only exists after a DDI is mounted. PAQESTRA fetches
the matching image at runtime through public tooling and caches it; the image is
never bundled with the installer.

**iOS 17.0–17.3 says the tunnel is not supported. What can I do?**
On Windows those versions need `tunneld` running as administrator with its
driver, or an update to iOS 17.4+. iOS 17.4+ uses a user-space tunnel and needs
no administrator rights.

**Why does Windows SmartScreen warn?**
The 1.0 binaries are not code signed. Verify the SHA-256 checksum from
`sha256.txt` (or the release page) before running.

**Where is my data stored?**
`%LOCALAPPDATA%\PAQESTRA`: `preferences.json`, `paqestra.db` (settings and
favorites), `state.json` (crash marker), `logs/`, and the `ddi/` cache.

**Does it work on a jailbroken device / bypass anti-cheat?**
No. PAQESTRA only uses documented developer services; it does not implement
jailbreak-specific behavior, anti-detection, jitter, or anti-cheat bypasses.

**Can I use it for campus running or fitness cheating?**
No. That is explicitly prohibited — see [DISCLAIMER.md](DISCLAIMER.md). PAQESTRA
is a development and testing tool.

## Build from source

Prerequisites: Node.js **>= 20.19**, Python **3.12** (3.10+ supported by the
source), Git, and classic iTunes for device testing.

```powershell
git clone https://github.com/paqestra/paqestra.git
cd paqestra
npm run setup      # app deps + sidecar/.venv with pinned pymobiledevice3
npm run dev        # development app (Vite HMR)
npm run check      # lint + typecheck + Vitest + pytest
npm run build      # sidecar + app bundles
npm run dist       # NSIS installer + portable zip in app/dist
```

Useful commands: `npm run test:e2e` (Playwright, mock sidecar),
`npm run icons`, `npm run version:sync`, `npm run sha256`. The full command
reference, environment variables and real-device checklist are in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Documentation: [RPC contract](docs/RPC.md) ·
[Architecture](docs/ARCHITECTURE.md) ·
[Development](docs/DEVELOPMENT.md) ·
[Troubleshooting](docs/TROUBLESHOOTING.md) ·
[Release process](docs/RELEASE.md) ·
[Contributing](CONTRIBUTING.md) ·
[Security](SECURITY.md).

## Real-device test checklist (release gate)

Automated tests cover the route engine, RPC contract and renderer utilities, but
device behaviour must be verified on hardware before each release. The full
matrix is in
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#11-real-device-test-checklist-before-a-release); the
minimum gate is:

**iOS 16 device (legacy channel)**

- [ ] Device discovered over USB, trusted, developer mode on, DDI mounted.
- [ ] `Set` moves the location; `Clear` restores the real location.
- [ ] 1 km route at 5 m/s: progress/ETA within 2 %, pause/resume/stop work,
      stop clears once.
- [ ] Unplug during a run: simulation stops and the device returns to real
      location; quit during a run and relaunch shows the dirty-state recovery.

**iOS 17/18 device (DVT channel)**

- [ ] Developer mode on, RSD tunnel reaches `up`, location service `ok`.
- [ ] `Set`/`Clear` work; route simulation runs and stop restores the real
      location.
- [ ] Unplug during a run stops cleanly; iOS 17.0–17.3 without `tunneld` shows
      `E_TUNNEL_NOT_SUPPORTED` and the administrator/tunneld guidance.

**Environment**

- [ ] Clean machine without iTunes shows the service guidance.
- [ ] Installer works as a non-admin user; portable zip runs from a writable
      folder.

Do not claim untested results in release notes; mark them “needs real-device
verification”.

## Privacy and security

- No telemetry, accounts, analytics, licensing or payment features.
- No local server: the UI and the Python sidecar talk over stdio JSON-RPC only.
  The renderer is sandboxed (`contextIsolation`, no `nodeIntegration`, strict
  CSP) and every IPC call is schema-validated.
- UDIDs are redacted to the last 4 characters in logs, diagnostics and copied
  reports.
- Outbound traffic: OpenStreetMap/your map provider tiles, the optional GitHub
  Releases check, and the DDI fetch by pymobiledevice3.
- Report vulnerabilities privately via [SECURITY.md](SECURITY.md).

## License

PAQESTRA is licensed under the **GNU General Public License v3.0 or later**
(GPL-3.0-or-later). This is required by the core Python dependency
`pymobiledevice3`, which is GPL-3.0-or-later.

- Full license text: [LICENSE](LICENSE)
- Third-party components, versions, licenses and source links:
  [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
- Corresponding source for a release binary: this repository at the same tag
  (`https://github.com/paqestra/paqestra/tree/v<version>`).

## Disclaimer

PAQESTRA is an independent open-source development/testing tool and is not
affiliated with Apple Inc. Use it only on devices you own or are explicitly
authorized to test. Campus running errands, falsifying fitness/sports data,
inflating records, examination cheating and any other misuse are prohibited.
The software is provided "as is", without warranty; you are responsible for any
consequences. Read the full [DISCLAIMER.md](DISCLAIMER.md).

## Acknowledgements

PAQESTRA stands on excellent open-source work:

- [pymobiledevice3](https://github.com/doronz88/pymobiledevice3) — the iOS
  device, DDI, tunnel and DVT protocol library (GPL-3.0-or-later).
- [Electron](https://www.electronjs.org/), [React](https://react.dev/),
  [Vite](https://vite.dev/) and [electron-vite](https://electron-vite.org/).
- [Ant Design](https://ant.design/) — UI components and icons (MIT).
- [Leaflet](https://leafletjs.com/) — map rendering (BSD-2-Clause);
  tile data © OpenStreetMap contributors.
- [i18next](https://www.i18next.com/), [zustand](https://zustand.docs.pmnd.rs/),
  [zod](https://zod.dev/), [fflate](https://github.com/101arrowz/fflate) and the
  other libraries listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md)
for the development setup, commit conventions, tests and licensing rules.
Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Device-related changes
should include the real-device verification matrix.
