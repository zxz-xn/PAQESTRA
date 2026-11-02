"""Diagnostics report tests (nine fixed checks, redaction, plain-text report)."""

from __future__ import annotations

from pathlib import Path

from conftest import FakeManager, make_device_info, run
from paqestra_sidecar.diagnostics import DIAGNOSTIC_IDS, Diagnostics
from paqestra_sidecar.errors import AppError
from paqestra_sidecar.models import DeviceStatus
from paqestra_sidecar.storage import Storage


def make_diagnostics(
    manager: FakeManager,
    storage: Storage | None,
    *,
    data_dir: Path | None = None,
) -> Diagnostics:
    directory = data_dir or (storage.data_dir if storage is not None else Path("."))
    return Diagnostics(
        manager,
        storage if storage is not None else FakeStorage(),
        version="1.0.0",
        protocol_version=1,
        started_at=0.0,
        data_dir=directory,
    )


class FakeStorage:
    def __init__(self, *, writable: bool = True, state: dict | None = None) -> None:
        self.writable = writable
        self.state = state or {"active": False}

    def read_state(self) -> dict:
        return dict(self.state)

    def check_writable(self) -> tuple[bool, str]:
        return self.writable, "C:/data" if self.writable else "permission denied"


def test_report_has_nine_items_in_fixed_order(storage: Storage) -> None:
    manager = FakeManager(devices=[make_device_info()])
    report = run(make_diagnostics(manager, storage).report())
    assert [item.id for item in report.items] == list(DIAGNOSTIC_IDS)
    assert len(report.items) == 9


def test_report_summary_matches_items(storage: Storage) -> None:
    manager = FakeManager(devices=[make_device_info()])
    report = run(make_diagnostics(manager, storage).report())
    summary = report.summary()
    assert sum(summary.values()) == 9
    assert summary["ok"] + summary["warn"] + summary["error"] + summary["skipped"] == 9


def test_report_text_header_and_format(storage: Storage) -> None:
    report = run(make_diagnostics(FakeManager(devices=[make_device_info()]), storage).report())
    lines = report.text.splitlines()
    assert lines[0] == "PAQESTRA diagnostic report"
    assert any(line.startswith("Generated: ") for line in lines)
    assert any(line.startswith("Summary: ") for line in lines)
    assert "sidecarVersion" in report.text


def test_report_redacts_udid(storage: Storage) -> None:
    udid = "00008110-001234567890001E"
    manager = FakeManager(devices=[make_device_info(udid)])
    report = run(make_diagnostics(manager, storage).report(udid))
    assert udid not in report.text
    assert "***001E" in report.text
    for item in report.items:
        for key, value in item.facts.items():
            assert udid not in key
            assert udid not in value


def test_report_no_device_skips_device_checks(storage: Storage) -> None:
    manager = FakeManager(devices=[], probe=("skipped", "no device is connected"))
    report = run(make_diagnostics(manager, storage).report())
    statuses = {item.id: item.status for item in report.items}
    assert statuses["usb"] == "warn"
    assert statuses["trust"] == "skipped"
    assert statuses["developer_mode"] == "skipped"
    assert statuses["ddi"] == "skipped"
    assert statuses["tunnel"] == "skipped"
    assert statuses["location_service"] == "skipped"


def test_report_service_unavailable(storage: Storage) -> None:
    manager = FakeManager(devices=[], service_available=False, service_detail="usbmux down")
    report = run(make_diagnostics(manager, storage).report())
    items = {item.id: item for item in report.items}
    assert items["service"].status == "error"
    assert "Apple Mobile Device Service" in items["service"].advice
    assert items["usb"].status == "skipped"


def test_report_pending_simulation_marker(storage: Storage) -> None:
    storage.begin_simulation("session-1", "00008110-001234567890001E")
    manager = FakeManager(devices=[make_device_info()])
    report = run(make_diagnostics(manager, storage).report())
    assert "Pending simulation marker: yes" in report.text
    sidecar_item = next(item for item in report.items if item.id == "sidecar")
    assert sidecar_item.facts["pendingSimulationMarker"] == "true"
    assert "previous run" in sidecar_item.detail


