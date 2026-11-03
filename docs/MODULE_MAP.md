# PAQESTRA 模块地图（Module Map）

> 给未来的自己/新加入的 agent：先读本文，再读对应 `docs/modules/<owner>.md`。
> 三个模块 = **桌面客户端（app）**、**Python sidecar**、**工程化（scripts/CI/docs/发布）**。
> 契约的唯一来源：`app/src/shared/*.ts`（TS）与 `sidecar/paqestra_sidecar/models.py`（Python），文档版是 `docs/RPC.md`。

## 0. 一张图

```
┌──────────────────────────────────────────────────────────────────────┐
│ 模块 A：桌面客户端 app/                                              │
│  Renderer (React/AntD/Leaflet)                                       │
│      │  window.paqestra（contextBridge，preload 白名单）             │
│      ▼                                                               │
│  Preload ── Electron IPC（ipcRenderer.invoke / webContents.send）    │
│      ▼                                                               │
│  Main process（窗口/托盘/日志/prefs/更新检查/sidecar 监管）          │
│      │  spawn + stdio 行分隔 JSON-RPC 2.0（不开放端口）              │
└──────┼───────────────────────────────────────────────────────────────┘
       ▼
┌──────────────────────────────────────────────────────────────────────┐
│ 模块 B：Python sidecar sidecar/                                      │
│  __main__.py → rpc.py（分发/校验/错误映射）                           │
│  devices.py / location.py / route_engine.py / diagnostics.py /       │
│  storage.py / logging_setup.py                                       │
│      │ usbmux / lockdown / DDI / RSD / DVT（pymobiledevice3）         │
└──────┼───────────────────────────────────────────────────────────────┘
       ▼
    iPhone（USB）

模块 C：工程化 scripts/ + .github/ + docs/ + 根配置
  构建/打包/版本/图标/checksum/CI/Release/文档/日志入库
```

## 1. 模块 A：桌面客户端（`app/`）

### 边界

- 负责：窗口与托盘、用户交互、地图与路线编辑、模拟状态展示、日志页、设置页、诊断抽屉、更新检查、打包入口。
- 不负责：任何 iOS 协议细节（全部在 sidecar）；DDI/隧道/定位字节。
- 唯一对外契约：`window.paqestra`（preload 暴露），渲染层不得直接碰 Node/fs/child_process。

### 入口文件

| 入口 | 作用 |
|---|---|
| `app/src/main/index.ts` | 主进程启动、单实例、窗口、托盘、IPC 注册、sidecar 生命周期 |
| `app/src/preload/index.ts` | `contextBridge.exposeInMainWorld('paqestra', ...)`，白名单 API |
| `app/src/renderer/src/main.tsx` | React 根，初始化 i18n/主题 |
| `app/src/renderer/src/App.tsx` | HashRouter、7 个页面、全局事件订阅 |
| `app/src/shared/channels.ts` | IPC 通道名常量（main 与 preload 共用） |
| `app/src/shared/rpc.ts` | RPC 方法/事件/结果类型 |
| `app/src/main/sidecar.ts` | 子进程 spawn、按行解析、请求超时、崩溃重启 |
| `app/src/main/validation.ts` | 所有 IPC/RPC 参数的 zod schema 白名单 |

### 启动命令

```powershell
npm run setup        # 首次：安装 app 依赖 + sidecar venv
npm run dev          # 开发：Electron + Vite HMR，主进程从 sidecar/.venv 启动 Python
npm run build:app    # 只构建 out/{main,preload,renderer}
npm run dist         # 构建 sidecar + 前端 + electron-builder 出安装包
```

### 自测命令

```powershell
cd app
npm run lint
npm run typecheck
npm run test                 # vitest：shared + renderer lib
npx playwright test          # E2E，需要 npm run build；packaged 用例需要 npm run dist
npx prettier --check .
```

### 通信

- **Renderer → Main**：Electron IPC（`ipcRenderer.invoke`），统一返回 `IpcResult<T>` 信封；main 用 zod 校验、`PathGuard` 限制文件访问、`assertTrustedSender` 校验来源。
- **Main → Sidecar**：stdout/stdin 的 JSON-RPC 2.0（每行一个 JSON，≤8 MiB）；请求带自增 id、超时（设备类 240 s）、错误转 `AppErrorPayload`；sidecar 退出自动重启（30 s 内 3 次）。
- **Sidecar → Main**：通知（`sidecar.ready`/`device.*`/`sim.*`/`tunnel.status`/`log`/`error`/`state.dirty`），主进程转 `RpcEvent` 给渲染层。
- **不开放本地端口**；唯一网络请求是地图瓦片、可选 GitHub Release 检查、iOS 16 DDI 下载（由 sidecar 执行）。

### 已知坑

