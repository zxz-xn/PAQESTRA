# PAQESTRA sidecar

Python sidecar for [PAQESTRA](../README.md): a stdio **JSON-RPC 2.0** service that owns
everything that talks to iOS devices. The Electron main process spawns it with
`child_process.spawn` and talks to it over `stdin`/`stdout` only — **no local TCP port is
ever opened**.

The wire contract is specified in [`docs/RPC.md`](../docs/RPC.md); the TypeScript mirror is
[`app/src/shared/rpc.ts`](../app/src/shared/rpc.ts) and the Python mirror lives in
`paqestra_sidecar/models.py` + `paqestra_sidecar/errors.py`.

## Responsibilities

| Module | Responsibility |
|---|---|
| `__main__.py` | stdio JSON-RPC lifecycle, stdin reader thread, signals/EOF/atexit, data-dir resolution |
| `rpc.py` | line framing (8 MiB limit), envelope validation, dispatch, error mapping, service methods |
| `errors.py` | the closed set of application error codes and `AppErrorPayload`, UDID redaction |
| `models.py` | domain models and strict parameter/settings schema validation |
| `devices.py` | usbmux polling (1.5 s diff events), lockdown queries, Developer Mode, DDI mount, RSD tunnels, channel lifecycle |
| `location.py` | iOS ≤16 `com.apple.dt.simulatelocation` frames and iOS 17+ DVT `LocationSimulation` |
| `route_engine.py` | haversine geometry, great-circle arc-length interpolation, monotonic-clock simulation state machine |
| `diagnostics.py` | nine fixed checks and the redacted plain-text report |
| `storage.py` | SQLite (`settings`, `favorites`) and the `state.json` crash marker |
| `logging_setup.py` | redacting logger, ring buffer, rotating file, `log` events |

## Requirements

* Python **3.10+** (3.12 is the packaged/CI runtime; the local dev venv may be newer).
* [`pymobiledevice3==11.49.0`](https://pypi.org/project/pymobiledevice3/) — pinned in
  `pyproject.toml`.
* On Windows, device discovery needs **Apple Mobile Device Service** (shipped with the
  classic iTunes installer; the Microsoft Store "Apple Devices" app does not provide Wi-Fi
  discovery). The DDI and tunnels additionally need network access for the initial download
  and pairing/trust with the iPhone.

## Run (development)

```powershell
# from sidecar/
.\.venv\Scripts\python.exe -m paqestra_sidecar --rpc --log-level info
# optional explicit data directory (defaults below in order):
.\.venv\Scripts\python.exe -m paqestra_sidecar --rpc --data-dir "$env:LOCALAPPDATA\PAQESTRA"
```

The first frame written is the `sidecar.ready` notification. The process exits cleanly on
stdin EOF, `SIGINT`, `SIGTERM` or `SIGBREAK`, best-effort clearing an active simulated
location first.

Data directory resolution: `--data-dir` → `PAQESTRA_DATA_DIR` → `%LOCALAPPDATA%\PAQESTRA`.

```
<PAQESTRA data dir>/
  paqestra.db            SQLite: settings key/value + favorites
  state.json             simulation crash marker (active/acknowledged/session/udid)
  logs/sidecar.log       rotating log (2 MiB × 3)
  ddi/xcode/...          classic Developer Disk Image cache (iOS ≤ 16)
  ddi/personalized/...   personalized Developer Disk Image cache (iOS 17/18)
```

Developer Disk Images are downloaded on demand and cached under the data directory; they
are never shipped with PAQESTRA (`pymobiledevice3` keeps its own pairing records in
`%USERPROFILE%\.pymobiledevice3`).

## Device support

| iOS | Location mechanism | Requirements |
|---|---|---|
| 16 | `DtSimulateLocation` (`com.apple.dt.simulatelocation`) | trusted, Developer Mode, DDI mounted |
| 17.0–17.3 | DVT `LocationSimulation` over RSD | trusted, Developer Mode, **Windows: tunneld running as administrator** (`E_TUNNEL_NOT_SUPPORTED` otherwise) |
| 17.4+, 18 | DVT `LocationSimulation` over a no-root userspace RSD tunnel | trusted, Developer Mode |

Other iOS majors return `E_IOS_UNSUPPORTED`. PAQESTRA never tries to elevate itself.

## Tests and lint

```powershell
cd sidecar
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\ruff.exe check paqestra_sidecar tests build.py
.\.venv\Scripts\ruff.exe format --check paqestra_sidecar tests build.py
```

Tests use in-memory fake device backends and fake location transports; **no iPhone or
Apple service is required** to run them.

## Build the executable

```powershell
cd sidecar
.\.venv\Scripts\python.exe build.py            # onedir build
.\.venv\Scripts\python.exe build.py --clean    # wipe previous artifacts first
.\.venv\Scripts\python.exe build.py --skip-existing
```

The output is `sidecar/dist/paqestra-sidecar/paqestra-sidecar.exe` (PyInstaller onedir,
bundling all `pymobiledevice3` data with `--collect-all`). The build requires
`pyinstaller` to be installed in the same environment.

## License

GPL-3.0-or-later. See [`../LICENSE`](../LICENSE).
