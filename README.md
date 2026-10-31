# PAQESTRA

> Run with your own rhythm.

Move an iPhone's location from your Windows PC: click the map, or draw a route and let the phone walk it at a chosen speed.

**Made for** students and developers testing location features — running apps, check-in apps, map apps — without walking around campus with a phone in hand.

> 中文说明：[README.zh-CN.md](README.zh-CN.md)

---

## 1. Get it running (3 steps)

### Download

From [Releases](https://github.com/paqestra/paqestra/releases):

- **Installer (recommended)**: `PAQESTRA-Setup-1.0.0.exe` — double click, no admin rights needed.
- **Portable**: `PAQESTRA-1.0.0-portable.zip` — unzip and run `PAQESTRA.exe`.

> The build is not code signed, so Windows SmartScreen may show
> “Windows protected your PC”. Click **More info → Run anyway** if you trust the
> download source.

### Prepare your PC and phone

- Install **classic iTunes** once (it provides the USB driver). The Microsoft
  Store “Apple Devices” app does not expose the required service.
- Connect the iPhone with a USB cable, unlock it, tap **Trust** and enter the passcode.

### Open the app

Accept the first-run notice, open **Devices**, click **Connect** on the device
card. The status becomes `Connected · Ready`.

On iOS 17+ enable **Developer Mode** on the phone first:
Settings → Privacy & Security → Developer Mode → on → restart.
(iOS 16 does not need it; the app downloads a developer disk image on demand.)

---

## 2. Using it

### Single location

1. Open **Map**.
2. Type coordinates or click on the map.
3. Click **Set location**.
4. Click **Clear location** to restore the real position.

### Route simulation

1. Open **Routes**.
2. Click points on the map, or paste coordinates (one `lat,lng` per line).
3. Open **Simulator**, pick the route, set the speed (0.5–30 m/s) and start.
4. Pause / resume / stop — **stopping restores the real location automatically**.

Other pages: **Devices** (connection state), **Diagnostics** (tell you which step
fails), **Logs**, **Settings**, plus saved **favorites**.

---

## 3. FAQ

**Device list is empty** — check classic iTunes is installed, Apple Mobile Device
Service is running, try another cable/port, unlock and trust the phone, then open
**Diagnostics**.

**Connection error / stuck** — run Diagnostics and follow the red item. The usual
causes are missing trust, developer mode disabled, or iOS 17.0–17.3 requiring
`tunneld`.

**Antivirus warning** — the build is unsigned, so false positives are possible.
Add an exclusion, or build it yourself (see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)).

**Uninstall** — the installer asks whether to keep `%LOCALAPPDATA%\PAQESTRA`
(favorites, settings, logs).

---

## 4. Notes

- Unofficial open-source project; not affiliated with Apple. Only use it on a
  phone you own or are authorized to test.
- Don't use it for cheating, paid “running errand” services or faking records —
  that's on you, not the project.
- No accounts, no telemetry, no paid tiers. Only map tiles and the optional
  GitHub update check use the network.
- Tested target range: iOS 16 / 17 / 18. Real-device results are listed in the
  release notes.

See [DISCLAIMER.md](DISCLAIMER.md) and [LICENSE](LICENSE) (GPL-3.0-or-later).

---

## 5. For developers

```powershell
npm run setup    # install dependencies (Node 20.19+ / Python 3.12)
npm run dev      # development mode
npm run build    # build
npm run dist     # installer + portable zip
```

Architecture and protocol: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md),
[docs/RPC.md](docs/RPC.md).

## Screenshots

| Devices | Map |
| --- | --- |
| ![Devices](docs/screenshots/devices.png) | ![Map](docs/screenshots/map.png) |

| Routes | Simulator |
| --- | --- |
| ![Routes](docs/screenshots/routes.png) | ![Simulator](docs/screenshots/simulator.png) |
