# Contributing to Pacesync

Thanks for your interest in Pacesync! This document explains how to set up a
development environment, what we expect from a change, and how to get it merged.

By participating you agree to the [Code of Conduct](CODE_OF_CONDUCT.md). This
project is licensed **GPL-3.0-or-later**; by submitting a contribution you agree
to license it under the same terms (see [Licensing](#licensing) below).

## Ways to contribute

- Bug reports with the diagnostics report attached (see
  [docs/screenshots/README.md](docs/screenshots/README.md) for redaction rules).
- Fixes for open issues, especially device compatibility reports.
- Documentation improvements: README, [docs/](docs), translations, wording.
- Test coverage for the route engine, RPC contract and renderer utilities.
- Reproducible real-device reports: iOS version, device model, USB/network,
  exact error code and the diagnostics report.

We cannot accept: screenshots/code/assets copied from closed-source software,
Apple DDI files, Apple fonts/icons, or any feature that adds licensing,
telemetry, anti-detection or cheating behavior. See the project constraints in
[docs/AI_PROMPT.md](docs/AI_PROMPT.md) and [DISCLAIMER.md](DISCLAIMER.md).

## Development environment

Required for everything:

| Tool | Version | Notes |
| --- | --- | --- |
| Windows | 10/11 x64 | The only supported build/run target for v1.x |
| Node.js | >= 20.19 (CI uses 22) | `node --version` |
| Python | 3.12 recommended (source supports >= 3.10) | CI and release builds use 3.12 |
| Git | any recent | |

Required for device testing:

- Classic iTunes (the Microsoft Store "Apple Devices" app does **not** provide
  the Apple Mobile Device Service used for USB discovery).
- A real iPhone with a USB cable; iOS 16, 17 or 18.
- Optional: `tunneld` for iOS 17.0–17.3 on Windows (admin + driver required).

One-command setup from the repository root:

```powershell
npm run setup
```

This checks Node/Python, creates `sidecar/.venv`, installs
`./sidecar[dev]` (which pins `pymobiledevice3==11.49.0`), installs the app
dependencies and prints a verification summary. You can also do it manually:

```powershell
python -m venv sidecar/.venv
sidecar/.venv/Scripts/python.exe -m pip install "./sidecar[dev]"
npm --prefix app ci
```

## Commands

Run from the repository root unless noted.

| Command | What it does |
| --- | --- |
| `npm run setup` | First-time environment bootstrap (app deps + Python venv) |
| `npm run dev` | Electron + Vite dev server with HMR |
| `npm run build` | Build the PyInstaller sidecar, then the Electron app |
| `npm run build:sidecar` | Build only the Python sidecar (`sidecar/dist/pacesync-sidecar/`) |
| `npm run build:app` | Build only the Electron main/preload/renderer bundles |
| `npm run dist` | Build everything and produce the NSIS installer + portable zip |
| `npm run lint` | ESLint over the app (`--max-warnings 0`) |
| `npm run typecheck` | TypeScript strict type check (node + web projects) |
| `npm run test` | Vitest unit tests (renderer + shared) |
| `npm run test:sidecar` | Pytest suite for the Python sidecar |
| `npm run test:e2e` | Playwright end-to-end tests (mock sidecar) |
| `npm run check` | lint + typecheck + vitest + pytest — **run before pushing** |
| `npm run format:check` | Prettier check |
| `npm run icons` | Regenerate `build/icon.ico` / `build/icon.png` from the SVG |
| `npm run version:sync` | Sync the app/sidecar/root versions from the root version |
| `npm run sha256` | Write `sha256.txt` for the release artifacts in `dist/` |

Python-only shortcuts (inside `sidecar/`):

```powershell
sidecar/.venv/Scripts/python.exe -m pytest -q
sidecar/.venv/Scripts/python.exe -m ruff check .
sidecar/.venv/Scripts/python.exe -m ruff format --check .
```

## Project layout

```
app/        Electron main process, preload bridge, React renderer
sidecar/    Python 3.12 JSON-RPC service, driver, route engine, tests
build/      icon sources and installer customisation
scripts/    setup/build/icons/version/checksum Node scripts
docs/       RPC spec, architecture, development, release, screenshots, brand
```

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing anything that
crosses the main/renderer/sidecar boundary, and [docs/RPC.md](docs/RPC.md) before
changing the RPC contract.

## Coding standards

### TypeScript / React

- TypeScript `strict`; no `any` (ESLint enforces `@typescript-eslint/no-explicit-any`).
- ESLint + Prettier are authoritative: `npm run lint` and `npm run format:check`
  must pass with zero warnings.
- Keep the renderer free of Node.js/Electron imports; all privileged work goes
  through the preload API and is validated again in the main process.
- Use the existing Ant Design theme tokens and `useTranslation()` keys; never
  hard-code user-facing English in components.
- New shared utilities and state machines need Vitest tests.

### Python

- `ruff check` and `ruff format --check` must pass (line length 100, target
  `py310`, selected rule set in `sidecar/pyproject.toml`).
- Type hints on public functions; `from __future__ import annotations`.
- No blocking I/O on the JSON-RPC reader thread; long device operations belong in
  the async service layer.
- Every error that reaches the wire must be an `AppError` with a stable code and
  an actionable hint. No silent `except: pass`.
- New behaviour in `route_engine.py`, the RPC dispatcher or the device layer
  needs pytest coverage.

### Documentation

- Markdown, UTF-8, LF line endings, no trailing whitespace (except `.md` lines,
  which `.editorconfig` exempts).
- Commands, paths, error codes and versions must match the code. If you change a
  command, version pin or data path, update the docs in the same PR.
- Do not claim real-device results you have not verified — write
  **needs real-device verification**.

## Tests

A change is expected to include:

1. **Unit tests** for new logic:
   - renderer utilities (route parsing, coordinate conversion) → Vitest,
   - sidecar logic (route engine, validation, RPC dispatch) → pytest.
2. **Type/lint clean** results.
3. A note in the PR describing what was verified locally and what still needs a
   real device.

Real-device verification matrix for device-related changes:

- iOS 16 device: USB → trust → developer mode n/a → DDI mount → single
  `location.set` / `location.clear` → route simulation → unplug cable.
- iOS 17/18 device: USB → trust → developer mode → RSD tunnel → DVT channel →
  `location.set` / `location.clear` → route simulation → stop restores the real
  location → unplug cable.

If you cannot test one of the rows, say so explicitly in the PR; maintainers will
run the full matrix before a release.

## Commit messages

Use Conventional Commits with an imperative summary:

```
<type>(<scope>): <summary>

<optional body explaining what and why>

<optional footer: Refs #123>
```

- Types: `feat`, `fix`, `docs`, `chore`, `test`, `refactor`, `perf`, `build`,
  `ci`.
- Scope examples: `renderer`, `main`, `sidecar`, `rpc`, `route-engine`, `docs`,
  `ci`, `deps`.
- Summary in English, lower-case, no trailing period, <= 72 characters.
- One logical change per commit; do not mix formatting-only changes with
  behaviour changes.

Examples:

```
feat(sidecar): add DVT location channel for iOS 17+
fix(renderer): keep map attribution visible in dark theme
docs(readme): document the iOS 17 tunneld requirement
chore(deps): pin pymobiledevice3 to 11.49.0
```

## Branches and pull requests

- `main` is the release branch and is protected; do not push to it directly.
- Branch from `main`:
  - `feat/<short-slug>`
  - `fix/<short-slug>`
  - `docs/<short-slug>`
  - `chore/<short-slug>`
- Open a PR using the template; fill in **What / Why / How tested / Real-device
  verification**.
- CI must be green (lint, typecheck, Vitest, pytest, build, packaging smoke).
  A maintainer reviews and squash-merges; the PR title becomes the commit
  subject.
- For large changes, open an issue or a draft PR first so we can agree on the
  approach.

## Licensing

Pacesync is **GPL-3.0-or-later** because the core Python dependency
(`pymobiledevice3`) is GPL-3.0-or-later.

- Contributed code must be GPL-compatible. Do not paste code from projects with
  incompatible licenses; if you adapt MIT/BSD/Apache-2.0 code, keep the original
  copyright and add it to [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
- Do not contribute code, assets, text or icons from closed-source software, and
  do not commit decompiled output of any third-party app.
- A Developer Certificate of Origin is **not required**. Adding a
  `Signed-off-by: Name <email>` trailer is welcome but optional.
- All contributions are licensed under GPL-3.0-or-later; no separate CLA is
  requested.

## Security

Do not report vulnerabilities in public issues. Follow
[SECURITY.md](SECURITY.md).

## Questions

Open a GitHub Discussion or an issue with the `question` label. For
device-specific problems, attach the diagnostics report (UDIDs are redacted to
the last 4 characters) — it saves a lot of round-trips.
