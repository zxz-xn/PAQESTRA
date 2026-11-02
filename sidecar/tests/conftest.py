"""Shared fixtures and in-memory fakes for the sidecar test suite.

No test touches a real iPhone, usbmuxd or Apple service: the device layer is
exercised through :class:`FakeBackend`, and RPC/diagnostic tests use
:class:`FakeManager` plus a real SQLite database in a temporary directory.
"""

from __future__ import annotations

import asyncio
import io
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

from paqestra_sidecar.devices import DeviceBackend, TunnelHandle
from paqestra_sidecar.diagnostics import Diagnostics
from paqestra_sidecar.errors import AppError
from paqestra_sidecar.models import AppSettings, DeviceInfo, DeviceModel, DeviceStatus
from paqestra_sidecar.route_engine import RouteEngine
from paqestra_sidecar.rpc import RpcOutput, RpcServer, SidecarService
from paqestra_sidecar.storage import Storage


def run(coro: Any) -> Any:
    """Run one coroutine to completion (avoids a pytest-asyncio dependency)."""
    return asyncio.run(coro)


class FakeClock:
    def __init__(self, start: float = 1_000.0) -> None:
        self.value = start

    def __call__(self) -> float:
        return self.value

    def advance(self, seconds: float) -> None:
        self.value += seconds


class FakeChannel:
    """In-memory location sink that records frames."""

    def __init__(self, *, fail_on_set: bool = False, fail_on_clear: bool = False) -> None:
        self.sets: list[tuple[float, float]] = []
        self.clears = 0
        self.closed = False
        self.fail_on_set = fail_on_set
        self.fail_on_clear = fail_on_clear

    async def set_lat_lng(self, lat: float, lng: float) -> None:
        if self.fail_on_set:
            raise RuntimeError("fake location failure")
        self.sets.append((lat, lng))

    async def clear(self) -> None:
        self.clears += 1
        if self.fail_on_clear:
            raise RuntimeError("fake clear failure")

    async def close(self) -> None:
        self.closed = True


class FakeHooks:
    def __init__(self) -> None:
        self.progress: list[Any] = []
        self.states: list[Any] = []
        self.errors: list[Any] = []

    async def on_progress(self, progress: Any) -> None:
        self.progress.append(progress)

    async def on_state(self, status: Any) -> None:
        self.states.append(status)

    async def on_error(self, error: Any) -> None:
        self.errors.append(error)


class FakeMuxDevice:
    def __init__(self, serial: str, connection_type: str = "USB") -> None:
        self.serial = serial
        self.connection_type = connection_type


class FakeServiceConnection:
    def __init__(self) -> None:
        self.sent: list[bytes] = []
        self.closed = False

    async def sendall(self, data: bytes) -> None:
        self.sent.append(data)

    async def close(self) -> None:
        self.closed = True

    async def __aenter__(self) -> FakeServiceConnection:
        return self

    async def __aexit__(self, *_: Any) -> None:
        await self.close()


class FakeLockdown:
    """Duck-typed LockdownClient exposing only what the sidecar reads."""

    def __init__(
        self,
        udid: str,
        *,
        version: str = "17.4",
        product_type: str = "iPhone15,2",
        device_name: str = "Test iPhone",
        display_name: str = "iPhone 15 Pro",
        paired: bool = True,
        developer_mode: bool = True,
    ) -> None:
        self.udid = udid
        self.product_type = product_type
        self.display_name = display_name
        self.paired = paired
        self.developer_mode = developer_mode
        self.all_values = {
            "UniqueDeviceID": udid,
            "DeviceName": device_name,
            "ProductType": product_type,
            "ProductVersion": version,
        }
        self._version = version
        self.service = FakeServiceConnection()
        self.closed = False
        self.developer_service_calls: list[str] = []

    @property
    def product_version(self) -> str:
        return self._version

    async def validate_pairing(self) -> bool:
        return self.paired

    async def get_developer_mode_status(self) -> bool:
        return self.developer_mode

    async def start_lockdown_developer_service(self, name: str) -> FakeServiceConnection:
        self.developer_service_calls.append(name)
        return self.service

    async def close(self) -> None:
        self.closed = True


class FakeTunnel:
    def __init__(self, udid: str) -> None:
        self.udid = udid
        self.closed = False

    async def aclose(self) -> None:
        self.closed = True


class FakeProvider:
    def __init__(self) -> None:
        self.closed = False

    async def close(self) -> None:
        self.closed = True


