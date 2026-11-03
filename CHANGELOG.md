# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- `docs/MODULE_MAP.md`: the three modules (desktop client, Python sidecar,
  engineering), their boundaries, entry files, commands, self-tests and the
  IPC/JSON-RPC interfaces between them.
- `docs/modules/{lead,sidecar-dev,renderer-dev,docs-release}.md`: short owner
  notes (what I own / entry / how to test alone / known pitfalls).
- `logs/` diagnostic intake: `scripts/save-diagnostic.mjs` and `npm run
  log:save` save a pasted report into `logs/diagnostics-<timestamp>-<tag>.txt`;
  `AGENTS.md` defines the “save first, read only the needed lines” workflow so
  debugging does not flood the conversation context. `logs/` is git-ignored
  except its README.

## [1.0.5] - 2026-11-02

### Changed

- First Connect now automatically clears a stale local pairing record and
  retries once with a fresh HostID, so a broken cache or an old host
  certificate no longer sends users to “Reset Location & Privacy” as the first
  fix.
- Before the pairing call, the UI tells the user to look at the iPhone and tap
  Trust within the two-minute window.
- Diagnostics puts “click Connect and watch the phone” first, and moves the
  privacy reset to a last resort.

## [1.0.4] - 2026-11-02

### Changed

- Diagnostics no longer reports “The device has not trusted this computer” as an
  error before Connect has run. A device that is visible but not paired yet is
  now a **warning** with the exact steps: click Connect, tap Trust on the
  iPhone, enter the passcode; if no prompt appears, reset Location & Privacy on
  the device.
- The pairing dialog wait was raised from 60 s to 120 s so a first-time trust
  prompt is not missed while the user is still looking at the app.
- The device-card hint and the `E_DEVICE_NOT_TRUSTED` hint now explain the full
  Connect → Trust → passcode flow instead of only “unlock and tap Trust”.

## [1.0.3] - 2026-10-31

### Changed

- Default UI language is now **Simplified Chinese** (English is still one click
  away in Settings and is remembered per installation).
- Default map provider is now **AMap (高德)** instead of OpenStreetMap, which is
  a better default for the target audience; OpenStreetMap, Tencent and custom
  tile providers remain selectable.
- Documentation screenshots were regenerated with the Chinese UI and the AMap
  default.

## [1.0.2] - 2026-10-31

### Fixed

- **Tunnel creation failed in installed builds** with
  `PyInstallerImportError ... wintun.dll`. The frozen sidecar now bundles
  `pytun_pmd3` package data (`--collect-all pytun_pmd3`), so the userspace RSD
  tunnel works on iOS 17.4+ and iOS 26.
- **Developer Disk Image step failed** with `No package metadata was found for
  pyimg4`: `pyimg4` reads its own version through `importlib.metadata`, so its
  `.dist-info` is now copied into the bundle (`--copy-metadata pyimg4`).
- `device.info` no longer reports `connected: true` for a trusted device that
  has not been prepared yet. The UI used to show a green “Connected” card with
  an unavailable location channel and no Connect button; it now shows
  “Ready to connect” and the Connect button.
- `--self-test` now also imports the tunnel/wintun and pyimg4 paths, so CI
  catches these packaging regressions before a release.

## [1.0.1] - 2026-10-31

### Fixed

- **Installed builds could not connect to any iPhone.** The frozen sidecar
  excluded `pygments`, but `pymobiledevice3.service_connection` imports it, so
  every lockdown call failed with `ModuleNotFoundError: No module named
  'pygments'` (shown in Diagnostics as a trust/location-service error).
- Device cards and error notifications fall back to the model name or the
  redacted UDID when the iPhone has not completed the trust handshake yet, so
  messages no longer read “Could not connect to .”.

### Added

- **iOS 26 support.** Apple's 2026 release uses the same DVT/RSD path as iOS
  17.4+; the supported range is now iOS 16–26. Needs real-device verification.
- `paqestra-sidecar --self-test` imports the complete device stack; CI runs it
  against the frozen executable so missing runtime modules fail the build
  instead of failing on a user's phone.

## [1.0.0] - 2026-10-31

First public release. Windows 10/11 x64, iOS 16/17/18.

### Added

#### Brand & identity

- PAQESTRA wordmark and the signature **“Run with your own rhythm”** (shown in
  the sidebar, About page, window title and README).
- Original self-drawn SVG application icon (blue gradient badge, running-shoe
  silhouette, speed lines and pulse line) rasterised to ICO/PNG.

#### Application shell

- Electron + Vite + React 18 + TypeScript (strict) desktop application with a
  frameless custom title bar, single-instance lock, system tray (show / quit) and
  the `%LOCALAPPDATA%\PAQESTRA` data directory.
