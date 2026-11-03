# 模块自述：Lead（主进程 / 集成 / 打包）

1. **我负责什么**：Electron 主进程与 preload、`app/src/shared` 契约、构建/打包脚本、Playwright E2E、版本与发布集成；以及跨模块的接口裁决。
2. **入口在哪**：`app/src/main/index.ts`（窗口、托盘、单实例、IPC 注册、sidecar 监管）、`app/src/preload/index.ts`（contextBridge 白名单）、`app/src/shared/{types,rpc,ipc,errors,channels}.ts`（唯一契约）。
3. **怎么启动**：仓库根 `npm run dev`（开发）；`npm run build`（sidecar + 前端）；`npm run dist`（安装版 + 便携 zip）。
4. **怎么单独测**：`cd app` → `npm run lint`、`npm run typecheck`、`npm run test`；E2E：`npx playwright test`（需先 `npm run build`，packaged 用例需先 `npm run dist`）。
5. **已知的坑**：主进程用 `@shared` 别名打包；sidecar 退出要 best-effort clear 并自动重启（30s 内 3 次）；IPC 参数全部 zod 校验；`window.paqestra` 是唯一渲染层入口。
6. **二次坑**：Playwright 环境若继承 `ELECTRON_RUN_AS_NODE=1` 必须删除；packaged 用例才验证真实 sidecar，dev 用例走 `app/e2e/stub-sidecar.mjs`。
7. **交付边界**：`app/out`、`app/dist`、`sidecar/dist`、`release/`、`logs/` 都不入库；版本以根 `package.json` 为准。
8. **日志约定**：测试者诊断报告存 `logs/`（见 `logs/README.md` 与 `AGENTS.md`），主对话只读最新文件、不整段复述。
