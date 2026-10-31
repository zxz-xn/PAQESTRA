# Development

Everything needed to build, run, test and package PAQESTRA on Windows.

- Target platform: **Windows 10/11 x64** (the only supported host for 1.x).
- Architecture: see [ARCHITECTURE.md](ARCHITECTURE.md).
- RPC contract: see [RPC.md](RPC.md).

## 1. Prerequisites

| Tool | Version | Why |
| --- | --- | --- |
| Node.js | **>= 20.19** (CI uses 22) | Electron/Vite tooling |
| npm | bundled with Node | dependency management |
| Python | **3.12 recommended**; source supports >= 3.10 (CI/release: 3.12) | the sidecar |
| Git | recent | source checkout |
| Classic iTunes | latest from apple.com | provides **Apple Mobile Device Service** for USB discovery; the Microsoft Store "Apple Devices" app is not sufficient |
| iPhone + USB cable | iOS 16 / 17 / 18 | real-device testing |
| `tunneld` (optional) | current release | only for iOS 17.0–17.3 tunnels on Windows (must run as administrator with its driver) |

Python 3.12 is what CI and the release build use; 3.13/3.14 may work locally but
are not what we test, and `pymobiledevice3==11.49.0` is only pinned, not patched.

## 2. First-time setup

From the repository root:

```powershell
npm run setup
```

`scripts/setup.mjs` verifies the Node/Python versions, creates
`sidecar/.venv` (if missing), installs `./sidecar[dev]` into it, installs the app
dependencies (`npm ci` when `app/package-lock.json` exists, `npm install`
otherwise) and prints a summary. It does **not** install iTunes or drivers.

Manual equivalent:

```powershell
python -m venv sidecar/.venv
sidecar\.venv\Scripts\python.exe -m pip install --upgrade pip
sidecar\.venv\Scripts\python.exe -m pip install "./sidecar[dev]"
npm --prefix app ci
```

`./sidecar[dev]` installs the runtime dependency `pymobiledevice3==11.49.0` plus
the dev tools `pytest>=8`, `ruff>=0.6` and `pyinstaller>=6.22`.

## 3. Repository layout

```
.
├─ app/                         Electron + React application
│  ├─ src/main/                 window, tray, prefs, logger, sidecar client,
│  │                            IPC, validation, update check
│  ├─ src/preload/              contextBridge API (the only renderer capability)
│  ├─ src/renderer/             React pages/components/hooks/stores/i18n/theme
│  ├─ src/shared/               types, RPC contract, errors, IPC channels
│  ├─ e2e/                      Playwright end-to-end tests (mock sidecar) and
│  │                            screenshot capture
│  ├─ electron-builder.yml      installer / portable config
│  └─ electron.vite.config.ts   main/preload/renderer build + CSP
├─ sidecar/
│  ├─ paqestra_sidecar/         JSON-RPC service, device layer, route engine,
│  │                            diagnostics, storage
│  ├─ tests/                    pytest suite
│  ├─ build.py                  PyInstaller onedir build script
│  └─ pyproject.toml            deps, ruff, pytest config
├─ build/                       icon source + installer customisation
├─ scripts/                     setup/build/icons/version/checksum helpers
├─ docs/                        RPC spec, architecture, dev, release, screenshots
└─ package.json                 root command entry points
```

## 4. Commands

Run from the repository root.

| Command | Description |
| --- | --- |
| `npm run setup` | First-time bootstrap (app deps + `sidecar/.venv`) |
| `npm run dev` | Electron + Vite dev server (HMR for the renderer) |
| `npm run build:sidecar` | `python sidecar/build.py --clean` → `sidecar/dist/paqestra-sidecar/` |
| `npm run build:app` | `electron-vite build` → `app/out/{main,preload,renderer}` |
| `npm run build` | sidecar build + app build |
| `npm run dist` | build everything, then electron-builder: NSIS Setup + portable zip |
| `npm run lint` | ESLint (`--max-warnings 0`) |
| `npm run format:check` | Prettier check |
| `npm run typecheck` | `tsc --noEmit` on the node and web projects |
| `npm run test` | Vitest unit tests |
| `npm run test:sidecar` | pytest |
| `npm run test:e2e` | Playwright end-to-end tests (mock sidecar) |
| `npm run check` | lint + typecheck + tests (vitest) + sidecar tests |
| `npm run icons` | regenerate `build/icon.ico` / `build/icon.png` |
| `npm run version:sync` | propagate the root version to app + sidecar |
| `npm run sha256` | write `sha256.txt` for release artifacts |

Direct Python equivalents (inside `sidecar/`):

```powershell
cd sidecar
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
```

## 5. Running the app in development

```powershell
npm run dev
```

This starts `electron-vite dev` in `app/`. The main process launches the sidecar
with `python -m paqestra_sidecar` (development mode). If your global Python does
not have the sidecar dependencies, point the app at the venv before launching:

```powershell
$env:PAQESTRA_PYTHON = "D:\PAQESTRA\sidecar\.venv\Scripts\python.exe"
npm run dev
```

