# Renderer 模块自述（renderer-dev）

**负责范围**：`app/src/renderer/**` —— React 18 + Ant Design 5 的全部页面与组件、zustand store、i18n（en/zh-CN）、主题 token/亮暗跟随、Leaflet 地图与路线编辑，以及 `lib/` 纯函数单测（Vitest/jsdom，约 100 个用例）。写作用域仅此目录。

**入口**：`app/src/renderer/src/main.tsx`（挂载 i18n/ConfigProvider/RouterProvider）→ `App.tsx`（路由 `/devices /map /routes /simulator /logs /settings /about`）；全局事件订阅在 `stores/bootstrap.ts`（由 App 单次启动）；页面在 `pages/`，地图核心在 `components/MapView.tsx`（直接用 leaflet 命令式 API）。

**单独测试**（在 `app` 目录）：`npx tsc --noEmit -p tsconfig.web.json`；`npx vitest run`；`npx eslint src/renderer --max-warnings 0`；`npx prettier --check src/renderer`（改完先 `npx prettier --write src/renderer`）。

**已知的坑**：

- 默认界面语言是 `zh-CN`、默认地图 provider 是 `amap`（GCJ-02），写断言/截图时不要按英文 + OSM 预期；设置会持久化到 prefs/settings。
- i18next 的 `t()` 插值不能用 `lng` 这类保留参数名（会被当作语言选项），坐标请用 `latValue/lngValue`。
- `window.paqestra.onEvent` 只能在 `App`/`bootstrap` 订阅一次，StrictMode 双挂载要用 ref guard，重复订阅会重复处理 `sim.progress`/`error`。
- `data-testid` 是与 Lead 的 Playwright e2e 契约，改名/删除前先同步；地图 attribution 必须常显。
- 地图直接用 Leaflet（`components/MapView.tsx`），不要再引入 react-leaflet（Hippocratic-2.1 与 GPL-3.0 不兼容）。