- 默认中文 + 高德（GCJ-02）；OSM/Tencent/自定义仍可切。
- 首次 Connect 会触发 iPhone 的 Trust 弹窗（Apple 安全机制）；Windows 上旧配对记录/主机 ID 冲突会导致“不弹窗”，sidecar 会清缓存并用新 HostID 重试一次。
- 打包版才验证真实 `resources/sidecar/paqestra-sidecar.exe`；dev 版默认走 `sidecar/.venv`，可用 `PAQESTRA_PYTHON` / `PAQESTRA_SIDECAR_PATH` 覆盖。
- `ELECTRON_RUN_AS_NODE=1` 会让 Electron 以 Node 启动，Playwright 启动前必须删除该环境变量。
- `data-testid` 是 e2e 契约，改名会破坏测试。

## 2. 模块 B：Python sidecar（`sidecar/`）

### 边界

- 负责：设备发现/配对、lockdown、DDI 挂载、RSD 隧道、legacy/DVT 定位通道、路线引擎、诊断 9 项、SQLite 收藏/设置、日志、异常退出标记。
- 不负责：UI、文件对话框、窗口控制。
- 运行时：Python 3.12（CI 固定 3.12；源码要求 ≥3.10）；PyInstaller onedir 冻结为 `paqestra-sidecar.exe`。

### 入口文件

| 入口 | 作用 |
|---|---|
| `sidecar/paqestra_sidecar/__main__.py` | CLI（`--rpc` / `--data-dir` / `--log-level` / `--version` / `--self-test`），stdio 循环，EOF/SIGTERM 优雅退出并 best-effort clear |
| `sidecar/paqestra_sidecar/rpc.py` | JSON-RPC 分发、参数校验、错误码映射（`-32700…-32000`） |
| `sidecar/paqestra_sidecar/devices.py` | 设备轮询、配对、DDI、隧道、通道、状态机 |
| `sidecar/paqestra_sidecar/location.py` | legacy `DtSimulateLocation` 与 DVT `LocationSimulation` |
| `sidecar/paqestra_sidecar/route_engine.py` | haversine/大圆插值、tick、暂停/停止、单次 clear |
| `sidecar/paqestra_sidecar/diagnostics.py` | 9 项诊断与脱敏报告文本 |
| `sidecar/paqestra_sidecar/storage.py` | SQLite（settings/favorites）+ `state.json` |
| `sidecar/build.py` | PyInstaller onedir 构建（含模块排除与数据收集） |

### 启动命令

```powershell
# 开发（主进程会自动用这个解释器）
cd sidecar
.\.venv\Scripts\python.exe -m paqestra_sidecar --rpc --data-dir <dir>

# 冻结版
.\dist\paqestra-sidecar\paqestra-sidecar.exe --rpc --data-dir <dir>
```

### 自测命令

```powershell
cd sidecar
.\.venv\Scripts\python.exe -m pytest -q            # 302 tests
.\.venv\Scripts\python.exe -m ruff check .
.\.venv\Scripts\python.exe -m ruff format --check .
.\.venv\Scripts\python.exe build.py --clean        # 产出 dist/paqestra-sidecar/
.\dist\paqestra-sidecar\paqestra-sidecar.exe --version
.\dist\paqestra-sidecar\paqestra-sidecar.exe --self-test   # 设备栈 import 自检
# 从仓库根做协议冒烟：
node scripts/rpc-smoke.mjs --exe <abs path to exe>
```

### 通信

- **与主进程**：stdio 行分隔 JSON-RPC 2.0；启动先发 `sidecar.ready`；方法/事件见 `docs/RPC.md`。
- **与 iPhone**：`pymobiledevice3`（usbmux → lockdown → DDI/RSD → DVT/legacy）；Windows 依赖 Apple Mobile Device Service。
- **与数据目录**：`--data-dir` > `PAQESTRA_DATA_DIR` > `%LOCALAPPDATA%\PAQESTRA`；`pacesync.db`（现为 `paqestra.db`）、`logs/`、`state.json`、`ddi/`。
- **退出语义**：stdin EOF / SIGINT / SIGTERM 先 best-effort clear 再退出 0；异常退出写 `state.json` 标记，下次启动发 `state.dirty`。

### 已知坑

- PyInstaller 必须 `--collect-all pytun_pmd3`（wintun.dll）、`--copy-metadata pyimg4`；**不能 exclude pygments**（`service_connection` 顶层 import）。`--self-test` 就是为这些坑加的。
- iOS 17.0–17.3 在 Windows 需要 `tunneld`（管理员）；iOS 17.4+/26 走用户态 RSD。
- DDI 不随包分发，运行时获取；离线时返回 `E_DDI_UNAVAILABLE`。
- 首次配对不弹窗：清本地 `~/.pymobiledevice3` 记录并用新 HostID 重试（`_open_paired_lockdown`）。

## 3. 模块 C：工程化（`scripts/` + `.github/` + `docs/` + 根配置）

