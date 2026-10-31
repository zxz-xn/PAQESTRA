# PAQESTRA RPC 协议规范（v1）

本文档是 Electron 主进程与 Python sidecar 之间通信的**规范来源**。TypeScript 侧类型定义在
`app/src/shared/rpc.ts`、`app/src/shared/types.ts`，Python 侧镜像在
`sidecar/paqestra_sidecar/models.py`。

## 1. 传输

- 主进程 `child_process.spawn` 启动 sidecar 可执行文件（开发环境为 `python -m paqestra_sidecar`，
  打包后为 `resources/sidecar/paqestra-sidecar(.exe)`）。
- 使用 **stdio**：主进程写子进程 `stdin`，读子进程 `stdout`；`stderr` 只用于崩溃诊断，按行写入日志。
- 消息格式：**UTF-8、单行 JSON、以 `\n` 分隔**。单行上限 **8 MiB**，超限视为协议错误并重启 sidecar。
- **不开放任何本地 TCP 端口。**
- 编码 JSON-RPC 2.0：请求必须有 `id`；事件通知不得带 `id`；`jsonrpc` 固定 `"2.0"`。
- 主进程为每个请求分配自增整数 `id`；单请求超时 **120 s**（设备类方法 240 s），超时后返回
  `E_TIMEOUT` 并将该 id 标记为已废弃，迟到响应直接丢弃。
- 启动后 sidecar 必须首先发送 `sidecar.ready` 通知；主进程在 20 s 内未收到则视为启动失败并重启。

## 2. 错误模型