- Ant Design 5 based UI with light, dark and follow-system themes, English and
  Simplified Chinese localization, and keyboard-accessible focus states.
- First-run disclaimer modal (must be accepted; re-accepted when the text
  version changes) in both languages.

#### Device management

- Automatic and manual USB device discovery through the Python sidecar and
  `pymobiledevice3`; device cards show name, model, iOS version and connection
  type.
- Device connect with per-device status: trust, developer mode (required on
  iOS 16+), DDI, tunnel state and the selected location channel.
- Detection of Apple Mobile Device Service availability with install/repair
  guidance for classic iTunes.

#### Diagnostics

- Step-by-step report: sidecar → Apple Mobile Device Service/USB → trust →
  developer mode → DDI → RSD tunnel → location service → data directory, each
  with `ok`/`warn`/`error`/`skipped`, a reason and actionable advice.
- One-click copy and save of the redacted plain-text report (UDID shows only the
  last four characters).

#### Location simulation

- Single-point `Set` / `Clear`, from typed coordinates or a map click; the app
  restores the real location when clearing.
- Legacy channel for iOS 16 and below (`DtSimulateLocation`, requires a mounted
  Developer Disk Image) and DVT channel for iOS 17+ (`LocationSimulation`,
  requires an RSD tunnel; user-space tunnel without root on iOS 17.4+).
- Route simulation with a speed of 0.5–30 m/s, one-shot or loop playback,
  pause / resume / stop, configurable tick rate (1000 ms default, 200 ms
  minimum; the UI offers 200–5000 ms), live progress, traveled distance and ETA.
- Safety behaviour: stopping, device disconnection, sidecar crash and app exit
  all attempt a best-effort `clear`, and a dirty-state marker warns when a
  previous run may have left the device in a simulated location.

#### Map and routes

- Leaflet map workspace with OpenStreetMap tiles and permanently visible
  attribution; click to add points, drag to move, delete, undo/redo, clear.
- Route editor with an ordered point list, bulk pasted coordinates and import /
  export of JSON, GPX 1.1 and TXT (`lat,lng`) route files.
- WGS84 ↔ GCJ-02 ↔ BD-09 coordinate conversion in the renderer, unit tested;
  optional Amap/Tencent/custom tile providers use a user-supplied key.

#### Favorites, logs and settings

- Local favorites stored in the sidecar's SQLite database: locations from the
  Map page and routes from the Routes page.
- In-memory + rotating file logs with level filtering, clear and a zip export of
  the log bundle; UDIDs are redacted in logs and reports.
- Settings for language, theme, units, default speed, tick interval, map
  provider/key, update checks and the app data directory; persistent window
  bounds, minimize/close-to-tray and launch-at-login options.
- About page with version/build information, GPL license, third-party licenses,
  project links and the disclaimer.

#### Packaging and release

- `PAQESTRA-Setup-1.0.0.exe` (NSIS, per-user, no administrator required) and
  `PAQESTRA-1.0.0-portable.zip`.
- PyInstaller onedir Python sidecar bundled as an Electron extra resource.
- Reproducible icons generated from an original SVG (`npm run icons`), version
  synchronization (`npm run version:sync`) and SHA-256 checksums
  (`npm run sha256`).
- GitHub Actions CI (lint, typecheck, Vitest, pytest, build, packaging smoke)
  and a tag-driven release workflow that publishes the installer, portable zip
  and `sha256.txt`.

### Known limitations

- Windows only. macOS/Linux are not supported in 1.x.
- No code signing certificate: Windows SmartScreen may warn on first launch;
  verify the SHA-256 checksum.
- iOS 17.0–17.3 on Windows requires `tunneld` running as administrator with the
  additional driver; iOS 17.4+ uses the user-space tunnel by default.
- Apple Developer Disk Images are not distributed with PAQESTRA; they are
  obtained at runtime through public tooling.
- Wi-Fi (network) device discovery is not supported in 1.0; connect over USB.
- The compatibility matrix is maintained from real-device testing; see
  [README.md](README.md#compatibility). Items marked “needs real-device
  verification” have not been validated by the maintainers on that exact
  configuration.

[Unreleased]: https://github.com/paqestra/paqestra/compare/v1.0.5...HEAD
[1.0.5]: https://github.com/paqestra/paqestra/releases/tag/v1.0.5
[1.0.4]: https://github.com/paqestra/paqestra/releases/tag/v1.0.4
[1.0.3]: https://github.com/paqestra/paqestra/releases/tag/v1.0.3
[1.0.2]: https://github.com/paqestra/paqestra/releases/tag/v1.0.2
[1.0.1]: https://github.com/paqestra/paqestra/releases/tag/v1.0.1
[1.0.0]: https://github.com/paqestra/paqestra/releases/tag/v1.0.0