Useful environment variables:

| Variable | Effect |
| --- | --- |
| `PAQESTRA_PYTHON` | Interpreter used in development and by the build scripts; `python` by default, the `sidecar/.venv` interpreter is preferred automatically by `npm run build`/`check` |
| `PAQESTRA_SIDECAR_PATH` | Override the sidecar executable (validated to be a regular file) |
| `PAQESTRA_COMMIT` | Commit hash shown on the About page |
| `PAQESTRA_SKIP_SIDECAR_BUILD=1` | Reuse an existing `sidecar/dist/paqestra-sidecar/` payload during `npm run build` |
| `PAQESTRA_REPO_ROOT` | Overrides the repository root for the Node helper scripts (defaults to the current directory) |
| `ELECTRON_RENDERER_URL` | Set by electron-vite; the renderer dev server URL |

Dev logs go to `%LOCALAPPDATA%\PAQESTRA\logs\` and to the Logs page. The
renderer devtools are enabled only when the app is not packaged.

## 6. Debugging the sidecar directly

The sidecar is a plain stdio service, so you can drive it by hand without
Electron:

```powershell
cd sidecar
.\.venv\Scripts\python.exe -m paqestra_sidecar --rpc --data-dir "$env:TEMP\paqestra-debug" --log-level debug
```

It prints one JSON object per line to stdout. The first line is the ready
notification:

```json
{"jsonrpc":"2.0","method":"sidecar.ready","params":{"version":"1.0.0","protocolVersion":1}}
```

Paste requests into the console (one line each, then Enter) and read the
response on the next line:

```json
{"jsonrpc":"2.0","id":1,"method":"app.ping"}
{"jsonrpc":"2.0","id":2,"method":"app.version"}
{"jsonrpc":"2.0","id":3,"method":"device.list"}
{"jsonrpc":"2.0","id":4,"method":"device.info","params":{"udid":"<your-udid>"}}
{"jsonrpc":"2.0","id":5,"method":"location.set","params":{"lat":37.3349,"lng":-122.0090}}
{"jsonrpc":"2.0","id":6,"method":"location.clear"}
```

Notes:

- Notifications (no `id`) are emitted asynchronously, e.g. `sim.progress` while a
  simulation runs; they interleave with responses.
- Send `sim.status` / `sim.stop` to inspect and stop a session. A stdin EOF
  makes the sidecar clear the location best-effort and exit.
- For a packaged build, run `sidecar\dist\paqestra-sidecar\paqestra-sidecar.exe`
  with the same flags.
- Logs are written to the chosen `--data-dir`; use a scratch directory so you do
  not pollute your real settings.
- The sidecar resolves its data directory in this order: `--data-dir` →
  `PAQESTRA_DATA_DIR` → `%LOCALAPPDATA%\PAQESTRA`. The Electron main process
  always passes `--data-dir`.
- The pytest suite uses fake device backends and fake location transports, so
  `pytest -q` passes without an iPhone, iTunes or any Apple service.

## 7. Building and packaging

```powershell
npm run build          # sidecar + app bundles
npm run dist           # + installer and portable zip
```

Expected artifacts:

| Artifact | Path |
| --- | --- |
| Sidecar onedir | `sidecar/dist/paqestra-sidecar/paqestra-sidecar.exe` |
| App bundles | `app/out/main`, `app/out/preload`, `app/out/renderer` |
| Installer | `app/dist/PAQESTRA-Setup-1.0.0.exe` (NSIS, per-user, no admin) |
| Portable zip | `app/dist/PAQESTRA-1.0.0-portable.zip` |
| Checksums | `app/dist/sha256.txt` |

`electron-builder.yml` packages `app/out/**` into `app.asar` and copies
`sidecar/dist/paqestra-sidecar` to `resources/sidecar`. The NSIS installer is
per-user (`perMachine: false`), lets the user choose the install directory and
asks on uninstall whether to keep `%LOCALAPPDATA%\PAQESTRA` (favorites, routes,
settings and logs).

The app is **not code signed** for 1.0; SmartScreen may warn. See
[RELEASE.md](RELEASE.md) for the checksum instructions given to users.

### Network mirrors (mainland China / restricted networks)

`electron-builder` re-downloads the Electron distribution zip and its NSIS/7-Zip
tools from GitHub, which is unreachable on some networks. Set these environment
variables for a local build (CI runners do not need them):

```powershell
$env:ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'
$env:ELECTRON_CUSTOM_DIR = '{{ version }}'
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run dist
```

PyPI and npm can use their own mirrors (`UV_DEFAULT_INDEX`, `npm config set
registry`); the sidecar build itself uses the interpreter of
`sidecar/.venv`.

### PyInstaller notes

- `sidecar/build.py` uses PyInstaller (dev extra: `>= 6.22`; CI installs the
  current 6.22.x) onedir with `--collect-all pymobiledevice3`.
- The frozen bundle needs more than Python modules: `--collect-all pytun_pmd3`
  ships `wintun.dll` used by the userspace RSD tunnel, and `--copy-metadata
  pyimg4` keeps the `.dist-info` that `pyimg4` reads through
  `importlib.metadata`. Missing either one breaks Connect on a real device.
- Heavy optional modules that PAQESTRA never imports (`av`, `matplotlib`,
  `pandas`, `tkinter`, Qt bindings, …) are excluded with `--exclude-module`.
  Keep this list conservative: `pymobiledevice3.service_connection` imports
  `pygments`, so excluding it breaks every device connection. CI validates the
  frozen executable with `--version`, `--self-test` (imports the whole device
  stack, wintun and pyimg4) and an RPC smoke test.
- PyInstaller is a **build-time tool only**; its GPL-2.0-with-exception
  bootloader license does not change the GPL-3.0-or-later license of PAQESTRA.
  See [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md).
- Build output is intentionally not committed (`.gitignore` ignores
  `sidecar/build/`, `sidecar/dist/`, `app/out/`, `app/dist/`).

## 8. Icons

```powershell
npm run icons
```

`scripts/gen-icons.mjs` rasterises the original SVG at `app/build/icon.svg`
using `sharp` + `png-to-ico` (both app devDependencies) and writes:

| File | Size |
| --- | --- |
| `app/build/icon.ico` | multi-size 16/24/32/48/64/128/256 |
| `app/build/icon.png` | 512×512 (window, tray, README, docs) |
| `app/build/icon-256.png` | 256×256 |

All generated files are checked in so a clean checkout can package without
running the script. Regenerate them whenever the SVG changes. Design rules and
provenance are in [brand/README.md](brand/README.md).

## 9. Version synchronization

The single source of truth for the version is the root `package.json`
(`version`). After changing it, run:

```powershell
npm run version:sync
```

This updates `app/package.json`, `sidecar/pyproject.toml` and
`paqestra_sidecar.__version__`. To verify without writing:

```powershell
node scripts/sync-version.mjs --check
```

The release workflow runs the check and fails when the versions diverge.

## 10. Tests and CI parity

Run the same checks as CI before pushing:

```powershell
npm run check
npm --prefix app run build
npm run build:sidecar
```

What runs where:

| Suite | Command | Notes |
| --- | --- | --- |
| Renderer/shared unit | `npm run test` | Vitest, jsdom; route formats, coordinate conversion, pure helpers |
| Sidecar unit | `npm run test:sidecar` | pytest; geometry, engine state machine, validation, RPC dispatch |
| End-to-end | `npm run test:e2e` | Playwright with a mock sidecar; used for screenshots too |
| Static checks | `npm run lint`, `npm run typecheck`, `npm run format:check` | zero warnings |

Tests that need hardware are **not** in CI; they must be run manually before a
release (see below).

## 11. Real-device test checklist (before a release)

Mark each row with the exact result; do not write "verified" without testing.
Anything not tested stays **needs real-device verification** in the docs.

### iOS 16 device (legacy channel)

- [ ] Connect over USB; Apple Mobile Device Service running; device listed with
      correct name/model/iOS.
- [ ] Device is shown as trusted (unlock + Trust).
- [ ] Developer mode is enabled (required on iOS 16+).
- [ ] DDI mount succeeds; diagnostics `ddi` is `ok`.
- [ ] `location.set` with a known coordinate moves the device location (check in
      Apple Maps).
- [ ] `location.clear` restores the real location.
- [ ] Route of ~1 km at 5 m/s: progress/ETA within 2 %, pause/resume works, stop
      clears once.
- [ ] Unplug the cable during a run: simulation stops, error shown, device
      returns to the real location.
- [ ] Quit the app during a run: next launch shows the dirty-state banner and the
      restore action works.
- [ ] Disconnect/reconnect and re-run a simulation without restarting the app.

### iOS 17/18 device (DVT channel)

- [ ] Developer mode is enabled on the device; diagnostics `developer_mode` is
      `ok`.
- [ ] RSD tunnel comes up (`tunnel.status` → `up`) and `location_service` is
      `ok`.
- [ ] `location.set` / `location.clear` work.
- [ ] Route simulation works, stop restores the real location.
- [ ] Unplug during a run: simulation stops cleanly with a clear error.
- [ ] Quit during a run and relaunch: dirty-state recovery works.
- [ ] On iOS 17.0–17.3 with tunneld not running: the app shows
      `E_TUNNEL_NOT_SUPPORTED` and the admin/tunneld guidance.

### Environment scenarios

- [ ] Clean machine without iTunes: diagnostics points at Apple Mobile Device
      Service and the README install link.
- [ ] No device connected: device list is empty with a helpful hint, no crash.
- [ ] Data directory not writable: `E_IO`/`E_DB` surfaces with the data-directory
      advice.
- [ ] Installer on a non-admin user account: installs per-user, starts, no UAC
      prompt.
- [ ] Portable zip extracted to a writable folder: starts, sidecar works.

## 12. Troubleshooting

See [TROUBLESHOOTING.md](TROUBLESHOOTING.md) for error codes and fixes.
