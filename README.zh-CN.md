# PAQESTRA

**Run with your own rhythm.**

**开源的 Windows iPhone 定位模拟与路线调试工具。**

在你拥有或获得明确授权的 iPhone 上模拟 GPS 坐标、按真实速度回放路线、调试依赖定位的
应用 —— USB 连接、完整的诊断链路、路线编辑与 JSON/GPX/TXT 导入导出、中英双语界面。

[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![CI](https://github.com/paqestra/paqestra/actions/workflows/ci.yml/badge.svg)](https://github.com/paqestra/paqestra/actions/workflows/ci.yml)
![Platform: Windows 10/11 x64](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D4)
[![Latest release](https://img.shields.io/github/v/release/paqestra/paqestra)](https://github.com/paqestra/paqestra/releases)

> [!WARNING]
> **PAQESTRA 是非官方开源项目，与 Apple Inc. 无任何关联，未获得 Apple 的认可、赞助或授权。**
> 仅可在你拥有或获得明确授权的设备上使用，且仅用于合法的开发与测试。
>
> **严禁**用于校园跑代跑、伪造运动数据、刷步数/配速成绩、考试作弊，或任何违反校规、
> 平台规则或法律的行为。由此造成的账号封禁、设备异常、数据丢失、纪律处分或法律责任
> 由使用者自行承担。
>
> [English](README.md) · [完整免责声明](DISCLAIMER.md)

## 目录

- [功能概览](#功能概览) · [截图](#截图) · [环境要求](#环境要求) ·
  [下载与安装](#下载与安装) · [快速开始](#快速开始) · [兼容性](#兼容性) ·
  [诊断](#诊断) · [路线文件](#路线文件) · [常见问题](#常见问题) ·
  [从源码构建](#从源码构建) · [真机测试清单](#真机测试清单发布门禁) ·
  [隐私与安全](#隐私与安全) · [许可证](#许可证)

## 功能概览

PAQESTRA 通过 USB 连接 iPhone，调用 Apple 提供给开发者使用的**定位模拟服务**
（与 Xcode 使用同一套公开机制）：

- **单点定位**：输入经纬度或在地图上点选，`Set` 生效、`Clear` 恢复真实位置。
- **路线模拟**：按 0.5–30 m/s 沿折线移动，支持单次/循环、暂停/继续/停止、实时进度、
  已走距离与 ETA。
- **路线编辑**：地图上点击加点、拖拽、删除、撤销/重做、批量粘贴坐标，导入/导出
  **JSON**、**GPX 1.1**、**TXT**；为地图服务提供 WGS84/GCJ-02/BD-09 转换。
- **诊断优先**：逐项检查链路（iTunes 服务 → USB 信任 → 开发者模式 → DDI → 隧道 →
  定位服务），每项给出 `ok/warn/error`、原因与修复建议；可从设备页或设置页打开，
  一键复制已脱敏报告。
- **默认安全**：停止、断连、sidecar 崩溃、退出应用都会尽力发送一次 `clear`；异常退出后
  下次启动会提示并支持“恢复真实定位”。

所有功能本地完成：无账号、无遥测、无卡密、无自建服务器。唯一的网络请求是地图瓦片、
可选的 GitHub Release 更新检查，以及运行时由开源 Python 工具获取的 Developer Disk
Image（iOS 16 经典 DDI 与 iOS 17/18 personalized 镜像）。

## 截图

| 设备 | 地图工作台 |
| --- | --- |
| ![设备](docs/screenshots/devices.png) | ![地图](docs/screenshots/map.png) |

| 路线 | 模拟 |
| --- | --- |
| ![路线](docs/screenshots/routes.png) | ![模拟](docs/screenshots/simulator.png) |

更多：[诊断](docs/screenshots/diagnostics.png)、[日志](docs/screenshots/logs.png)、
[设置](docs/screenshots/settings.png)、[关于](docs/screenshots/about.png)、
[首启免责声明](docs/screenshots/disclaimer.png)。截图清单与生成方式见
[docs/screenshots/README.md](docs/screenshots/README.md)。

## 功能清单

### 设备管理

- 自动 + 手动刷新 USB 设备（依赖 Apple Mobile Device Service）。
- 设备卡显示名称、型号、iOS 版本、连接方式。
- 连接/断开，显示信任状态、开发者模式、DDI、隧道状态与当前定位通道。
- 可列出多台设备；同一时间只对一台设备模拟，界面明确标注目标设备。

### 定位与模拟

- 单点 `Set` / `Clear`（地图点选或手动输入）。
- 路线模拟：速度 0.5–30 m/s、循环、暂停/继续/停止、tick 可调（默认 1000 ms，
  界面 200–5000 ms，协议上限 60000 ms）、进度/已走/剩余/ETA。
- iOS 16 及以下：`DtSimulateLocation` 传统通道（需挂载 DDI，运行时获取）。
- iOS 17 及以上：DVT `LocationSimulation` 通道（经 RSD 隧道；17.4+ 用户态无需 root）。
- 停止、断连、sidecar 崩溃、退出应用时尽力 `clear`；异常退出后有 dirty-state 提示。

### 地图与路线

- Leaflet 地图，默认 OpenStreetMap 瓦片，attribution 常显。
- 点击加点、拖拽移动、删除、撤销/重做、清空，显示折线距离。
- 点列表编辑、批量粘贴 `lat,lng`，导入/导出 JSON / GPX 1.1 / TXT。
- 渲染进程内实现 WGS84 ↔ GCJ-02 ↔ BD-09 转换（有单测）。内置 OpenStreetMap、高德、
  腾讯瓦片无需 Key；自定义瓦片模式支持自己的 URL 模板与可选 Key；**不内置任何地图 Key**。

### 收藏、日志、设置

- 收藏常用位置（地图页）与路线（路线页），保存在本地 SQLite。
- 日志页：级别过滤、清空、导出 zip（UDID 已脱敏）。
- 设置：语言（中/英）、主题（亮/暗/跟随系统）、单位、默认速度、tick、地图 provider/key、
  更新检查、托盘/关闭行为、开机启动。
- 关于页：版本/构建信息、GPL 许可证、第三方许可、免责声明。

### Windows 集成

- 无边框窗口 + 自绘标题栏、单实例锁、系统托盘（打开/退出）、可选关闭到托盘与开机启动。
- NSIS 按用户安装（无需管理员）与便携版 zip。

## 环境要求

| 项目 | 说明 |
| --- | --- |
| 操作系统 | Windows 10 / 11，**x64** |
| iTunes | **经典 iTunes**（apple.com 下载），提供 Apple Mobile Device Service。Microsoft Store 的“Apple Devices”**不支持** USB 设备发现 |
| 设备 | **iOS 16 / 17 / 18** 的 iPhone，USB 连接 |
| 信任 | 解锁 iPhone，弹窗中点“信任”并输入锁屏密码 |
| 开发者模式 | iOS 16+ 均需开启（设置 → 隐私与安全性 → 开发者模式 → 打开 → 重启） |
| iOS 16 | 需挂载 DDI，运行时自动获取（首次需联网；不随安装包分发） |
| iOS 17.0–17.3（Windows） | 需要以管理员运行 `tunneld` 及其驱动；iOS 17.4+ 无需额外组件 |
| 数据目录 | `%LOCALAPPDATA%\PAQESTRA`（首次启动自动创建） |

## 下载与安装

1. 打开 [Releases](https://github.com/paqestra/paqestra/releases) 页面。
2. 下载任一：
   - `PAQESTRA-Setup-<version>.exe` —— 按用户安装，**无需管理员权限**；
   - `PAQESTRA-<version>-portable.zip` —— 解压到可写目录，运行 `PAQESTRA.exe`。
3. 用 `sha256.txt` 校验下载文件：

   ```powershell
   Get-FileHash .\PAQESTRA-Setup-1.0.0.exe -Algorithm SHA256
   # 与 sha256.txt 中对应行比对
   ```

4. 运行。**1.0 未做代码签名**，Windows SmartScreen 可能提示“Windows 已保护你的电脑”：
   仅在来源为官方 Releases 且校验和一致时，点击“更多信息 → 仍要运行”。

卸载时会询问是否保留 `%LOCALAPPDATA%\PAQESTRA`（收藏、路线、设置与日志）。

## 快速开始

1. **安装经典 iTunes**（如未安装），确认 **Apple Mobile Device Service** 正在运行
   （`services.msc`）。
2. **USB 连接 iPhone**，解锁并点“信任”，输入密码。
3. **开启开发者模式**（iOS 16+ 均需；iOS 17/18：设置 → 隐私与安全性 → 开发者模式 →
   打开 → 重启 → 确认）。
4. **启动 PAQESTRA**，同意首启免责声明，进入**设备**页，选中设备 → **连接**。
5. 若失败，打开**诊断**（设备页或设置页）按提示修复。检查顺序：Apple 服务 → USB →
   信任 → 开发者模式 → DDI → 隧道 → 定位服务 → 数据目录。
6. **单点**：打开**地图**，点选位置（或输入坐标）后按 **Set**，用 Apple 地图确认；
   按 **Clear** 恢复真实定位。
7. **路线**：打开**路线**页，添加点或导入 GPX/JSON/TXT，再到**模拟**页选择速度开始
   （0.5–30 m/s，更新间隔 200–5000 ms）；HUD 上可暂停/继续/停止，停止会恢复真实定位。
8. **仅 iOS 17.0–17.3（Windows）**：连接前先以管理员启动 `tunneld`，否则会出现
   `E_TUNNEL_NOT_SUPPORTED`。

## 兼容性

按 iOS 版本实现的定位通道。仓库不宣称未经真机验证的结果；每个 Release 会在发布说明中
记录实际测试过的配置。sidecar 的协议接口与生命周期由使用模拟设备后端的自动化测试覆盖，
但下表中的真机路径**尚未在真实设备上验证**，均标注“需真机验证”。

| iOS | 通道 | 前提 | 状态 |
| --- | --- | --- | --- |
| 16.x | `legacy`（`DtSimulateLocation`） | 信任 + 开发者模式 + DDI（自动获取） | 已实现；需真机验证 |
| 17.0–17.3 | `dvt`（`LocationSimulation`） | 开发者模式 + Windows 上管理员运行的 `tunneld` 及驱动 | 已实现；需真机验证 |
| 17.4–17.x | `dvt` | 开发者模式 + 用户态 RSD 隧道 | 已实现；需真机验证 |
| 18.x | `dvt` | 开发者模式 + 用户态 RSD 隧道 | 已实现；需真机验证 |
| <= 15、>= 19 | — | — | 不支持（`E_IOS_UNSUPPORTED`） |

1.0 的其他限制：仅 USB（不支持 Wi-Fi 发现）、仅 Windows x64、无代码签名、无自动更新
（仅打开 Release 页面）。

## 诊断

诊断页（从设备页或设置页打开）逐项检查并返回 `ok` / `warn` / `error` / `skipped`，
附原因与修复建议：

1. **sidecar** —— Python 服务及其运行时；
2. **service** —— Apple Mobile Device Service / usbmuxd；
3. **USB** —— 设备是否可见；
4. **trust** —— 配对信任状态；
5. **developer_mode** —— iOS 17+ DVT 必需；
6. **ddi** —— Developer Disk Image（iOS 16 及以下）；
7. **tunnel** —— iOS 17+ 的 RSD 隧道；
8. **location_service** —— 定位模拟服务是否可达；
9. **data_dir** —— `%LOCALAPPDATA%\PAQESTRA` 是否可写。

报告为纯文本，UDID 已脱敏为 `***abcd`，可复制或保存后贴到 issue。
错误码对照见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

## 路线文件

路线在渲染进程导入/导出，文件中始终使用 **WGS84** 坐标；只有地图显示时才做
GCJ-02/BD-09 转换。

**JSON**

```json
{
  "name": "示例路线",
  "points": [
    { "lat": 37.3349, "lng": -122.009 },
    { "lat": 37.3351, "lng": -122.0087 }
  ],
  "speedMps": 5,
  "createdAt": "2026-10-31T00:00:00.000Z"
}
```

**GPX 1.1**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="PAQESTRA">
  <trk>
    <name>示例路线</name>
    <trkseg>
      <trkpt lat="37.3349" lon="-122.0090"><ele>10</ele></trkpt>
      <trkpt lat="37.3351" lon="-122.0087"><ele>11</ele></trkpt>
    </trkseg>
  </trk>
</gpx>
```

模拟器不使用高程（`<ele>`）和时间（`<time>`）：导入时忽略，导出只包含经纬度；
无 `<trk>` 但含 `<wpt>` 的文件也可导入。

**TXT** —— 每行 `lat,lng`，允许空行与 `#` 注释：

```
# 纬度,经度（WGS84）
37.3349,-122.0090
37.3351,-122.0087
```

限制：2–10 000 个点，相邻点距离 > 0.5 m，坐标范围 `[-90, 90]`/`[-180, 180]`，
使用 6 位小数。

## 常见问题

**这是 Apple 官方工具吗？**
不是。PAQESTRA 是独立开源项目，与 Apple 无关联。它通过开源库 pymobiledevice3 使用
Xcode 同款开发者定位模拟服务。

**支持 Wi-Fi 连接吗？**
1.0 不支持，请用 USB。Wi-Fi 发现是后续可能的功能，见 [CHANGELOG.md](CHANGELOG.md)。

**提示“Apple Mobile Device Service 不可用”怎么办？**
安装 apple.com 的经典 iTunes；Microsoft Store 的“Apple Devices”不提供用于 USB 发现的服务。

**iOS 16 为什么要 DDI？**
传统定位服务需要先挂载 Developer Disk Image。PAQESTRA 会在运行时通过公开工具获取并
缓存，安装包内不包含 DDI。

**iOS 17.0–17.3 提示隧道不支持怎么办？**
Windows 上这些版本需要以管理员运行 `tunneld`（含驱动），或升级到 iOS 17.4+；
17.4+ 使用用户态隧道，无需管理员。

**SmartScreen 为什么报警？**
1.0 二进制未做代码签名。运行前请用 `sha256.txt`（或 Release 页面）校验 SHA-256。

**数据保存在哪里？**
`%LOCALAPPDATA%\PAQESTRA`：`preferences.json`、`paqestra.db`（设置与收藏）、
`state.json`（崩溃标记）、`logs/`、`ddi/` 缓存。

**能用于越狱设备或绕过反作弊吗？**
不能。PAQESTRA 只使用公开的开发者服务，不实现越狱特性、反检测、拟真抖动或反作弊绕过。

**能用于校园跑代跑或刷运动数据吗？**
不能，明确禁止，见 [DISCLAIMER.md](DISCLAIMER.md)。PAQESTRA 是开发测试工具。

## 从源码构建

环境：Node.js **>= 20.19**、Python **3.12**（源码支持 3.10+）、Git；真机测试需要经典 iTunes。

```powershell
git clone https://github.com/paqestra/paqestra.git
cd paqestra
npm run setup      # 安装 app 依赖 + sidecar/.venv（锁定 pymobiledevice3）
npm run dev        # 开发模式（Vite HMR）
npm run check      # lint + typecheck + Vitest + pytest
npm run build      # 构建 sidecar 与前端
npm run dist       # 生成 NSIS 安装包与便携 zip（app/dist）
```

其他命令：`npm run test:e2e`（Playwright，mock sidecar）、`npm run icons`、
`npm run version:sync`、`npm run sha256`。完整命令、环境变量与真机测试清单见
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

文档：[RPC 协议](docs/RPC.md)、[架构](docs/ARCHITECTURE.md)、
[开发](docs/DEVELOPMENT.md)、[故障排查](docs/TROUBLESHOOTING.md)、
[发布流程](docs/RELEASE.md)、[贡献指南](CONTRIBUTING.md)、[安全策略](SECURITY.md)。

## 真机测试清单（发布门禁）

自动化测试覆盖路线引擎、RPC 契约与渲染工具函数，但设备行为必须在发布前真机验证。
完整矩阵见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#11-real-device-test-checklist-before-a-release)，
最低门禁为：

**iOS 16 设备（legacy 通道）**

- [ ] USB 发现设备、已信任、开发者模式开启、DDI 挂载成功。
- [ ] `Set` 生效；`Clear` 恢复真实定位。
- [ ] 1 km 路线、5 m/s：进度/ETA 误差 < 2%，暂停/继续/停止正常，停止只 clear 一次。
- [ ] 运行中拔线：模拟停止且设备恢复真实定位；运行中退出应用，重开后出现
      dirty-state 恢复提示。

**iOS 17/18 设备（DVT 通道）**

- [ ] 开发者模式开启，RSD 隧道到 `up`，定位服务 `ok`。
- [ ] `Set`/`Clear` 正常；路线模拟可运行，停止恢复真实定位。
- [ ] 运行中拔线能干净停止；iOS 17.0–17.3 未启动 `tunneld` 时显示
      `E_TUNNEL_NOT_SUPPORTED` 及管理员/tunneld 指引。

**环境**

- [ ] 未安装 iTunes 的干净机器能看到服务修复指引。
- [ ] 安装包在非管理员账户可用；便携版可从可写目录运行。

发布说明中不得宣称未实测的结果，未测项标注“需真机验证”。

## 隐私与安全

- 无遥测、无账号、无统计、无卡密/付费功能。
- 不开放本地端口：界面与 Python sidecar 仅通过 stdio JSON-RPC 通信；渲染进程启用
  `contextIsolation`、禁用 `nodeIntegration`、严格 CSP，所有 IPC 参数经 schema 校验。
- 日志、诊断与复制文本中 UDID 只保留后 4 位（`***abcd`）。
- 出站请求仅：地图瓦片、可选的 GitHub Release 检查、pymobiledevice3 获取 DDI。
- 安全问题请按 [SECURITY.md](SECURITY.md) 私密报告。

## 许可证

PAQESTRA 以 **GNU General Public License v3.0 or later**（GPL-3.0-or-later）发布。
这是核心 Python 依赖 `pymobiledevice3`（GPL-3.0-or-later）的要求。

- 完整许可证文本：[LICENSE](LICENSE)
- 第三方组件、版本、许可证与源码链接：[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
- 发布二进制对应的源码：本仓库同一 tag
  （`https://github.com/paqestra/paqestra/tree/v<version>`）。

## 免责声明

PAQESTRA 是独立的开源开发/测试工具，与 Apple Inc. 无关联。仅可在你拥有或获得明确授权的
设备上使用。严禁校园跑代跑、伪造运动数据、刷成绩、考试作弊及其他违规用途。本软件按
“现状”提供，不提供任何担保，使用后果由使用者自行承担。完整内容见
[DISCLAIMER.md](DISCLAIMER.md)。

## 致谢

PAQESTRA 建立在优秀的开源工作之上：

- [pymobiledevice3](https://github.com/doronz88/pymobiledevice3) —— iOS 设备、DDI、
  隧道与 DVT 协议库（GPL-3.0-or-later）。
- [Electron](https://www.electronjs.org/)、[React](https://react.dev/)、
  [Vite](https://vite.dev/)、[electron-vite](https://electron-vite.org/)。
- [Ant Design](https://ant.design/) —— UI 组件与图标（MIT）。
- [Leaflet](https://leafletjs.com/) —— 地图渲染（BSD-2-Clause）；瓦片数据 ©
  OpenStreetMap contributors。
- [i18next](https://www.i18next.com/)、[zustand](https://zustand.docs.pmnd.rs/)、
  [zod](https://zod.dev/)、[fflate](https://github.com/101arrowz/fflate) 以及
  [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) 中列出的其他库。

## 参与贡献

欢迎提交 Issue 与 Pull Request。开发环境、提交规范、测试要求与许可证规则见
[CONTRIBUTING.md](CONTRIBUTING.md)，并请遵守[行为准则](CODE_OF_CONDUCT.md)。
涉及设备的改动请附真机验证矩阵。
