# Troubleshooting

Start with the in-app **Diagnostics** page: it checks every link in the chain
(`sidecar → Apple Mobile Device Service → USB → trust → developer mode → DDI →
tunnel → location service → data directory`) and gives a fix for each item.
Copy the report (UDIDs are redacted) when asking for help.

## Quick triage table

| Symptom | Likely code | Fix |
| --- | --- | --- |
| No devices at all; diagnostics `service` is red | `E_SERVICE_UNAVAILABLE` | Install classic iTunes from apple.com (not the Microsoft Store app), make sure **Apple Mobile Device Service** is running (`services.msc`), then reconnect |
| Device shows in Windows but not in PAQESTRA | `E_DEVICE_NOT_FOUND` | Use a data-capable cable, unlock the phone, try another USB port; avoid USB hubs; refresh the device list |
| Device asks "Trust This Computer?" and nothing happens | `E_DEVICE_NOT_TRUSTED` | Unlock the iPhone, tap **Trust**, enter the passcode; if it still fails, reset Location & Privacy settings and reconnect |
| Any supported iOS (16+): everything connects but location does not change | `E_DEVELOPER_MODE_DISABLED` | Settings → Privacy & Security → Developer Mode → on → restart the device; reconnect |
| iOS 16: location channel unavailable | `E_DDI_UNAVAILABLE` | Connect to the internet so the DDI can be fetched; retry. Corporate proxy/firewall may block the download |
| DDI download succeeded but mount fails | `E_DDI_MOUNT_FAILED` | Restart the iPhone, reconnect, retry; update iTunes |
| iOS 17.0–17.3: tunnel cannot start | `E_TUNNEL_NOT_SUPPORTED` | Run `tunneld` as administrator (with its driver) or update the device to iOS 17.4+; restart PAQESTRA after tunneld is up |
| iOS 17+: tunnel fails even on 17.4+ | `E_TUNNEL_FAILED` | Reconnect USB, check the diagnostics tunnel item, retry; reboot the device if it persists |
| Tunnel is up but set/clear fails | `E_LOCATION_SERVICE_UNAVAILABLE` | Check developer mode, restart the device, try the connection again |
| "Simulation is already running" | `E_SIM_ALREADY_RUNNING` | Stop the current session first (stop clears the simulated location) |
| Pause/resume fails | `E_SIM_NOT_RUNNING` | Start a route simulation first; the state machine needs `running`/`paused` |
| Route rejected | `E_INVALID_ROUTE` | 2–10 000 points, coordinates in range, consecutive points > 0.5 m apart, speed 0.5–30 m/s, tick 200–60 000 ms |
| Request rejected as invalid | `E_INVALID_PARAMS` | A value or field failed validation; correct the input or update PAQESTRA if the app itself sent it |
| Device unplugged during a run | `E_DEVICE_DISCONNECTED` | The simulation stopped; reconnect and start again. The device should return to its real location (best effort) |
| Cannot import/export a file | `E_IO` | Use the Import/Export buttons (the app only touches files you picked), file ≤ 10 MiB, UTF-8 JSON/GPX/TXT |
| Favorites do not save | `E_DB` | Check free disk space and permissions on `%LOCALAPPDATA%\PAQESTRA`; restart PAQESTRA |
| "Background service is not ready" / crash loop | `E_SIDECAR_UNAVAILABLE`, `E_SIDECAR_CRASHED` | Restart PAQESTRA; if from source, run `npm run setup`; export the log bundle |
| iOS version outside 16–26 | `E_IOS_UNSUPPORTED` | PAQESTRA supports iOS 16 through 26 (iOS 26 uses the same DVT/RSD path as 17.4+); use a supported device |
| Operation timed out | `E_TIMEOUT` | Usually a slow DDI/tunnel step: check USB connection, retry; device methods have a 240 s limit |
| Operation cancelled | `E_CANCELLED` | Retry the operation |
| Update check failed | `E_UPDATE_CHECK_FAILED` | Offline or GitHub unreachable; PAQESTRA works offline, update manually from the releases page |
| Anything else | `E_INTERNAL` | Export the log bundle and open an issue with the diagnostics report |

Full code list and hints: `app/src/shared/errors.ts` (TypeScript) and
`sidecar/paqestra_sidecar/errors.py` (Python).

## 1. "Apple Mobile Device Service is not available"

- Install **classic iTunes** from <https://www.apple.com/itunes/>. The Microsoft
  Store "Apple Devices" app does not provide the service PAQESTRA uses for USB
  discovery.
- Open `services.msc`, find **Apple Mobile Device Service**, start it and set it
  to Automatic, then reconnect the phone.
- A corporate machine may block the service or its driver; contact IT.
- If it used to work: reinstall iTunes (repair), reboot, retry.

## 2. Device is not detected

- Unlock the phone and keep it unlocked while connecting.
- Use an Apple or MFI cable that supports data (some charge-only cables do not).
- Try a different USB-A/C port, avoid hubs/docks.
- Windows noise: unplug, wait 5 s, replug; check Device Manager for a warning
  triangle on the Apple Mobile Device USB driver.
