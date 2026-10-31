# Third-party licenses

Pacesync is licensed under **GPL-3.0-or-later**. This file lists the third-party
components that are shipped in, or used to build, the application, with their
versions, licenses and upstream links.

Version sources:

- **JavaScript**: exact versions from `app/package.json` (all app dependencies
  are pinned, no ranges).
- **Python runtime**: `pymobiledevice3` is pinned to **11.49.0** in
  `sidecar/pyproject.toml`; its transitive dependencies are resolved by pip for
  Python 3.12 at build time. The versions shown for those transitive packages are
  the current releases when this document was last generated (2026-10-31); the
  authoritative resolved set for a release is the build environment's
  `pip freeze`, which can be regenerated with
  `sidecar/.venv/Scripts/python.exe -m pip freeze`.
- **Build-only tools**: versions from `app/package.json` / `sidecar/pyproject.toml`.

> Pacesync does not bundle or redistribute Apple Developer Disk Images, Apple
> fonts, Apple icons, iTunes, or any proprietary binary. Those are obtained at
> runtime from their official channels, if at all, and remain subject to Apple's
> terms.

## 1. Project license

| Component | License | Notes |
| --- | --- | --- |
| Pacesync (this repository) | **GPL-3.0-or-later** | See [LICENSE](LICENSE). Required because the core Python dependency is GPL-3.0-or-later. |

## 2. Shipped application components

These libraries are bundled into the renderer/main-process output and therefore
distributed with the installer and portable zip.

| Component | Version | License | Used for | Upstream |
| --- | --- | --- | --- | --- |
| Electron | 45.2.1 | MIT | Desktop shell (Chromium + Node.js runtime) | https://github.com/electron/electron |
| React | 18.3.1 | MIT | UI rendering | https://github.com/facebook/react |
| React DOM | 18.3.1 | MIT | DOM renderer | https://github.com/facebook/react |
| Ant Design | 5.29.3 | MIT | UI component library and theming | https://github.com/ant-design/ant-design |
| @ant-design/icons | 5.6.1 | MIT | Icon set | https://github.com/ant-design/ant-design-icons |
| dayjs | 1.11.21 | MIT | Date formatting | https://github.com/iamkun/dayjs |
| i18next | 26.5.12 | MIT | Internationalization | https://github.com/i18next/i18next |
| react-i18next | 17.1.9 | MIT | React bindings for i18next | https://github.com/i18next/react-i18next |
| react-router-dom | 7.18.5 | MIT | In-app routing | https://github.com/remix-run/react-router |
| Leaflet | 1.9.4 | BSD-2-Clause | Map rendering (used directly; no React wrapper) | https://github.com/Leaflet/Leaflet |
| zustand | 5.0.16 | MIT | Renderer state stores | https://github.com/pmndrs/zustand |
| zod | 4.6.7 | MIT | IPC/RPC parameter validation | https://github.com/colinhacks/zod |
| fflate | 0.8.2 | MIT | Log bundle zip creation | https://github.com/101arrowz/fflate |

The renderer bundle also contains the transitive dependencies of these packages
(for example the `rc-*` Ant Design components, `@babel/runtime`, `classnames`,
`use-sync-external-store` and `scheduler`). They are MIT/ISC-licensed; the
authoritative per-package license set is available in `app/node_modules` and the
lockfile, and all of them are compatible with GPL-3.0-or-later. This table lists
the direct, declared dependencies.

Electron distributes Chromium, Node.js and their third-party notices inside the
Electron package (`LICENSE`, `LICENSES.chromium.html`); electron-builder includes
those notices in the packaged application resources. Chromium is predominantly
BSD-3-Clause and other permissive licenses, Node.js is MIT with bundled
third-party notices.

> **Mapping library note:** the map layer uses Leaflet's imperative API directly
> (`app/src/renderer/src/components/MapView.tsx`). `react-leaflet` is
> intentionally **not** a dependency: its Hippocratic-2.1 license is not
> GPL-compatible, so shipping it inside this GPL-3.0-or-later application would
> violate the license. Only `leaflet` (BSD-2-Clause) is distributed.

### Map data and tile services

