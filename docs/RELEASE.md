# Release process

This document describes how to cut a PAQESTRA release. v1.0 is Windows x64 only
and **not code signed** — the notes and checksum instructions below are part of
the release, not an afterthought.

- Versioning: [SemVer](https://semver.org/) (`MAJOR.MINOR.PATCH`), tags `vX.Y.Z`.
- Changelog: [Keep a Changelog](https://keepachangelog.com/) in
  [CHANGELOG.md](../CHANGELOG.md).
- Artifacts are produced by `npm run dist` into `app/dist/` and checksummed by
  `npm run sha256`.

## 1. Pre-release checklist

All boxes must be checked before tagging. Anything genuinely untestable is
written as **needs real-device verification** in the release notes — never
claimed as tested.

- [ ] `npm run check` is green (lint, typecheck, Vitest, pytest).
- [ ] `npm --prefix app run build` and `npm run build:sidecar` succeed on a
      clean checkout.
- [ ] `node scripts/sync-version.mjs --check` passes (root, app, sidecar
      versions are identical).
- [ ] Real-device matrix in [DEVELOPMENT.md](DEVELOPMENT.md#11-real-device-test-checklist-before-a-release)
      was run on at least one iOS 16 device and one iOS 17/18 device, with
      results recorded in the PR or release issue.
- [ ] [CHANGELOG.md](../CHANGELOG.md) has a dated `[X.Y.Z]` section with the
      user-visible changes and known limitations.
- [ ] README (EN + zh-CN) still matches the implementation: commands, paths,
      versions, compatibility matrix.
- [ ] Screenshots in `docs/screenshots/` are current (see
      [screenshots/README.md](screenshots/README.md)).
- [ ] [THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md) matches the locked
      dependency versions.
- [ ] `LICENSE` is the unmodified GPL-3.0 text and the About page shows the
      license and third-party notices.
- [ ] No secrets, Apple DDI files, build outputs or `node_modules` are staged
      (`git status` is clean apart from intended files).
- [ ] CI on `main` is green.

## 2. Bump the version

The root `package.json` is the single source of truth.

```powershell
# 1. edit "version" in package.json (e.g. 1.0.0)
npm run version:sync
node scripts/sync-version.mjs --check

# 2. add the dated section to CHANGELOG.md, then
git add package.json app/package.json sidecar/pyproject.toml sidecar/paqestra_sidecar/__init__.py CHANGELOG.md
git commit -m "chore(release): v1.0.0"
```

The release workflow builds from the tag; it does not bump versions for you.

## 3. Build and checksum locally (recommended dry run)

```powershell
npm run setup
npm run check
npm run dist
npm run sha256
```

Expected artifacts in `app/dist/`:

| File | Description |
| --- | --- |
| `PAQESTRA-Setup-1.0.0.exe` | NSIS installer, per-user, no administrator required |
| `PAQESTRA-1.0.0-portable.zip` | Extract-and-run portable build |
| `sha256.txt` | `sha256sum`-compatible checksums of the two files above |

Smoke-test the built artifacts before publishing:

1. Install the Setup file as a normal (non-admin) user; launch, accept the
   disclaimer, connect a device, run a short simulation, stop (location cleared),
   uninstall and confirm the "keep data?" prompt.
2. Extract the portable zip to a writable folder; launch, repeat the quick
   device check.
3. Verify the checksums match `sha256.txt`:

   ```powershell
   Get-FileHash .\PAQESTRA-Setup-1.0.0.exe -Algorithm SHA256
   Get-FileHash .\PAQESTRA-1.0.0-portable.zip -Algorithm SHA256
   ```

## 4. Tag and push

```powershell
git tag -a v1.0.0 -m "PAQESTRA 1.0.0"
git push origin main
git push origin v1.0.0
```

Pushing a `v*` tag triggers `.github/workflows/release.yml`, which:

1. checks out the tag on `windows-latest`,
2. installs Node 22 / Python 3.12 and the pinned sidecar dependencies,
3. runs lint, typecheck, Vitest, pytest,
4. builds the PyInstaller sidecar, the Electron app, the NSIS installer and the
   portable zip,
5. verifies the version sync and generates `sha256.txt`,
6. creates/updates the GitHub Release with `softprops/action-gh-release@v2` and
   uploads `PAQESTRA-Setup-<version>.exe`, `PAQESTRA-<version>-portable.zip`,
   `sha256.txt` and `CHANGELOG.md`, with bilingual release notes.

Monitor the run under **Actions → Release**. If it fails, fix the problem, delete
the tag (`git tag -d v1.0.0 && git push origin :refs/tags/v1.0.0`), and re-tag.

## 5. Manual release (fallback)

If the workflow is unavailable, build locally and publish manually.

### Option A — GitHub CLI

```powershell
gh auth status
npm run dist
npm run sha256

$notes = @"
See CHANGELOG.md for the full list of changes.
SHA-256 checksums are in sha256.txt.
"@
$notes | Out-File -Encoding utf8 release-notes.md

gh release create v1.0.0 `
  .\app\dist\PAQESTRA-Setup-1.0.0.exe `
  .\app\dist\PAQESTRA-1.0.0-portable.zip `
  .\app\dist\sha256.txt `
  .\CHANGELOG.md `
  --title "PAQESTRA 1.0.0" `
  --notes-file .\release-notes.md
```

### Option B — GitHub web UI

1. **Releases → Draft a new release**.
2. Choose tag `v1.0.0` (create it on the release commit), title `PAQESTRA 1.0.0`.
3. Paste the bilingual notes below (adapt the changelog highlights).
4. Upload `PAQESTRA-Setup-1.0.0.exe`, `PAQESTRA-1.0.0-portable.zip`,
   `sha256.txt`, `CHANGELOG.md`.
5. Tick **Set as the latest release**, publish.
6. Verify each asset downloads and the SHA-256 matches `sha256.txt`.

## 6. Release notes template

```markdown
# PAQESTRA 1.0.0

PAQESTRA is an open-source Windows tool for simulating an iPhone's location and
debugging routes on your own or explicitly authorized devices. It is an
independent project, not affiliated with Apple Inc. Use it only for development
and testing.

## Highlights

- Device discovery and step-by-step diagnostics (iTunes service → USB → trust →
  developer mode → DDI → tunnel → location service).
- iOS 16 legacy channel (DtSimulateLocation + DDI) and iOS 17+ DVT channel
  (LocationSimulation + RSD tunnel).
- Single-point set/clear, route simulation with speed/loop/pause/ETA, map-based
  route editing and JSON/GPX/TXT import/export.
- Bilingual UI, light/dark theme, favorites, logs and safe restore of the real
  location on stop/disconnect/exit.

## Downloads

| Asset | Notes |
| --- | --- |
| `PAQESTRA-Setup-1.0.0.exe` | Per-user installer (no administrator required) |
| `PAQESTRA-1.0.0-portable.zip` | Extract and run |
| `sha256.txt` | Verify your download (see below) |

The build is **not code signed**; Windows SmartScreen may show a warning.
Verify the SHA-256:

```powershell
Get-FileHash .\PAQESTRA-Setup-1.0.0.exe -Algorithm SHA256
# compare with sha256.txt in the release assets
```

## Requirements and known limitations

- Windows 10/11 x64; classic iTunes (Apple Mobile Device Service) for USB
  discovery; Microsoft Store "Apple Devices" is not supported.
- iOS 16: requires a Developer Disk Image (fetched at runtime, not bundled).
- iOS 17.4+: user-space RSD tunnel. iOS 17.0–17.3 on Windows requires `tunneld`
  running as administrator with its driver.
- Wi-Fi discovery, macOS/Linux and code signing are not part of 1.0.
- Real-device validation status: <list the exact tested configurations; write
  "needs real-device verification" for anything not tested>.

## 中文说明

PAQESTRA 是开源的 Windows iPhone 定位模拟与路线调试工具，仅用于你拥有或获得明确授权的
设备上的开发与测试，与 Apple Inc. 无关联。**严禁用于校园跑代跑、伪造运动数据、刷成绩、
考试作弊或其他违规用途。**

- 下载：安装版 `PAQESTRA-Setup-1.0.0.exe`（按用户安装，无需管理员），或便携版
  `PAQESTRA-1.0.0-portable.zip`。
- 未做代码签名，SmartScreen 可能提示；请用 `sha256.txt` 校验下载文件。
- 需经典 iTunes 提供 Apple Mobile Device Service；iOS 16 需运行时获取 DDI；
  iOS 17.0–17.3 在 Windows 需以管理员运行 tunneld。
- 完整变更见 `CHANGELOG.md`；实测配置以本说明为准，未实测项会标注“需真机验证”。

## License

GPL-3.0-or-later. See `LICENSE` and `THIRD_PARTY_LICENSES.md`.
```

Adapt the "Real-device validation status" list to the actual test run; do not
publish unverified claims.

## 7. Post-release

- [ ] Release assets download; `sha256.txt` matches the uploaded binaries.
- [ ] A clean machine can install the Setup file without administrator rights
      and the portable zip starts.
- [ ] About page shows the new version and links to the release.
- [ ] The in-app update check reports the new version (GitHub Releases API).
- [ ] README badges / links still resolve; docs mention the new version where
      relevant.
- [ ] Announce (optional): repository social preview, discussions, release post.
- [ ] Open the next `[Unreleased]` section in CHANGELOG.md if the release branch
      continues.

## 8. If something goes wrong

- **Broken artifact published**: mark the release as a pre-release/draft, add a
  warning at the top of the notes, publish a patched `X.Y.Z+1` release and keep
  the old assets for reproducibility (do not silently replace files).
- **Version mismatch detected by CI**: run `npm run version:sync`, commit and
  re-tag.
- **Workflow build differs from local build**: compare the Node/Python versions
  (workflow pins Node 22 and Python 3.12) and the dependency lock files; never
  publish a local build that did not pass `npm run check`.