- Remove stale pairing: on the phone, Settings → General → Transfer or Reset
  iPhone → Reset → **Reset Location & Privacy**, then reconnect and trust again.

## 3. Developer mode (iOS 16+)

- Settings → Privacy & Security → **Developer Mode** → On → restart → confirm.
- If the menu entry is missing, connect the device to a Mac/Xcode or to a
  computer running the Apple developer tools once so the toggle is revealed, then
  reboot.
- Developer mode is required on iOS 16+ (both the legacy DDI path and the DVT
  path); without it you get `E_DEVELOPER_MODE_DISABLED`, not a tunnel error.

## 4. Developer Disk Image (iOS 16 and below)

- The DDI is fetched at runtime through pymobiledevice3 and cached under
  `%LOCALAPPDATA%\PAQESTRA\ddi\`; it is **not** bundled with the installer.
  iOS 16 uses the classic Xcode DDI path
  (`ddi\xcode\…\iPhoneOS.platform\DeviceSupport\<iOS>\DeveloperDiskImage.dmg`);
  iOS 17/18 use the personalized image cache (`ddi\personalized\`).
- The first mount needs internet. Proxy, VPN or firewall rules may block it.
- If the automatic path keeps failing, check the diagnostics `ddi` item for the
  resolved path and error, then retry after a reboot.
- Do not download DDIs from random sites; use the official channels the library
  uses.

## 5. RSD tunnel (iOS 17+)

- **iOS 17.4+**: PAQESTRA uses a user-space tunnel; no administrator rights and
  no extra driver are needed. If it fails, reconnect USB and retry.
- **iOS 17.0–17.3 on Windows**: a user-space tunnel is not available. Install and
  run `tunneld` as administrator (it needs its network driver), keep it running,
  then reconnect in PAQESTRA. Without it PAQESTRA reports
  `E_TUNNEL_NOT_SUPPORTED` and explains the options.
- Antivirus/EDR software may block the tunnel's virtual interface; allow
  `paqestra-sidecar.exe` and `tunneld.exe`.
- A stale tunnel from a previous run can block a new one: restart PAQESTRA (and
  tunneld), then reconnect the device.

## 6. Simulation misbehaves

- **Position jumps back**: another location source on the phone (another
  developer tool, a mock-location app) may be overriding the simulation; stop it.
- **Stop does not restore the real location**: the tunnel may have died. Click
  **Clear** again after reconnecting; if the app crashed, the dirty-state banner
  on next launch offers a restore action.
- **ETA looks wrong**: ETA uses the remaining route distance at the current
  speed; a paused session freezes the clock. Check for the route being much
  longer than expected (see the route distance in the editor).
- **Route with a huge segment** (> 50 km) is allowed but produces a warning —
  the position moves very fast between those points.
- **Loop mode**: progress/remaining describe the current lap; total distance
  keeps increasing.

## 7. The app window is blank or the UI is unstyled

- A strict CSP blocks third-party images; only map tile hosts are allowed. If you
  added a custom tile provider with an unexpected host, check the developer tools
  console (dev builds only) and use a supported provider.
- Update your GPU driver or start with `--disable-gpu` for diagnosis only.
- If the renderer crashed, the main process logs the reason; restart PAQESTRA.

## 8. Where logs and data live

| Item | Location |
| --- | --- |
| Data directory | `%LOCALAPPDATA%\PAQESTRA` |
| App logs | `%LOCALAPPDATA%\PAQESTRA\logs\paqestra-YYYY-MM-DD*.log` |
| Sidecar logs | `%LOCALAPPDATA%\PAQESTRA\logs\sidecar.log` (+ `.1`–`.3`, 2 MiB each) |
| Log bundle export | Logs page → Export (zip; UDIDs redacted) |
| Preferences | `%LOCALAPPDATA%\PAQESTRA\preferences.json` |
| Favorites / settings | `%LOCALAPPDATA%\PAQESTRA\paqestra.db` (SQLite) |
| Simulation crash marker | `%LOCALAPPDATA%\PAQESTRA\state.json` |
| DDI cache (iOS ≤16) | `%LOCALAPPDATA%\PAQESTRA\ddi\xcode\…\DeveloperDiskImage.dmg` |
| Personalized image (iOS 17/18) | `%LOCALAPPDATA%\PAQESTRA\ddi\personalized\` |
| pymobiledevice3 pairing records | `%USERPROFILE%\.pymobiledevice3` |

Export the log bundle from the Logs page before opening an issue. Review it: file
paths and map API keys are not redacted, only device identifiers are.

## 9. Collecting a useful bug report

Include:

1. PAQESTRA version (About page) and Windows version.
2. iPhone model and exact iOS version.
3. Connection type (USB; Wi-Fi is not supported in 1.0).
4. The error code shown in the app and, if possible, the Diagnostics report
   (already redacted).
5. Steps to reproduce and what you expected.
6. Whether the same device works with another tool (e.g. Xcode on a Mac) — this
   separates device/Apple issues from PAQESTRA issues.

Never attach Apple DDI files, iTunes installers, or proprietary binaries.
