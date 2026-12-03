# Safety, Scope & Disclaimer / 安全使用与免责声明

PAQESTRA is an unofficial, open-source tool for **Apple device location testing
on Windows** (iPhone verified; iPad unverified). It is **not affiliated with, endorsed by, or sponsored by Apple Inc.**
Use it only on an Apple device you own or are explicitly authorized to test.

PAQESTRA 是面向 **Windows + Apple 设备**的非官方开源定位测试工具，**与 Apple Inc.
没有关系**。请只在你自己的、或获得明确授权的 Apple 设备上使用。

---

## 适用范围 / Platform scope

- **只适用于 Apple 移动设备**：iPhone 已验证；iPad 可能可用但尚未验证。支持运行
  iOS 16–26 的 Apple 移动设备；不支持 Android，也不支持 iOS 15 及更早或
  iOS 27 及更新版本。
- **只在 Windows 上测试过**：本项目只在 **Windows 10/11 x64** 上开发和测试；
  macOS、Linux 未测试，不提供支持，也不保证能运行。
- **真机验证有限**：目前只在 iPhone 15 Pro Max（iOS 26.6.2）和
  iPhone 16 Pro Max（iOS 26.2.1）上完成过实机连接与定位验证。iPad、其他
  iPhone 型号和 iOS 版本（尤其 iOS 16、iOS 17.0–17.3、iOS 18）需要自行验证。
- 需要 Apple Mobile Device Service、支持数据传输的 USB 线，以及手机上的
  “信任此电脑”授权；iOS 16+ 还需要开启开发者模式。

**EN.** Apple mobile devices only: iPhone is tested; iPad may work but is
unverified. Supported system range is iOS 16–26. Windows 10/11 x64 is the only tested platform;
macOS and Linux are untested and unsupported. Real-device verification is
limited to iPhone 15 Pro Max (iOS 26.6.2) and iPhone 16 Pro Max (iOS 26.2.1).
Other models and iOS versions are unverified.

---

## 安全使用 / Safe use

- 本项目面向**自有应用**或**已获得明确授权的**开发、调试和测试。模拟结果不代表
  真实位置、运动或无线环境，**不应作为实际到场、考勤或运动成绩的证明**。
- **不支持、不授权任何欺诈或其他违法用途**。请勿用于校园跑代跑、刷步数/成绩、
  考试作弊、伪造打卡、冒充他人位置等场景。
- 开发者模式、开发者磁盘映像（DDI）、RSD 隧道和 USB 调试都属于系统级接口，
  **可能影响设备稳定性与数据安全**。请只使用你有权操作的设备，并提前备份重要数据。
- 结束模拟时按顺序操作：**停止模拟 → 清除定位 → 断开连接 → 再拔数据线**。
  异常退出后请重新连接并清除定位，必要时重启手机。
- 地图与第三方服务受其各自的条款和许可证约束；展示地图时请保留相应的来源与署名。
- 本项目不收集账号，也不做遥测；设置和收藏只保存在本机。反馈问题时请勿公开密码、
  访问令牌、完整 UDID、序列号或个人轨迹。

**EN.** Intended only for development, QA and testing of your own apps or devices
you are explicitly authorized to test. Simulated results do not represent real
presence, movement or radio conditions and must not be used as proof of
attendance, check-in or athletic performance. Fraud, cheating, fake check-ins,
paid “running errand” services and any unlawful use are not supported or
authorized. Developer Mode, Developer Disk Images, RSD tunnels and USB debugging
touch system-level interfaces and may affect device stability or data safety;
back up important data and only use devices you are allowed to operate.

---

## 风险与后果自负 / Assumption of risk

软件按“现状”提供，不承诺一定能用、不出错、不伤设备。因使用本软件导致的账号封禁、
设备异常、数据丢失、保修失效、学校/单位纪律处分、法律纠纷或其它后果，
**由使用者自行承担**；作者与贡献者不承担任何责任。使用前请自行确认你的使用方式
是否符合所在学校、单位、平台规则和当地法律。

**EN.** Provided “as is”, without warranty of any kind. Account bans, device
issues, data loss, voided warranties, disciplinary action, legal disputes or any
other consequences are the user's responsibility. The authors and contributors
accept no liability. You are responsible for confirming that your use complies
with your school, employer, platform terms and local law.

---

## 其它 / Misc

- 不收集数据、不需要账号、没有付费功能；只有地图瓦片和可选的 GitHub 更新检查会联网。
- 不内置、不分发 Apple 的开发者镜像、字体、图标等素材。
- 使用本软件不代表 Apple 认可，也不要用 Apple 的商标做宣传。

**EN.** No telemetry, accounts or paid features. Only map tiles and the optional
update check go online. No Apple assets are bundled or distributed. This project
does not claim Apple endorsement.

---

另见 / See also: [README.md](README.md) · [LICENSE](LICENSE) ·
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
