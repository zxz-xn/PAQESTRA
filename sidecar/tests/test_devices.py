"""Device manager tests using the in-memory fake backend (no real iPhone)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from conftest import (
    FakeBackend,
    FakeLockdown,
    FakeMuxDevice,
    make_device_info,
    run,
)
from paqestra_sidecar.devices import (
    DeviceManager,
    ios_supported,
    needs_tunnel,
    needs_tunneld,
    parse_ios_major,
    parse_ios_version,
)
from paqestra_sidecar.errors import AppError
from paqestra_sidecar.models import DeviceStatus

UDID = "00008110-001234567890001E"


class Events:
    def __init__(self) -> None:
        self.added: list[Any] = []
        self.removed: list[str] = []
        self.statuses: list[DeviceStatus] = []
        self.tunnels: list[Any] = []
        self.errors: list[AppError] = []

    async def on_added(self, info: Any) -> None:
        self.added.append(info)

    async def on_removed(self, udid: str) -> None:
        self.removed.append(udid)

    async def on_status(self, status: DeviceStatus) -> None:
        self.statuses.append(status)

    async def on_tunnel(self, status: Any) -> None:
        self.tunnels.append(status)

    async def on_error(self, error: AppError) -> None:
        self.errors.append(error)


def make_manager(
    backend: FakeBackend,
    tmp_path: Path,
    events: Events | None = None,
    **kwargs: Any,
) -> DeviceManager:
    event_sink = events or Events()
    return DeviceManager(
        backend,
        tmp_path,
        on_device_added=event_sink.on_added,
        on_device_removed=event_sink.on_removed,
        on_status=event_sink.on_status,
        on_tunnel=event_sink.on_tunnel,
        on_error=event_sink.on_error,
        **kwargs,
    )


def make_backend(
    *,
    version: str = "17.4",
    paired: bool = True,
    developer_mode: bool = True,
    **kwargs: Any,
) -> FakeBackend:
    lockdown = FakeLockdown(UDID, version=version, paired=paired, developer_mode=developer_mode)
    return FakeBackend({UDID: lockdown}, **kwargs)


# ---------------------------------------------------------------------------
# Version helpers
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("version", "major"),
    [("17.4.1", 17), ("16", 16), ("18.2", 18), ("", None), (None, None), ("abc", None)],
)
def test_parse_ios_major(version: str | None, major: int | None) -> None:
    assert parse_ios_major(version) == major


@pytest.mark.parametrize(
    ("version", "expected"),
    [("17.4.1", (17, 4)), ("16", (16, 0)), ("18.2", (18, 2)), ("bad", None), (None, None)],
)
def test_parse_ios_version(version: str | None, expected: tuple[int, int] | None) -> None:
    assert parse_ios_version(version) == expected


@pytest.mark.parametrize(
    ("version", "supported"),
    [
        ("15.7", False),
        ("16.0", True),
        ("16.7.10", True),
        ("17.0", True),
        ("18.6", True),
        ("26.0", True),
        ("27.0", False),
        ("", False),
        (None, False),
    ],
)
def test_ios_supported(version: str | None, supported: bool) -> None:
    assert ios_supported(version) is supported


@pytest.mark.parametrize(
    ("version", "tunnel"),
    [("16.7", False), ("17.0", True), ("17.4", True), ("18.0", True), ("bad", False)],
)
def test_needs_tunnel(version: str, tunnel: bool) -> None:
    assert needs_tunnel(version) is tunnel


@pytest.mark.parametrize(
    ("version", "tunneld"),
    [("17.0", True), ("17.3.1", True), ("17.4", False), ("18.0", False), ("16.7", False)],
)
def test_needs_tunneld(version: str, tunneld: bool) -> None:
    assert needs_tunneld(version) is tunneld


# ---------------------------------------------------------------------------
# Discovery
# ---------------------------------------------------------------------------


def test_list_devices_reads_lockdown_info(tmp_path: Path) -> None:
    backend = make_backend(version="17.2")
    manager = make_manager(backend, tmp_path)
    devices, available, detail = run(manager.list_devices())
    assert available is True
    assert "usbmux" in detail
    assert len(devices) == 1
    info = devices[0]
    assert info.udid == UDID
    assert info.name == "iPhone 15 Pro"
    assert info.model.identifier == "iPhone15,2"
    assert info.model.name == "iPhone 15 Pro"
    assert info.ios_version == "17.2"
    assert info.connection == "usb"


def test_list_devices_falls_back_when_lockdown_fails(tmp_path: Path) -> None:
    backend = FakeBackend({}, mux_devices=[FakeMuxDevice("000000000000000000000000")])
    manager = make_manager(backend, tmp_path)
    devices, available, _detail = run(manager.list_devices())
    assert available is True
    assert len(devices) == 1
    assert devices[0].model.name == "iOS Device"
    assert devices[0].ios_version == ""


def test_list_devices_service_unavailable(tmp_path: Path) -> None:
    backend = FakeBackend({}, service_error=ConnectionError("usbmuxd is down"))
    manager = make_manager(backend, tmp_path)
    devices, available, detail = run(manager.list_devices())
    assert devices == []
    assert available is False
    assert detail


def test_network_connection_is_reported(tmp_path: Path) -> None:
    backend = FakeBackend(
        {UDID: FakeLockdown(UDID)},
        mux_devices=[FakeMuxDevice(UDID, "Network")],
    )
    manager = make_manager(backend, tmp_path)
    devices, _available, _detail = run(manager.list_devices())
    assert devices[0].connection == "network"


def test_apply_diff_emits_added_and_removed(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend()
    manager = make_manager(backend, tmp_path, events)
    info = make_device_info(UDID)
    run(manager._apply_diff([info]))
    assert events.added == [info]
    run(manager._apply_diff([]))
    assert events.removed == [UDID]


def test_apply_diff_closes_session_on_removal(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="16.7")
    manager = make_manager(backend, tmp_path, events)
    run(manager._apply_diff([make_device_info(UDID, version="16.7")]))
    run(manager.connect(UDID))
    channel = manager._sessions[UDID].channel
    assert channel is not None
    run(manager._apply_diff([]))
    assert events.removed == [UDID]
    assert channel.closed is True
    assert manager._sessions == {}
    assert events.statuses[-1].connected is False


def test_start_and_stop_monitor(tmp_path: Path) -> None:
    async def scenario() -> None:
        manager = make_manager(make_backend(), tmp_path, poll_interval_s=0.05)
        manager.start_monitor()
        await manager.stop_monitor()
        assert manager._monitor_task is None

    run(scenario())


# ---------------------------------------------------------------------------
# Status
# ---------------------------------------------------------------------------


def test_get_status_reads_pairing_and_developer_mode(tmp_path: Path) -> None:
    manager = make_manager(make_backend(version="17.4"), tmp_path)
    status = run(manager.get_status(UDID))
    assert status.connected is False
    assert status.trusted is True
    assert status.developer_mode is True
    assert status.tunnel == "idle"
    assert status.location_channel == "unavailable"
    assert "17.4" in status.message
    assert "Ready to connect" in status.message


def test_get_status_untrusted(tmp_path: Path) -> None:
    manager = make_manager(make_backend(paired=False), tmp_path)
    status = run(manager.get_status(UDID))
    assert status.trusted is False
    assert "Trust" in status.message


def test_get_status_unknown_device(tmp_path: Path) -> None:
    manager = make_manager(FakeBackend({}), tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.get_status("missing"))
    assert excinfo.value.code == "E_DEVICE_NOT_FOUND"


# ---------------------------------------------------------------------------
# Connect: legacy iOS 16
# ---------------------------------------------------------------------------


def test_connect_legacy_mounts_ddi_and_opens_channel(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="16.7")
    manager = make_manager(backend, tmp_path, events)
    status = run(manager.connect(UDID))
    assert status.connected is True
    assert status.trusted is True
    assert status.developer_mode is True
    assert status.ddi_mounted is True
    assert status.location_channel == "legacy"
    assert status.tunnel == "idle"
    assert backend.mounts == [(UDID, "16.7")]
    assert UDID in manager._sessions
    assert events.statuses[-1].connected is True
    run(manager.disconnect(UDID))
    assert manager._sessions == {}
    assert backend.lockdownds[UDID].closed is True


def test_connect_is_idempotent(tmp_path: Path) -> None:
    backend = make_backend(version="16.7")
    manager = make_manager(backend, tmp_path)
    first = run(manager.connect(UDID))
    second = run(manager.connect(UDID))
    assert first is second
    assert backend.mounts == [(UDID, "16.7")]


def test_connect_untouched_when_ddi_mount_fails(tmp_path: Path) -> None:
    backend = make_backend(version="16.7", mount_error=AppError("E_DDI_MOUNT_FAILED"))
    manager = make_manager(backend, tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_DDI_MOUNT_FAILED"
    assert manager._sessions == {}


def test_connect_untrusted_device_rejected(tmp_path: Path) -> None:
    backend = make_backend(version="16.7", paired=False)
    manager = make_manager(backend, tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_DEVICE_NOT_TRUSTED"
    assert manager._sessions == {}


def test_connect_developer_mode_disabled(tmp_path: Path) -> None:
    backend = make_backend(version="17.4", developer_mode=False)
    manager = make_manager(backend, tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_DEVELOPER_MODE_DISABLED"


@pytest.mark.parametrize("version", ["15.7", "27.0"])
def test_connect_unsupported_ios(tmp_path: Path, version: str) -> None:
    backend = make_backend(version=version)
    manager = make_manager(backend, tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_IOS_UNSUPPORTED"


# ---------------------------------------------------------------------------
# Connect: iOS 17+
# ---------------------------------------------------------------------------


def test_connect_ios17_builds_tunnel_and_dvt_channel(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="17.4")
    manager = make_manager(backend, tmp_path, events)
    status = run(manager.connect(UDID))
    assert status.tunnel == "up"
    assert status.location_channel == "dvt"
    assert status.ddi_mounted is True
    assert [event.status for event in events.tunnels] == ["starting", "up"]
    assert events.tunnels[1].port == 51234
    session = manager._sessions[UDID]
    assert session.rsd is not None
    assert session.dvt_provider is not None
    run(manager.disconnect(UDID))
    assert manager._sessions == {}
    assert backend.tunnels[-1].closed is True
    assert backend.providers[-1].closed is True


def test_connect_ios18_uses_same_tunnel_path(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="18.2")
    manager = make_manager(backend, tmp_path, events)
    status = run(manager.connect(UDID))
    assert status.tunnel == "up"
    assert status.location_channel == "dvt"
    run(manager.disconnect(UDID))


def test_connect_retries_pairing_after_stale_local_record(tmp_path: Path) -> None:
    backend = make_backend(version="17.4", pair_failures=1)
    manager = make_manager(backend, tmp_path)
    status = run(manager.connect(UDID))
    assert status.connected is True
    assert backend.forgotten_pair_records == [UDID]


def test_connect_ios26_uses_same_tunnel_path(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="26.0")
    manager = make_manager(backend, tmp_path, events)
    status = run(manager.connect(UDID))
    assert status.tunnel == "up"
    assert status.location_channel == "dvt"
    run(manager.disconnect(UDID))


def test_connect_tunnel_failure_emits_failed_status(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(
        version="17.2",
        tunnel_error=AppError("E_TUNNEL_NOT_SUPPORTED", detail="tunneld is not running"),
    )
    manager = make_manager(backend, tmp_path, events)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_TUNNEL_NOT_SUPPORTED"
    assert [event.status for event in events.tunnels] == ["starting", "failed"]
    assert manager._sessions == {}


def test_connect_dvt_failure_emits_failed_tunnel(tmp_path: Path) -> None:
    events = Events()
    backend = make_backend(version="17.4")
    backend.open_dvt = _failing_open_dvt  # type: ignore[method-assign]
    manager = make_manager(backend, tmp_path, events)
    with pytest.raises(AppError) as excinfo:
        run(manager.connect(UDID))
    assert excinfo.value.code == "E_LOCATION_SERVICE_UNAVAILABLE"
    assert [event.status for event in events.tunnels] == ["starting", "up", "failed"]
    assert manager._sessions == {}


async def _failing_open_dvt(_rsd: Any) -> Any:
    raise AppError("E_LOCATION_SERVICE_UNAVAILABLE", detail="DVT channel refused")


# ---------------------------------------------------------------------------
# Sessions / channels
# ---------------------------------------------------------------------------


def test_clear_location_uses_prepared_channel(tmp_path: Path) -> None:
    backend = make_backend(version="16.7")
    manager = make_manager(backend, tmp_path)
    run(manager.connect(UDID))
    channel = manager._sessions[UDID].channel
    assert manager.prepared_udids() == [UDID]
    assert run(manager.clear_location(UDID)) is True
    assert channel.clears == 1
    assert run(manager.clear_location(UDID)) is True
    assert channel.clears == 2


def test_clear_location_without_session_returns_false(tmp_path: Path) -> None:
    manager = make_manager(make_backend(), tmp_path)
    assert run(manager.clear_location(UDID)) is False


def test_resolve_session_with_no_devices(tmp_path: Path) -> None:
    manager = make_manager(FakeBackend({}), tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.resolve_session())
    assert excinfo.value.code == "E_DEVICE_NOT_FOUND"


def test_resolve_session_with_multiple_devices(tmp_path: Path) -> None:
    other = "00008110-0000000000000002"
    backend = FakeBackend(
        {
            UDID: FakeLockdown(UDID),
            other: FakeLockdown(other),
        },
        mux_devices=[FakeMuxDevice(UDID), FakeMuxDevice(other)],
    )
    manager = make_manager(backend, tmp_path)
    with pytest.raises(AppError) as excinfo:
        run(manager.resolve_session())
    assert excinfo.value.code == "E_INVALID_PARAMS"


def test_resolve_session_connects_single_device(tmp_path: Path) -> None:
    backend = make_backend(version="16.7")
    manager = make_manager(backend, tmp_path)
    session = run(manager.resolve_session())
    assert session.udid == UDID
    assert session.channel is not None
    run(manager.disconnect(UDID))


def test_shutdown_releases_resources(tmp_path: Path) -> None:
    backend = make_backend(version="17.4")
    manager = make_manager(backend, tmp_path)
    run(manager.connect(UDID))
    run(manager.shutdown())
    assert manager._sessions == {}
    assert backend.tunnels[-1].closed is True


def test_probe_location_channel_without_device(tmp_path: Path) -> None:
    manager = make_manager(FakeBackend({}), tmp_path)
    status, detail = run(manager.probe_location_channel(None))
    assert status == "skipped"
    assert "device" in detail.lower()


def test_probe_location_channel_for_ios17_is_skipped(tmp_path: Path) -> None:
    manager = make_manager(make_backend(version="17.4"), tmp_path)
    status, detail = run(manager.probe_location_channel(UDID))
    assert status == "skipped"
    assert "RSD tunnel" in detail


def test_check_service_true(tmp_path: Path) -> None:
    manager = make_manager(make_backend(), tmp_path)
    available, detail = run(manager.check_service())
    assert available is True
    assert detail


def test_check_service_false(tmp_path: Path) -> None:
    backend = FakeBackend({}, service_error=ConnectionError("usbmuxd is down"))
    manager = make_manager(backend, tmp_path)
    available, _detail = run(manager.check_service())
    assert available is False
