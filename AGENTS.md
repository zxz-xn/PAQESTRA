# PAQESTRA — workspace instructions for coding agents

## Start here

Read [docs/MODULE_MAP.md](docs/MODULE_MAP.md) first; it defines the three
modules, their entry points, commands and interfaces. Each owner also keeps a
short note under `docs/modules/`.

## Diagnostic log intake (important, saves context)

When the user pastes a PAQESTRA diagnostic report, app/sidecar log, or a long
crash/error dump:

1. **Do not analyze or quote the whole log inline.**
2. Save the **exact text** to `logs/` first:
   - file name: `logs/diagnostics-YYYYMMDD-HHMMSS-<tag>.txt`
   - `<tag>` = last 4 chars of the first UDID (`***801C` → `801C`), else `manual`;
   - easiest path (stdin, no content printed):
     ```powershell
     # after copying the report:
     node scripts/save-diagnostic.mjs --clipboard
     # or pipe it:
     Get-Content .\report.txt -Raw | node scripts/save-diagnostic.mjs
     ```
3. If an Agent Teams teammate/subagent is available, hand the raw text to a
   **one-off subagent** whose only job is: write the file (or run the command
   above), then return **the path plus a ≤10-line structured summary**
   (version, device/iOS, failing item ids, exact error strings, next step).
   Do not let the subagent edit source files or commit anything.
4. Debug from the newest file in `logs/` using `grep`/`read` with offsets. Quote
   at most 3–8 failing lines and cite the file path. Never paste the full log
   back into the conversation.
5. Keep `logs/` small (script keeps the newest 50 files). `logs/` is git-ignored;
   only `logs/README.md` is tracked.

## Commands

```powershell
npm run setup          # first time: app deps + sidecar venv
npm run dev            # run the desktop app
npm run check          # lint + format + typecheck + vitest + pytest
npm run build          # sidecar + frontend bundles
npm run dist           # installer + portable zip
npm run smoke:sidecar  # talk JSON-RPC to a sidecar over stdio
npm run log:save       # same as node scripts/save-diagnostic.mjs
```

## Rules

- Never commit `logs/`, `.private/`, `release/`, `app/out`, `app/dist`,
  `sidecar/.venv`, or anything under `sidecar/build` / `sidecar/dist`.
- Version lives in the root `package.json`; after changing it run
  `npm run version:sync`.
- The renderer only talks to `window.paqestra`; all IPC/RPC payloads are
  validated in `app/src/main/validation.ts` and by the Python side.
- Do not add closed-source dependencies. The project is GPL-3.0-or-later and
  `react-leaflet` is excluded because its licence is GPL-incompatible.
- Report real-device results honestly; mark anything untested as
  “needs real-device verification”.
