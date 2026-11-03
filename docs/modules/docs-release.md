# docs-release 模块自述

- 我负责：英文主 README 与中文 README、`docs/` 全部文档（架构/开发/发布/排错/截图说明）、LICENSE 与 `THIRD_PARTY_LICENSES.md`、`DISCLAIMER.md`、`.github/workflows/`、issue/PR 模板。
- 入口：`README.md`、`README.zh-CN.md`、`docs/ARCHITECTURE.md`、`docs/DEVELOPMENT.md`、`docs/RELEASE.md`、`.github/workflows/ci.yml`、`.github/workflows/release.yml`。
- 单独测：`node scripts/sync-version.mjs --check`；`npx --prefix app prettier --check .`；workflow/issue 模板用 `js-yaml` 解析；本地 Markdown 链接与锚点检查；截图核对 `docs/screenshots/`。
- 已知坑：版本号以根 `package.json` 为唯一来源；发布产物名为 `PAQESTRA-Setup-x.y.z.exe`；GPL-3.0 与 react-leaflet 的 Hippocratic-2.1 不兼容（禁止引入，地图直接用 Leaflet）。
- 已知坑：文档不得写未实测的“已支持”，真机路径一律标注“需真机验证”；`logs/` 目录只跟踪其中的 README，日志文件不入库。
