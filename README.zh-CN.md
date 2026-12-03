# PAQESTRA

> Run with your own rhythm.

**在 Windows 上把 Apple 设备的定位搬到你想要的地方（iPhone 已验证，iPad 未验证）。** 点一下地图，或者在电脑上画一条路线，让手机按速度走完——不用抱着手机满校园跑。

![PAQESTRA 演示：设备连接、路线编辑与位置模拟](./assets/paqestra-demo.gif)

[![License](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20(tested)-lightgrey.svg)]()
[![iOS](https://img.shields.io/badge/iOS-16--26-lightgrey.svg)]()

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

## 适用范围与安全使用

- **只适用于 Apple 设备**：iPhone 已验证；iPad 可能可用但尚未验证。支持运行
  iOS 16–26 的 Apple 移动设备；不支持 Android，也不支持 iOS 15 及更早或
  iOS 27 及更新版本。
- **只在 Windows 上测试过**：本项目只在 **Windows 10/11 x64** 上开发和实测；
  macOS、Linux 未测试，不提供支持，也不保证能运行。
- **真机验证有限**：目前只验证过 iPhone 15 Pro Max（iOS 26.6.2）和
  iPhone 16 Pro Max（iOS 26.2.1）。其他型号和 iOS 版本（尤其 iOS 16、
  iOS 17.0–17.3、iOS 18）需要自行验证。
- ✅ 适合：开发、测试、调试定位相关功能，做 demo，验证自己的 App。
- ❌ **不支持、不授权任何欺诈或违法用途**：校园跑代跑、刷步数/成绩、考试作弊、
  伪造打卡、冒充他人位置等都不行。模拟结果不代表真实位置、运动或无线环境，
  不应作为实际到场、考勤或运动成绩的证明。
- ⚠️ 开发者模式、开发者镜像（DDI）、RSD 隧道和 USB 调试属于系统级接口，可能影响
  设备稳定性与数据安全。请只使用你有权操作的设备，并提前备份重要数据。
- ⚠️ 结束模拟请按顺序：**停止模拟 → 清除定位 → 断开连接 → 再拔线**。
- 地图与第三方服务受其各自条款约束，展示时请保留来源与署名。
- 不收集账号、不做遥测；设置和收藏只保存在本机。反馈问题时请勿公开密码、令牌、
  完整 UDID、序列号或个人轨迹。

> 完整条款见 [DISCLAIMER.md](DISCLAIMER.md)。使用即表示你自行承担相关风险，
> 并确认使用方式符合所在学校、单位、平台规则和当地法律。

---

## 快速开始

**需要**：Windows 10/11 x64 + iPhone / iPad（**iOS 16–26**；iPhone 已实测 iOS 26.6.2 / 26.2.1，iPad 未验证）+ 能传数据的 USB 线。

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

- **非官方**项目，与 Apple 无关；**只适用于 Apple 设备，且只在 Windows 10/11 x64 上测试过**。
- 不收集任何数据、不要登录、没有会员。只有地图瓦片和可选的 GitHub 更新检查会联网。
- GPL-3.0-or-later，可自由使用、修改、再分发（分发时需同样开源）。

完整的安全使用范围、平台限制与免责声明见 [DISCLAIMER.md](DISCLAIMER.md) 与 [LICENSE](LICENSE)。
