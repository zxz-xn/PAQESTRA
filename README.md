# PAQESTRA

> Run with your own rhythm.

Move an iPhone's location from your Windows PC: click the map, or draw a route and let the phone walk it at a chosen speed.

**Made for** students and developers testing location features — running apps, check-in apps, map apps — without walking around campus with a phone in hand.

> 中文说明：[README.zh-CN.md](README.zh-CN.md)

---

## 1. Get it running (3 steps)

### Download

From [Releases](https://github.com/paqestra/paqestra/releases):

- **Installer (recommended)**: `PAQESTRA-Setup-x.y.z.exe` — double click, no admin rights needed.
- **Portable**: `PAQESTRA-x.y.z-portable.zip` — unzip and run `PAQESTRA.exe`.

> The build is not code signed, so Windows SmartScreen may show
> “Windows protected your PC”. Click **More info → Run anyway** if you trust the
> download source.

### Prepare your PC and phone

- Install **classic iTunes** once (it provides the USB driver). The Microsoft
  Store “Apple Devices” app does not expose the required service.
- Connect the iPhone with a USB cable, unlock it, tap **Trust** and enter the passcode.

### Open the app

Accept the first-run notice, open **Devices**, wait until **Trust** and
**Developer Mode** both go green, then click **Connect**.

Developer Mode is required (iOS 17.4+). The toggle is hidden by default — any
developer tool that talks to the device once reveals it. Then:
Settings → Privacy & Security → Developer Mode → on → restart → confirm.

> Full step-by-step guide (Chinese, with screenshots and issue templates):
> [docs/GETTING-STARTED.zh-CN.md](docs/GETTING-STARTED.zh-CN.md)

---

## 2. Using it

### Single location

1. Open **Map**.
2. Type coordinates or click on the map.
3. Click **Set location**.
4. Click **Clear location** to restore the real position.

### Route simulation

1. Open **Map**, click the location you want to simulate (or paste `lat,lng` lines).
2. Open **Routes** and click **Save to favorites**.
3. Open **Simulator**, pick the route, and set the speed (0.5–30 m/s) **before**
   starting — it cannot be changed mid-run. Keep **interval** at its default.
   Turn on **loop** for closed routes you want to repeat.
4. Pause / resume / stop.

**When you are done: stop the simulation → click Disconnect on Devices → then
unplug the cable.** Unplugging first can leave the phone stuck at a fake
location; if that happens, reconnect and use **Clear location**, or reboot the
phone.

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
- Supported target: iOS 17.4 or later. Verified on iOS 26. Real-device results
  are listed in the release notes.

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