### 边界

- 负责：依赖安装、构建、PyInstaller 封装、electron-builder、版本同步、图标生成、SHA256、E2E 截图、CI/Release workflow、README/文档/许可。
- 不负责：业务逻辑；不修改 app/sidecar 源码（只调用其命令）。

### 入口文件

| 入口 | 作用 |
|---|---|
| `package.json`（根） | 所有统一命令：`setup/dev/build/dist/check/test:sidecar/smoke:sidecar/log:save/icons/sha256` |
| `scripts/setup.mjs` | 创建 `sidecar/.venv`、装 pip/npm 依赖 |
| `scripts/build.mjs` | sidecar + 前端（`--dist` 再打包） |
| `scripts/build-sidecar.mjs` | 调 `sidecar/build.py`，校验产物 |
| `scripts/test-sidecar.mjs` | 用 venv 跑 pytest |
| `scripts/save-diagnostic.mjs` | 诊断日志入库（`logs/`，见 AGENTS.md） |
| `.github/workflows/ci.yml` | windows-latest：lint/typecheck/test/ruff/pytest/build/pack/sidecar self-test/e2e |
| `.github/workflows/release.yml` | tag `v*` → 构建、SHA256、GitHub Release |

### 启动/自测命令

```powershell
npm run setup
npm run check                    # lint + format + typecheck + vitest + pytest
npm run build                    # sidecar + 前端
npm run dist                     # 安装包 + 便携 zip
npm run sha256                   # app/dist/sha256.txt
node scripts/sync-version.mjs --check
Get-ChildItem logs | Sort-Object LastWriteTime -Descending | Select-Object -First 1
```

### 通信

- 只通过命令与文件系统协作：构建产物（`sidecar/dist`、`app/out`、`app/dist`）、版本文件（根 `package.json`）与文档。
- CI 与本地使用同一组 npm scripts，避免“CI 命令和本地不一致”。

### 已知坑

- 版本以根 `package.json` 为准，改完跑 `npm run version:sync`。
- 受限网络构建 App 需要 `ELECTRON_MIRROR` / `ELECTRON_BUILDER_BINARIES_MIRROR`（见 DEVELOPMENT）。
- `logs/` 只跟踪 `logs/README.md`；`release/`、`.private/`、`sidecar/.venv` 等均已忽略。
- 截图由 `app/e2e/screenshots.spec.ts` 生成，需先有打包产物。

## 4. 三个模块之间的接口清单

| 方向 | 形式 | 定义位置 | 校验/错误 |
|---|---|---|---|
| Renderer → Main | `ipcRenderer.invoke(channel, args)` | `app/src/shared/channels.ts`、`app/src/shared/ipc.ts` | main `validation.ts` zod；失败返回 `IpcResult.error` |
| Main → Renderer | `webContents.send(channel, payload)` | `CHANNELS.rpcEvent` / `prefsChanged` / `logsEntry` / `shellNavigate` | 类型见 `shared/rpc.ts` |
| Main → Sidecar | 请求 `{jsonrpc,id,method,params}` | `docs/RPC.md`、`shared/rpc.ts` | 参数 zod + Python 校验；超时/崩溃映射 `AppErrorPayload` |
| Sidecar → Main | 通知 `{jsonrpc,method,params}` | `docs/RPC.md` §4 | 主进程统一转 `RpcEvent` |
| Sidecar ↔ iPhone | pymobiledevice3 | `sidecar/paqestra_sidecar/{devices,location}.py` | 错误码表 `errors.py` / `shared/errors.ts` |
| 所有模块 ↔ 数据 | 文件/SQLite | `%LOCALAPPDATA%\PAQESTRA` | `storage.py`、`main/logger.ts` |

## 5. 归属与模块自述

| 模块 | 主要 owner | 自述 |
|---|---|---|
| 主进程/preload/契约/打包/E2E | Lead | [lead.md](modules/lead.md) |
| Renderer（页面/组件/store/i18n/地图） | renderer-dev | `modules/renderer-dev.md` |
| Python sidecar | sidecar-dev | `modules/sidecar-dev.md` |
| 文档/CI/发布 | docs-release | `modules/docs-release.md` |

> 新人上手顺序：本文 → `docs/ARCHITECTURE.md`（原理）→ `docs/DEVELOPMENT.md`（命令）→ `docs/RPC.md`（协议）→ 对应 owner 的自述（坑）。

## 6. 调试日志入库（跨模块约定）

- 所有测试者的诊断报告/日志统一放 `logs/`，格式 `diagnostics-YYYYMMDD-HHMMSS-<tag>.txt`（见 `logs/README.md`）。
- 处理新报告时**先存文件，再只读需要排查的片段**（`AGENTS.md` 有强制流程），避免把整段日志带进主对话上下文。
- `logs/` 已在 `.gitignore` 中，不会进仓库或发布包。