- Default tiles: © OpenStreetMap contributors, data under the
  [Open Database License (ODbL)](https://www.openstreetmap.org/copyright), tiles
  subject to the
  [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
  Attribution is always shown in the map.
- Optional Amap/Tencent/custom providers: only used when the user enters their own
  key/URL, subject to those providers' terms. No map key or provider credentials
  are bundled.

## 3. Python runtime components

Distributed inside the PyInstaller onedir sidecar payload
(`resources/sidecar/`).

| Component | Version | License | Used for | Upstream |
| --- | --- | --- | --- | --- |
| pymobiledevice3 | **11.49.0** | GPL-3.0-or-later | iOS device discovery, lockdown, DDI, RSD tunnel, DVT/location services | https://github.com/doronz88/pymobiledevice3 |

### Transitive Python dependencies of pymobiledevice3

The table below records the license family that pip installs for the runtime
dependencies. Licenses were read from PyPI metadata; where PyPI does not declare
a license (`not declared`), the upstream repository's license file applies and is
reviewed before a release.

| Package | License | Role |
| --- | --- | --- |
| asn1 | MIT | ASN.1 parsing used by iOS services |
| IPython | BSD-3-Clause | Interactive Python runtime support |
| bpylist2 | MIT | Binary property list codec |
| pygments | BSD-2-Clause | Syntax highlighting (dependency of IPython/rich) |
| daemonize | MIT | Daemon helper |
| pykdebugparser | not declared (see upstream) | Kernel debug tracing parser |
| rich | MIT | Terminal formatting |
| ansilogs | MIT | ANSI log helpers |
| requests | Apache-2.0 | HTTP client |
| packaging | Apache-2.0 OR BSD-2-Clause | Version parsing |
| typing_extensions | PSF-2.0 | Typing backports |
| pygnuutils | GPL-3.0-or-later | GNU-style argument helpers |
| cryptography | Apache-2.0 OR BSD-3-Clause | Crypto primitives |
| pycrashreport | GPL-3.0-or-later | Crash reporting helper |
| fastapi | MIT | Local web/tunnel support in the library |
| uvicorn | BSD-3-Clause | ASGI server used by the library |
| wsproto | MIT | WebSocket protocol |
| Pillow | MIT-CMU | Image handling |
| questionary | MIT | CLI prompts |
| ipsw_parser | GPL-3.0-or-later | IPSW/build manifest parsing |
| ifaddr | MIT | Network interface enumeration |
| hyperframe | MIT | HTTP/2 framing |
| qh3 | BSD | QUIC implementation |
| developer_disk_image | GPL-3.0-or-later | DDI handling |
| opack2 | GPL-3.0-or-later | Object pack parsing |
| psutil | BSD-3-Clause | Process/system utilities |
| pytun-pmd3 | GPL-3.0-or-later | User-space tunnel device |
| prompt_toolkit | BSD | Terminal prompts |
| sslpsk-pmd3 | not declared (see upstream) | TLS-PSK support (Python < 3.13) |
| python-pcapng | Apache-2.0 | Packet capture parsing |
| pyimg4 | not declared (see upstream) | Apple image4 format |
| pyiosbackup | GPL-3.0-or-later | iOS backup handling |
| typer | MIT | CLI framework |
| typer-injector | MIT | Dependency injection for typer |
| defusedxml | PSF-2.0 | Safe XML parsing |
| pywin32 | PSF-2.0 | Windows service/registry integration (Windows only) |
| bytestruct | MIT | Binary structure helpers |
| pmd-pytcp | GPL-3.0-or-later | TCP transport for the tunnel |
| pmd-net-addr | GPL-3.0-or-later | Network address helpers |
| asgiwebdav | not declared (see upstream) | WebDAV ASGI support |
| backports.zstd | PSF-2.0 | Zstandard backport for Python < 3.14 |
| av | BSD-3-Clause | Audio/video decoding used by the library (non-Darwin) |

Python's standard library is distributed under the PSF License; the bundled
CPython runtime in the PyInstaller payload is governed by the Python Software
Foundation License.

## 4. Build-only tools (not distributed)

These tools are used to build, test or package Pacesync and are **not** part of
the shipped application. Their licenses do not change the license of Pacesync
itself or of the packaged binaries.

| Tool | Version | License | Purpose |
| --- | --- | --- | --- |
| PyInstaller | >= 6.22 (resolved by pip; CI uses the current 6.22.x) | GPL-2.0-or-later **with bootloader exception** | Freezes the Python sidecar. The exception explicitly permits distributing frozen applications under any license; Pacesync remains GPL-3.0-or-later. https://github.com/pyinstaller/pyinstaller |
| pytest | (dev extra) | MIT | Sidecar unit tests |
| ruff | (dev extra) | MIT | Python lint/format |
| electron-builder | 26.18.0 | MIT | NSIS installer and portable zip |
| electron-vite | 6.0.0 | MIT | Build tooling for main/preload/renderer |
| Vite | 7.3.7 | MIT | Bundler/dev server |
| TypeScript | 5.9.3 | Apache-2.0 | Type checking/compilation |
| ESLint (+ @eslint/js, typescript-eslint, eslint-plugin-react-hooks, globals) | 9.39.2 / 9.39.2 / 8.54.0 / 7.1.0 / 17.13.0 | MIT | Linting |
| Prettier | 3.8.1 | MIT | Formatting |
| Vitest | 3.2.7 | MIT | Unit tests |
| jsdom | 27.0.0 | MIT | DOM test environment |
| @playwright/test | 1.64.1 | Apache-2.0 | End-to-end tests and screenshots |
| sharp | 0.35.5 | Apache-2.0 (bundles libvips, LGPL-3.0-or-later) | SVG→PNG rasterisation for icons (build only) |
| png-to-ico | 3.0.2 | MIT | ICO generation (build only) |
| tsx | 4.23.15 | MIT | TypeScript script runner |
| @vitejs/plugin-react | 5.2.0 | MIT | React fast refresh/transform |
| @types/node, @types/react, @types/react-dom, @types/leaflet | 22.19.7 / 18.3.28 / 18.3.7 / 1.9.21 | MIT | Type declarations |

`sharp`'s bundled libvips is LGPL-3.0-or-later; because sharp runs only at
build/icon-generation time and no libvips binary is shipped in the app, the
LGPL relinking obligation does not apply to the distributed application.

## 5. License compatibility

- **GPL-3.0-or-later** is compatible with MIT, BSD-2/3-Clause, Apache-2.0,
  PSF-2.0 and ISC-style licenses (all of which may be combined into a GPLv3
  work). Apache-2.0 is compatible with GPLv3, not GPLv2.
- Several Python dependencies are themselves GPL-3.0-or-later
  (`pymobiledevice3`, `developer_disk_image`, `ipsw_parser`, `opack2`,
  `pmd-pytcp`, `pmd-net-addr`, `pygnuutils`, `pycrashreport`, `pyiosbackup`,
  `pytun-pmd3`), so the combined work must be GPL-3.0-or-later — which it is.
- **GPL-2.0-only** components are not used in the shipped runtime. PyInstaller is
  GPL-2.0-or-later with the bootloader exception and is build-only.
- No proprietary, closed-source or source-unavailable component is included. No
  Apple binary is redistributed.
- The GPL requires that recipients can obtain the corresponding source. See §6.

## 6. Source code availability (GPL compliance)

For a Pacesync release binary:

- Pacesync's complete corresponding source is this repository at the released
  tag, e.g. `https://github.com/pacesync/pacesync/tree/v1.0.0` (git tag
  `v1.0.0`).
- pymobiledevice3 11.49.0 source:
  `https://github.com/doronz88/pymobiledevice3/tree/11.49.0` (also available as
  the pinned sdist on PyPI).
- Transitive Python dependencies: source distributions are published on PyPI
  under the package names listed above; the exact build set can be reproduced
  from `sidecar/pyproject.toml` with
  `python -m pip install "./sidecar[dev]"` and inspected with `pip freeze`.
- The build scripts, workflows and packaging configuration needed to rebuild the
  binaries are part of this repository (`scripts/`, `.github/workflows/`,
  `app/electron-builder.yml`, `sidecar/build.py`).

If you distribute a modified build, you must keep the GPL-3.0-or-later license,
make the corresponding source available, and preserve this file and the license
notices of the components above.

## 7. Regenerating this inventory

```powershell
# JavaScript dependency tree (licenses are in each package's package.json/LICENSE)
npm --prefix app ls --all --json > app-deps.json

# Python resolved runtime set
sidecar\.venv\Scripts\python.exe -m pip freeze
```

When adding, removing or upgrading a dependency, update `app/package.json` /
`sidecar/pyproject.toml` **and** this file in the same pull request.

## 8. Reporting a licensing problem

If you believe a component is listed incorrectly or a required notice is
missing, please open an issue (not a security report) or contact the maintainers
through the channels in [SECURITY.md](SECURITY.md). We will correct the file and,
if needed, the release artifacts.