class FakeBackend(DeviceBackend):
    """In-memory DeviceBackend used by device-manager tests."""

    def __init__(
        self,
        lockdownds: dict[str, FakeLockdown] | None = None,
        *,
        mux_devices: list[FakeMuxDevice] | None = None,
        service_error: BaseException | None = None,
        mount_error: BaseException | None = None,
        tunnel_error: BaseException | None = None,
        ddi_mounted: bool = False,
        legacy_error: BaseException | None = None,
        channel: FakeChannel | None = None,
        pair_failures: int = 0,
    ) -> None:
        self.lockdownds = lockdownds or {}
        self.mux_devices = mux_devices or [FakeMuxDevice(udid) for udid in self.lockdownds]
        self.service_error = service_error
        self.mount_error = mount_error
        self.tunnel_error = tunnel_error
        self.ddi_mounted = ddi_mounted
        self.legacy_error = legacy_error
        self.channel = channel or FakeChannel()
        self.pair_failures = pair_failures
        self.forgotten_pair_records: list[str] = []
        self.opened_lockdowns: list[str] = []
        self.closed_lockdowns: list[str] = []
        self.mounts: list[tuple[str, str]] = []
        self.tunnels: list[FakeTunnel] = []
        self.providers: list[FakeProvider] = []
        self.closed_channels: list[Any] = []

    async def list_mux_devices(self) -> list[FakeMuxDevice]:
        if self.service_error is not None:
            raise self.service_error
        return list(self.mux_devices)

    async def open_lockdown(
        self,
        udid: str,
        *,
        autopair: bool,
        pair_timeout: float | None = None,
        local_hostname: str | None = None,
    ) -> FakeLockdown:
        if autopair and self.pair_failures > 0:
            self.pair_failures -= 1
            raise AppError("E_DEVICE_NOT_TRUSTED", detail="stale local pair record")
        lockdown = self.lockdownds.get(udid)
        if lockdown is None:
            raise RuntimeError(f"unknown device {udid}")
        self.opened_lockdowns.append(udid)
        return lockdown

    async def close_lockdown(self, lockdown: FakeLockdown) -> None:
        self.closed_lockdowns.append(lockdown.udid)
        await lockdown.close()

    async def forget_local_pair_record(self, udid: str) -> bool:
        self.forgotten_pair_records.append(udid)
        return True

    async def is_ddi_mounted(self, provider: Any, version: str) -> bool:
        return self.ddi_mounted

    async def mount_ddi(self, provider: Any, version: str, ddi_dir: Path) -> None:
        if self.mount_error is not None:
            raise self.mount_error
        self.mounts.append((str(provider.udid if hasattr(provider, "udid") else "rsd"), version))
        self.ddi_mounted = True

    async def open_tunnel(self, udid: str, version: str) -> TunnelHandle:
        if self.tunnel_error is not None:
            raise self.tunnel_error
        rsd = SimpleNamespace(
            udid=udid,
            product_version=version,
            service=SimpleNamespace(address=("fd00::1", 51234)),
        )
        tunnel = FakeTunnel(udid)
        self.tunnels.append(tunnel)
        return TunnelHandle(rsd=rsd, port=51234, close=tunnel.aclose, userspace=True)

    async def close_tunnel(self, handle: TunnelHandle) -> None:
        result = handle.close()
        if hasattr(result, "__await__"):
            await result

    async def open_dvt(self, rsd: Any) -> FakeProvider:
        provider = FakeProvider()
        self.providers.append(provider)
        return provider

    async def close_dvt(self, provider: FakeProvider) -> None:
        await provider.close()

    async def open_legacy_channel(self, lockdown: Any) -> FakeChannel:
        if self.legacy_error is not None:
            raise self.legacy_error
        return self.channel

    async def open_dvt_channel(self, provider: Any) -> FakeChannel:
        return self.channel

    async def close_channel(self, channel: Any) -> None:
        self.closed_channels.append(channel)
        await channel.close()


