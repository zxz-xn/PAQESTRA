# Brand & icon

This folder holds the visual identity source material for PAQESTRA.

> `app-icon.jpg` is a **reference-only** color/mood sample supplied by the
> project author. It is **not** a product asset and must never be shipped as the
> application icon. The final icon is an original SVG drawn for this project and
> rasterised by the icon generator script.

## Concept

PAQESTRA is the product wordmark; its signature is **Run with your own rhythm**.
The icon expresses that idea — a paced running rhythm mirrored onto the phone's
location.

- **Shape**: a circular badge with a soft rounded-square badge plate inside,
  which reads well at 16 px and at 512 px alike.
- **Palette**: diagonal blue gradient (`#38BDF8` light blue → `#2563EB` deep
  blue), white icon plate, white glyph; a single accent pulse line in a lighter
  blue/cyan.
- **Glyph**: a forward-running sneaker silhouette seen from the side. Two
  diagonal speed marks cross the shoe body; three fading speed lines trail to
  the left; a "pulse" polyline (flat → sudden drop → recovery → flat) runs below
  the shoe, echoing a heartbeat/pacing trace.
- **Meaning**: speed (shoe + speed lines), route/track (speed lines), and
  connection/sync (pulse line) without using a map pin or any vendor mark.

## Hard constraints

- Original artwork only. No Apple logo, no Apple product silhouette, no map pin
  taken from another product, no element of any existing commercial app.
- No Apple SF Symbols, no Apple fonts, no copied screenshots or proprietary
  iconography.
- The reference photo is only a direction for *blue gradient + running shoe +
  speed lines*; the final drawing must be a clean-room SVG.

## Deliverables

| Asset | Purpose |
| --- | --- |
| `app/build/icon.svg` | master vector artwork (self-drawn, checked in) |
| `app/build/icon.ico` | Windows icon, multi-size 16/24/32/48/64/128/256 (generated, checked in) |
| `app/build/icon.png` | 512×512 PNG for the window, tray, About page and README (generated, checked in) |
| `app/build/icon-256.png` | 256×256 PNG convenience copy (generated, checked in) |
| `docs/screenshots/app-icon.png` | 512×512 copy used by the documentation (generated) |

Generation is reproducible: after editing `app/build/icon.svg`, run

```powershell
npm run icons
```

from the repository root. `scripts/gen-icons.mjs` uses the app devDependencies
`sharp` and `png-to-ico`; keep the generated raster files committed so a clean
checkout can package without running the script. The icon is also referenced by
`app/electron-builder.yml` (`build/icon.ico`) and the NSIS installer.

## Using the marks

- You may use the PAQESTRA name and icon to refer to this project (e.g. in an
  article or a package listing) as long as you do not imply endorsement and do
  not modify the icon's shape or colors for your own branding.
- Forks must use a different product name and icon so users can tell builds
  apart; the project name and artwork identify the official build.
- The GPL-3.0-or-later license covers the source code; the name/logo identify the
  official project and are not a separate trademark license.

Reference image: [`app-icon.jpg`](app-icon.jpg) (direction only).
