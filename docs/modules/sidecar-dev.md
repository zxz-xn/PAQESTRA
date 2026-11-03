# sidecar-dev 模块自述

- 我负责：`sidecar/` 全部 Python —— stdio JSON-RPC（`rpc.py`）、设备发现/配对/DDI/RSD 隧道/定位通道（`devices.py`、`location.py`）、路线引擎（`route_engine.py`）、9 项诊断（`diagnostics.py`）、SQLite 存储与异常退出标记（`storage.py`）、日志（`logging_setup.py`）、pytest 测试与 PyInstaller 构建。
- 入口：`sidecar/paqestra_sidecar/__main__.py`（CLI、stdio 生命周期、EOF/SIGTERM 优雅退出、`--self-test`）、`sidecar/paqestra_sidecar/rpc.py`（分发/参数校验/错误码映射）、`sidecar/paqestra_sidecar/devices.py`（usbmux→lockdown→DDI→RSD→DVT/legacy）、`sidecar/build.py`（PyInstaller onedir）。
- 单独测：`cd sidecar` 后 `.\.venv\Scripts\python.exe -m pytest -q`（302 例，全部 fake backend / fake 通道，无真机依赖）；`.\.venv\Scripts\python.exe -m ruff check .` 与 `... -m ruff format --check .`；`.\.venv\Scripts\python.exe build.py --clean` 产出 `dist/paqestra-sidecar/paqestra-sidecar.exe`；冻结版跑 `--version` 和 `--self-test`（设备栈 import 自检）。
- 已知坑：PyInstaller 必须 `--collect-all pytun_pmd3`（带 wintun.dll，否则冻结版首次 Connect 报 PyInstallerImportError）、`--copy-metadata pyimg4`（读 importlib.metadata 版本），且**不能 exclude pygments**（`pymobiledevice3.service_connection` 顶层 import，排掉会让所有设备连接失败）；`--self-test` 就是为这些坑加的。
- 已知坑：iOS 17.0–17.3 在 Windows 需要管理员 `tunneld`；iOS 17.4+/26 走无 root 用户态 RSD 隧道。
- 已知坑：DDI 不随包分发（运行时下载并缓存到数据目录），离线/下载失败返回 `E_DDI_UNAVAILABLE`；首次配对不弹 Trust 时清 `~/.pymobiledevice3` 本地记录并用新 HostID 重试一次（`_open_paired_lockdown`）。
- 真机未实测路径一律标注“需真机验证”，不写“已支持”。