def test_report_ios17_device_items(storage: Storage) -> None:
    info = make_device_info(version="17.4")
    status = DeviceStatus(
        udid=info.udid,
        connected=True,
        trusted=True,
        developer_mode=True,
        ddi_mounted=False,
        tunnel="up",
        location_channel="dvt",
        message="Connected over usb (iOS 17.4)",
    )
    manager = FakeManager(devices=[info], status=status)
    report = run(make_diagnostics(manager, storage).report())
    items = {item.id: item for item in report.items}
    assert items["trust"].status == "ok"
    assert items["developer_mode"].status == "ok"
    assert items["ddi"].status == "skipped"
    assert items["tunnel"].status == "ok"
    assert items["location_service"].status == "ok"


def test_report_ios16_device_items(storage: Storage) -> None:
    info = make_device_info(version="16.7")
    status = DeviceStatus(
        udid=info.udid,
        connected=True,
        trusted=True,
        developer_mode=True,
        ddi_mounted=True,
        tunnel="idle",
        location_channel="legacy",
        message="Connected over usb (iOS 16.7)",
    )
    manager = FakeManager(devices=[info], status=status)
    report = run(make_diagnostics(manager, storage).report())
    items = {item.id: item for item in report.items}
    assert items["ddi"].status == "ok"
    assert items["tunnel"].status == "skipped"
    assert items["location_service"].status == "ok"


def test_report_developer_mode_disabled(storage: Storage) -> None:
    info = make_device_info(version="17.4")
    status = DeviceStatus(
        udid=info.udid,
        connected=True,
        trusted=True,
        developer_mode=False,
        ddi_mounted=None,
        tunnel="failed",
        location_channel="unavailable",
        message="Connected over usb (iOS 17.4)",
    )
    manager = FakeManager(devices=[info], status=status)
    report = run(make_diagnostics(manager, storage).report())
    items = {item.id: item for item in report.items}
    assert items["developer_mode"].status == "error"
    assert items["tunnel"].status == "error"
    assert "tunneld" in items["tunnel"].advice


def test_report_untrusted_device(storage: Storage) -> None:
    info = make_device_info(version="17.4")
    status = DeviceStatus(
        udid=info.udid,
        connected=True,
        trusted=False,
        developer_mode=None,
        ddi_mounted=None,
        tunnel="idle",
        location_channel="unavailable",
        message="Device is not trusted",
    )
    manager = FakeManager(devices=[info], status=status)
    report = run(make_diagnostics(manager, storage).report())
    items = {item.id: item for item in report.items}
    # Unpaired is the normal state before Connect has paired the device; it is a
    # warning with instructions rather than an error.
    assert items["trust"].status == "warn"
    assert "Connect" in items["trust"].advice
    assert "Trust" in items["trust"].advice


def test_report_data_dir_error() -> None:
    manager = FakeManager(devices=[])
    diagnostics = make_diagnostics(manager, None, data_dir=Path("C:/nope"))
    diagnostics._storage = FakeStorage(writable=False)  # type: ignore[assignment]
    report = run(diagnostics.report())
    item = next(item for item in report.items if item.id == "data_dir")
    assert item.status == "error"
    assert "permission" in item.detail.lower()


def test_report_device_status_error_is_reported(storage: Storage) -> None:
    class FailingManager(FakeManager):
        async def get_status(self, udid: str) -> DeviceStatus:
            raise AppError("E_DEVICE_DISCONNECTED", detail="cable pulled")

    manager = FailingManager(devices=[make_device_info()])
    report = run(make_diagnostics(manager, storage).report("00008110-001234567890001E"))
    items = {item.id: item for item in report.items}
    assert items["trust"].status == "error"
    assert items["ddi"].status == "skipped"


def test_report_text_is_copyable_ascii_plus_utf8(storage: Storage) -> None:
    report = run(make_diagnostics(FakeManager(devices=[make_device_info()]), storage).report())
    encoded = report.text.encode("utf-8")
    assert encoded.decode("utf-8") == report.text
    assert "\r" not in report.text


def test_report_location_probe_error(storage: Storage) -> None:
    manager = FakeManager(devices=[make_device_info()], probe=("error", "channel failed"))
    report = run(make_diagnostics(manager, storage).report())
    item = next(item for item in report.items if item.id == "location_service")
    assert item.status == "error"
    assert item.advice


def test_report_frozen_facts(storage: Storage) -> None:
    report = run(make_diagnostics(FakeManager(devices=[]), storage).report())
    sidecar_item = next(item for item in report.items if item.id == "sidecar")
    assert sidecar_item.facts["pythonVersion"]
    assert "frozen" in sidecar_item.facts
    assert sidecar_item.facts["protocolVersion"] == "1"