class FakeManager:
    """Minimal device manager for RPC/diagnostics tests."""

    def __init__(
        self,
        *,
        devices: list[DeviceInfo] | None = None,
        service_available: bool = True,
        service_detail: str = "usbmux is available",
        status: DeviceStatus | None = None,
        channel: FakeChannel | None = None,
        probe: tuple[str, str] = ("ok", "fake location channel"),
        clear_result: bool = True,
    ) -> None:
        self.devices = devices or []
        self.service_available = service_available
        self.service_detail = service_detail
        self.status = status
        self.channel = channel or FakeChannel()
        self.probe = probe
        self.clear_result = clear_result
        self.connect_calls: list[str] = []
        self.disconnect_calls: list[str] = []
        self.clear_calls: list[str | None] = []
        self.shutdown_called = False
        self.on_device_added = None
        self.on_device_removed = None
        self.on_status = None
        self.on_tunnel = None
        self.on_error = None

    async def list_devices(self) -> tuple[list[DeviceInfo], bool, str]:
        return self.devices, self.service_available, self.service_detail

    async def get_status(self, udid: str) -> DeviceStatus:
        if self.status is not None:
            return self.status
        info = next((item for item in self.devices if item.udid == udid), None)
        version = info.ios_version if info else "17.4"
        return DeviceStatus(
            udid=udid,
            connected=False,
            trusted=True,
            developer_mode=True,
            ddi_mounted=False,
            tunnel="idle",
            location_channel="unavailable",
            message=f"Ready to connect (iOS {version})",
        )

    async def connect(self, udid: str) -> DeviceStatus:
        self.connect_calls.append(udid)
        status = await self.get_status(udid)
        return DeviceStatus(
            udid=status.udid,
            connected=True,
            trusted=status.trusted,
            developer_mode=status.developer_mode,
            ddi_mounted=True,
            tunnel="up",
            location_channel="dvt",
            message=f"Connected (iOS {status.message.split('iOS ')[-1].rstrip(')')})",
        )

    async def disconnect(self, udid: str) -> None:
        self.disconnect_calls.append(udid)

    async def resolve_session(self, udid: str | None = None) -> SimpleNamespace:
        session_udid = udid or (self.devices[0].udid if self.devices else "fakedevice0001")
        return SimpleNamespace(udid=session_udid, channel=self.channel)

    async def get_location_channel(self, udid: str | None = None) -> FakeChannel:
        return self.channel

    async def clear_location(self, udid: str | None = None) -> bool:
        self.clear_calls.append(udid)
        if self.clear_result:
            self.channel.clears += 1
        return self.clear_result

    async def probe_location_channel(self, udid: str | None) -> tuple[str, str]:
        return self.probe

    async def check_service(self) -> tuple[bool, str]:
        return self.service_available, self.service_detail

    async def shutdown(self) -> None:
        self.shutdown_called = True


def make_device_info(
    udid: str = "00008110-001234567890001E",
    *,
    version: str = "17.4",
    name: str = "Test iPhone",
) -> DeviceInfo:
    return DeviceInfo(
        udid=udid,
        name=name,
        model=DeviceModel(identifier="iPhone15,2", name="iPhone 15 Pro", product_type="iPhone15,2"),
        ios_version=version,
        connection="usb",
    )


@pytest.fixture
def storage(tmp_path: Path) -> Storage:
    instance = Storage(tmp_path / "data")
    instance.initialize()
    yield instance
    instance.close()


class ServiceBundle:
    def __init__(
        self,
        *,
        output: RpcOutput,
        buffer: io.BytesIO,
        server: RpcServer,
        service: SidecarService,
        manager: FakeManager,
        engine: RouteEngine,
        channel: FakeChannel,
        storage: Storage,
    ) -> None:
        self.output = output
        self.buffer = buffer
        self.server = server
        self.service = service
        self.manager = manager
        self.engine = engine
        self.channel = channel
        self.storage = storage

    def messages(self) -> list[dict[str, Any]]:
        raw = self.buffer.getvalue().decode("utf-8")
        return [json.loads(line) for line in raw.splitlines() if line.strip()]

    async def call(self, method: str, params: Any = None, request_id: int = 1) -> dict[str, Any]:
        await self.service.handlers[method](params)
        return {"ok": True}

    def reset_output(self) -> None:
        self.buffer.seek(0)
        self.buffer.truncate(0)


@pytest.fixture
def bundle(tmp_path: Path) -> ServiceBundle:
    buffer = io.BytesIO()
    output = RpcOutput(buffer)
    manager = FakeManager(devices=[make_device_info()], channel=FakeChannel())
    engine = RouteEngine(auto_tick=False)
    store = Storage(tmp_path / "svc-data")
    store.initialize()
    settings = AppSettings(data_dir=str(store.data_dir))
    diagnostics = Diagnostics(
        manager,
        store,
        version="1.0.0",
        protocol_version=1,
        started_at=0.0,
        data_dir=store.data_dir,
    )
    service = SidecarService(
        output=output,
        storage=store,
        manager=manager,
        engine=engine,
        diagnostics=diagnostics,
        settings=settings,
        data_dir=store.data_dir,
    )
    service.attach_events()
    server = RpcServer(service.handlers, output)
    yield ServiceBundle(
        output=output,
        buffer=buffer,
        server=server,
        service=service,
        manager=manager,
        engine=engine,
        channel=manager.channel,
        storage=store,
    )
    store.close()
