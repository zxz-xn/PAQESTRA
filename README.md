# PAQESTRA

> Run with your own rhythm.

Move an Apple device's location from your Windows PC (iPhone tested): click the map, or draw a route and let the phone walk it at a chosen speed.

**Platform:** Apple devices only (iPhone tested; iPad may work but is unverified) · iOS 16–26 · **Windows 10/11 x64** — the only host platform this project has been tested on. Android, macOS and Linux are not supported.

**Made for** students and developers testing location features — running apps, check-in apps, map apps — without walking around campus with a phone in hand.

![PAQESTRA 演示：设备连接、路线编辑与位置模拟](./assets/paqestra-demo.gif)

> 中文说明：[README.zh-CN.md](README.zh-CN.md)

---

## 1. Get it running (3 steps)

### Download

From [Releases](https://github.com/zxz-xn/PAQESTRA/releases):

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

Developer Mode is required (iOS 16+). The toggle is hidden by default — any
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

## 4. Safety, scope & disclaimer

- **Apple devices only.** iPhone is tested; iPad may work but is unverified.
  Supported system range is iOS 16–26. Android and older/newer iOS versions are
  not supported.
- **Windows only, and only tested on Windows.** Development and testing happened
  on Windows 10/11 x64; macOS and Linux are untested and unsupported.
- Real-device verification is limited to **iPhone 15 Pro Max (iOS 26.6.2)** and
  **iPhone 16 Pro Max (iOS 26.2.1)**. Other models and versions are unverified.
- Intended for **your own apps** or devices you are **explicitly authorized** to
  test. Simulated results do not represent real presence, movement or radio
  conditions, and must not be used as proof of attendance, check-in or athletic
  performance.
- **No fraud, cheating or paid “running errand” use.** Fake check-ins, exam
  cheating, fabricated fitness data and impersonating someone's location are not
  supported or authorized.
- Developer Mode, Developer Disk Images, RSD tunnels and USB debugging are
  system-level interfaces and may affect device stability or data safety. Back up
  important data, use only devices you may operate, and finish with **stop →
  clear location → disconnect → unplug**.
- No accounts, no telemetry, no paid tiers. Only map tiles and the optional
  GitHub update check use the network. Keep map attribution visible.
- Unofficial project, not affiliated with Apple. GPL-3.0-or-later.

Read the full [DISCLAIMER.md](DISCLAIMER.md) before using it. You are responsible
for complying with your school, employer, platform terms and local law.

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
