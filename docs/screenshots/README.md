# Screenshots

Screenshots for the README, GitHub Release notes and the project documentation.

The images are **not** committed yet in the initial bootstrap; the maintainer
regenerates them from the running app with the Playwright screenshot flow and
places them in this directory. Until they exist, README image links point to the
final expected paths so the docs never reference a wrong location.

## Required files

| File | Page / state | Notes |
| --- | --- | --- |
| `devices.png` | Devices page, one iPhone connected over USB | Shows name/model/iOS/connection and a diagnostics entry point |
| `map.png` | Map workspace with a simulated position set | OSM attribution must stay visible |
| `routes.png` | Routes page with an imported GPX route and the point list | Shows import/export and point editing |
| `simulator.png` | Simulator running a route | HUD with speed, progress bar, ETA, pause/stop |
| `logs.png` | Logs page with level filter and export button | Use demo log lines only |
| `settings.png` | Settings page, light theme | Language, theme, map provider, simulation defaults |
| `about.png` | About page | Version, license, third-party licenses, disclaimer |
| `diagnostics.png` | Diagnostics report with per-item ok/warn/error | Redacted facts only |
| `disclaimer.png` | First-run disclaimer modal | Checkbox unchecked in the shot |
| `app-icon.png` | 512×512 application icon | Copy of `build/icon.png` |

Optional extras that may be added later: `map-dark.png` (dark theme),
`simulator-paused.png`. Keep file names lower-case and stable; README links
depend on them.

## Capture rules

- Render at the default window size **1280×800** (the app's `DEFAULT_PREFERENCES`
  window bounds) with Windows display scaling at 100 %; export PNG without
  additional resizing.
- Use the English UI for the default shots (`language: en`, light theme) and the
  simplified-Chinese UI for `*_zh` variants if they are ever added.
- Use a demo/simulated device name (e.g. `Pacesync Demo iPhone`). Never show a
  real UDID, a serial number, a real Apple ID, personal map positions or a map
  API key. The logger already redacts UDIDs to `***abcd`; double-check the
  diagnostics and settings shots by eye.
- Keep the OSM attribution readable in every map screenshot (required by the
  OpenStreetMap tile usage policy).
- A GIF (optional) may be recorded for the README hero: 10–15 s, ≤5 MB, showing
  connect → set pin → start a short route → stop/clear, at 1280×800, 10 fps,
  saved as `docs/screenshots/demo.gif`.

## How to generate

Prerequisite: a working development environment (`npm run setup`, see
[DEVELOPMENT.md](../DEVELOPMENT.md)).

1. Start the app against a mock sidecar (the Playwright e2e setup provides a
   deterministic sidecar fixture, so no real iPhone is needed):

   ```powershell
   npm --prefix app run test:e2e
   ```

   The screenshot specs live under `app/playwright/` and write PNG files into
   this directory. They use a fixed 1280×800 viewport and deterministic state.
2. Alternatively, run `npm run dev` with a real device connected, size the
   window to 1280×800, and capture each page with `Win+Shift+S` (or any
   screenshot tool), then crop to the window content.
3. Copy `app/build/icon.png` to `docs/screenshots/app-icon.png`.
4. Optimise file sizes (`pngquant`/`oxipng` optional) but keep text crisp; keep
   every file below ~600 KB.
5. Check the images into git and verify the README previews render.

Screenshots that depend on a real device are marked **“needs real device”** in
the release checklist; they must not be fabricated from mock data in the final
release notes.