响应错误对象：

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "error": {
    "code": -32000,
    "message": "Device is not trusted",
    "data": {
      "code": "E_DEVICE_NOT_TRUSTED",
      "message": "Device is not trusted",
      "hint": "Unlock the iPhone and tap Trust when asked, then retry.",
      "detail": "lockdown handshake failed: PairingDialogResponsePending",
      "retriable": true
    }
  }
}
```

标准 JSON-RPC 错误码：`-32700` 解析错误、`-32600` 非法请求、`-32601` 方法不存在、`-32602`
参数非法（`data.code` 为 `E_INVALID_PARAMS`）、`-32603` 内部错误。应用错误统一使用 `-32000`，
`data` 必须是 `AppErrorPayload`。

错误码含义见 `app/src/shared/errors.ts`：

| code | 含义 | 典型修复 |
|---|---|---|
| `E_SERVICE_UNAVAILABLE` | Apple Mobile Device Service / usbmuxd 不可用 | 安装或修复 iTunes（经典安装包） |
| `E_DEVICE_NOT_FOUND` | 指定 UDID 的设备不可见 | 重新插拔、检查线缆、刷新设备 |
| `E_DEVICE_NOT_TRUSTED` | 设备未信任本机 | 解锁后在设备上点“信任” |
| `E_DEVELOPER_MODE_DISABLED` | 开发者模式未开启（iOS 16+ 会在连接准备阶段检查） | 设置 → 隐私与安全性 → 开发者模式 |
| `E_DDI_UNAVAILABLE` | 无法获得 Developer Disk Image | 联网后重试，或手动放入 DDI |
| `E_DDI_MOUNT_FAILED` | DDI 挂载失败 | 重启设备 / 重新插拔后重试 |
| `E_TUNNEL_FAILED` | RSD 隧道建立失败 | 见诊断页；iOS 17.0–17.3 需 tunneld |
| `E_TUNNEL_NOT_SUPPORTED` | 当前系统/版本无法建立隧道 | 升级 iOS 到 17.4+，或使用管理员 tunneld |
| `E_IOS_UNSUPPORTED` | iOS 版本不在支持范围 | 查看兼容矩阵 |
| `E_LOCATION_SERVICE_UNAVAILABLE` | 定位模拟服务不可达 | 查看诊断页定位服务项 |
| `E_SIM_ALREADY_RUNNING` / `E_SIM_NOT_RUNNING` | 模拟状态机冲突 | 刷新状态 / 停止后重试 |
| `E_INVALID_ROUTE` | 路线为空、过短或含非法坐标 | 检查点位数量和范围 |
| `E_DEVICE_DISCONNECTED` | 运行中设备断开 | 重新连接设备后重新开始 |
| `E_TIMEOUT` / `E_CANCELLED` | 操作超时 / 取消 | 重试 |
| `E_IO` / `E_DB` | 文件或数据库错误 | 检查数据目录权限与磁盘空间 |
| `E_SIDECAR_UNAVAILABLE` / `E_SIDECAR_CRASHED` | sidecar 未就绪 / 崩溃 | 自动重启；持续失败时导出日志 |
| `E_INTERNAL` | 未归类的内部错误 | 导出日志并反馈 |

## 3. 请求方法

`params` 为 `undefined` 表示可省略。返回值为 `result`。

### 3.1 应用

| 方法 | params | result |
|---|---|---|
| `app.version` | – | `{version, protocolVersion, sidecarVersion, pythonVersion, platform, dataDir}` |
| `app.ping` | – | `{pong: true, uptimeMs}` |
| `app.info` | – | `AppInfo`（主进程填充，sidecar 返回其自身信息） |

### 3.2 设备

| 方法 | params | result |
|---|---|---|
| `device.list` | – | `{devices: DeviceInfo[], service: {available, detail}}` |
| `device.info` | `{udid}` | `DeviceStatus` |
| `device.connect` | `{udid}` | `DeviceStatus`（准备 DDI/隧道并探测定位通道） |
| `device.disconnect` | `{udid}` | `{ok: true}`（释放该设备的隧道与句柄） |

`DeviceInfo`: `{udid, name, model:{identifier,name,productType}, iosVersion, connection:"usb"|"network"}`。
`DeviceStatus`: `{udid, connected, trusted, developerMode, ddiMounted, tunnel:"idle"|"starting"|"up"|"failed", locationChannel:"legacy"|"dvt"|"unavailable", message}`。

### 3.3 定位与模拟

| 方法 | params | result |
|---|---|---|
| `location.set` | `{lat, lng, udid?}` | `{ok: true, lat, lng}` |
| `location.clear` | `{udid?}` | `{ok: true, cleared}` |
| `sim.start` | `{points, speedMps, loop, tickIntervalMs?, udid?}` | `{sessionId, state, totalDistance}` |
| `sim.pause` / `sim.resume` | – | `SimStatus` |
| `sim.stop` | `{clear?: boolean}`（默认 true） | `SimStatus` |
| `sim.status` | – | `SimStatus` |
| `route.validate` | `{points}` | `RouteValidation` |

约束：

- 坐标 WGS84，`lat ∈ [-90, 90]`，`lng ∈ [-180, 180]`，保留 6 位小数。
- 路线：`2 ≤ points.length ≤ 10000`，相邻点距离 > 0.5 m；速度 `0.5 ≤ speedMps ≤ 30`；
  `tickIntervalMs ∈ [200, 60000]`，默认 1000。
- 同一时间只允许一个活动模拟会话（`sim.start` 在 `running/paused` 时返回 `E_SIM_ALREADY_RUNNING`）。
- `sim.stop` 必须保证**最多发送一次** `clear`（状态机 `running/paused → stopping → idle`），
  即使设备已断开也返回成功并把 `cleared` 置为 false。

### 3.4 诊断 / 设置 / 收藏 / 日志

| 方法 | params | result |
|---|---|---|
| `diagnostics.report` | `{udid?}` | `DiagnosticReport` |
| `settings.get` | – | `AppSettings` |
| `settings.set` | `{patch}` | `AppSettings`（部分更新，返回全量） |
| `favorites.list` | – | `{items: Favorite[]}` |
| `favorites.save` | `{id?, kind, name, lat?, lng?, points?, speedMps?}` | `Favorite` |
| `favorites.delete` | `{id}` | `{ok: true}` |
| `log.tail` | `{level?, limit?}` | `{entries: LogEntry[]}` |

诊断项固定 id 顺序：

1. `sidecar`（sidecar 进程与 Python 运行时）
2. `service`（Apple Mobile Device Service / usbmuxd）
3. `usb`（USB 设备可见性）
4. `trust`（配对信任）
5. `developer_mode`（开发者模式）
6. `ddi`（Developer Disk Image，iOS ≤16 必需）
7. `tunnel`（iOS 17+ RSD 隧道）
8. `location_service`（定位模拟服务可达）
9. `data_dir`（%LOCALAPPDATA%\PAQESTRA 可写）

`DiagnosticItem`: `{id, status:"ok"|"warn"|"error"|"skipped", title, detail, advice, facts}`，
`facts` 为已脱敏键值对。`DiagnosticReport.text` 是可直接复制/贴 issue 的纯文本（已脱敏）。

## 4. 事件（通知）

sidecar → 主进程，`method` 为事件名，`params` 为负载：

| method | params |
|---|---|
| `sidecar.ready` | `{version, protocolVersion, pythonVersion?, dataDir?}`（后两项为扩展字段，主进程用于版本信息与数据目录） |
| `device.added` | `{device: DeviceInfo}` |
| `device.removed` | `{udid}` |
| `device.status` | `{status: DeviceStatus}` |
| `sim.progress` | `{progress: SimProgress}`（每 tick 一条，最多 5 Hz） |
| `sim.state` | `{status: SimStatus}` |
| `tunnel.status` | `{udid, status: {udid, status, detail, port}}`（内层 `status` 对象同 `TunnelStatus` 类型） |
| `error` | `{error: AppErrorPayload, context?}` |
| `log` | `{entry: LogEntry}` |
| `state.dirty` | `{active: boolean, detail}`（启动时发现上次异常退出的模拟标记） |

主进程把事件转为 `RpcEvent`（带 `type` 字段）转发给渲染进程；日志事件同时进入统一日志缓冲区。

## 5. 生命周期与安全

- sidecar 启动参数：`--data-dir <path>`、`--log-level <level>`、`--rpc`（默认）。
- 主进程在 sidecar 退出时：将状态置为 unavailable，杀掉挂起的请求（`E_SIDECAR_CRASHED`），
  30 秒内最多自动重启 3 次；连续失败则提示用户导出日志。
- sidecar 退出前必须 best-effort 清除模拟位置（`atexit`/`SIGINT`/`SIGTERM` 处理）。
- 主进程对 sidecar 可执行文件做路径校验：必须位于 `resources/sidecar/` 或开发目录内，且为普通文件。
- 所有请求参数在 Python 侧按 schema 校验；非法类型/范围返回 `-32602`，不进入业务逻辑。
- 日志与诊断文本中 UDID 只保留后 4 位（`***abcd`）。

## 6. 路线文件（前端负责）

路线文件的解析与生成在渲染进程 `app/src/renderer/src/lib/route-formats.ts` 完成（单一实现，
Vitest 覆盖），因此 **sidecar 不提供 `route.importGpx` / `route.exportGpx`**，只提供
`route.validate` 与模拟。文件读写通过主进程 `files.readText` / `files.writeText` 完成。

- JSON：`{"name": string, "points": [{"lat": number, "lng": number}], "speedMps"?: number, "createdAt"?: string}`
- GPX 1.1：导出 `<gpx version="1.1" creator="PAQESTRA"><trk><name>…</name><time>…</time><trkseg>`
  与 `<trkpt lat="…" lon="…"></trkpt>`；**`trkpt` 只写 `lat`/`lon`，不生成 `<ele>`/`<time>`
  子元素**（时间只作为 `<trk>` 元数据写出，模拟器不使用高程/时间）。导入读取 `<trkpt>`
  （无 `<trk>` 时接受 `<wpt>`），忽略 `<ele>`/`<time>` 等子元素。
- TXT：每行 `lat,lng`，允许空行与 `#` 注释。
- TXT：每行 `lat,lng`，允许空行与 `#` 注释。

坐标转换（WGS84 / GCJ-02 / BD-09）只在渲染进程实现并有单测；离开渲染进程的文件内容始终 WGS84。
