# PAQESTRA

> Run with your own rhythm.

**在 Windows 上把 iPhone 的定位搬到你想要的地方。** 点一下地图，或者在电脑上画一条路线，让手机按速度走完——不用抱着手机满校园跑。

[![License](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-lightgrey.svg)]()
[![iOS](https://img.shields.io/badge/iOS-17.4%2B-lightgrey.svg)]()

[English](README.md) | 简体中文

![设备页](docs/screenshots/devices.png)

---

## 为什么做这个

做跑步、地图、打卡类 App 的时候，测定位是最磨人的一环：不想真的跑三公里，又得验证"进入某个区域会触发什么"。

现成的方案只有两种：命令行库（`pymobiledevice3`，学生不会用），或者付费闭源软件（贵、不开源、要账号）。中间那块"Windows + iPhone + 中文 + 免费"是空的。

所以写了这个。它把最难的那部分——**为什么连不上**——做成了产品：9 项诊断检查会告诉你卡在哪一环。

---

## 能做什么

- **单点定位**：地图上点一下，`Set location` / `Clear location`
- **路线模拟**：0.5–30 m/s、循环、暂停/继续、实时进度和 ETA
- **路线编辑**：地图标点、拖拽、撤销/重做、批量粘贴坐标、JSON / GPX / TXT 导入导出
- **地图**：高德（默认）/ 腾讯 / OpenStreetMap / 自定义瓦片
- **诊断**：9 项链路检查 + 修复建议 + 脱敏报告
- **完全离线**：无账号、无服务器、无遥测

## 不能做什么（先说清楚）

- ❌ **不做刷步数、代跑、打卡作弊**，也不提供这类用途的支持
- ❌ 不改 IP、不注入 App、不劫持网络，只发送系统级定位模拟指令
- ❌ 不支持 Android / macOS

> 这是一个开发测试工具。请只在自己的手机或明确授权的设备上使用。

---

## 快速开始

**需要**：Windows 10/11 + iPhone（**iOS 17.4 或更高**，已在 iOS 26 上实测）+ 能传数据的 USB 线。

1. **装软件** — 到 [Releases](../../releases) 下载安装版或便携版
2. **插线并信任** — 手机解锁，弹窗点「信任」
3. **开开发者模式** — 设置 → 隐私与安全性 → 开发者模式（默认隐藏，可用爱思助手触发一次）→ 重启确认
4. **连接** — 等「信任状态」「开发者模式」变绿，点「连接」
5. **标点** — 地图页找位置标点 → 路线页「保存到收藏」
6. **模拟** — 模拟页选路线，设好速度（中途不能改），点开始

> ⚠️ **结束时**：先点「停止模拟」→ 设备页「断开」→ 最后再拔线。

📖 完整图文教程（含连接失败怎么提 issue）：**[docs/GETTING-STARTED.zh-CN.md](docs/GETTING-STARTED.zh-CN.md)**

---

## 截图

| 设备 | 地图 |
| --- | --- |
| ![设备](docs/screenshots/devices.png) | ![地图](docs/screenshots/map.png) |

| 路线 | 模拟 |
| --- | --- |
| ![路线](docs/screenshots/routes.png) | ![模拟](docs/screenshots/simulator.png) |

| 诊断 |
| --- |
| ![诊断](docs/screenshots/diagnostics.png) |

---

## 常见问题

**设备页一直是空的？**
确认装的是 **iTunes 经典版**（不是微软商店的 "Apple Devices"）；`services.msc` 里看 **Apple Mobile Device Service** 是否在运行；换根数据线 / 换个 USB 口；手机要解锁并点信任。

**点连接报错 / 卡住？**
打开 **诊断** 页，按红色那一项的提示处理。最常见的是没信任、没开开发者模式。

**杀毒软件报毒？**
没买代码签名证书，可能被误报。可以加白名单；不放心就从源码自己构建（见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)）。

**停止后定位没恢复？**
重新连上，点「清除定位」。软件异常退出的话，下次启动会有恢复横幅。

更多问题见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

---

## 从源码构建

```powershell
npm run setup    # 装依赖（Node 20.19+ / Python 3.12）
npm run dev      # 开发模式
npm run build    # 构建
npm run dist     # 打包安装版 + 便携版
```

架构与协议：[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、[docs/RPC.md](docs/RPC.md)、[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)

---

## 许可证与说明

- **非官方**项目，与 Apple 无关。
- 不收集任何数据、不要登录、没有会员。只有地图瓦片和可选的 GitHub 更新检查会联网。
- GPL-3.0-or-later，可自由使用、修改、再分发（分发时需同样开源）。

见 [DISCLAIMER.md](DISCLAIMER.md) 与 [LICENSE](LICENSE)。
