"""Diagnostics: nine fixed checks with a redacted, copy-pasteable report.

Item order is fixed by docs/RPC.md and is part of the renderer contract:

1. ``sidecar``          - sidecar process and Python runtime
2. ``service``          - Apple Mobile Device Service / usbmuxd
3. ``usb``              - devices visible over USB / Wi-Fi
4. ``trust``            - pairing trust
5. ``developer_mode``   - Developer Mode (iOS 16+)
6. ``ddi``              - Developer Disk Image (required on iOS 16)
7. ``tunnel``           - RSD tunnel (iOS 17+)
8. ``location_service`` - location simulation service reachability
9. ``data_dir``         - PAQESTRA data directory writability

Every string in the report is redacted through the secret registry, so UDIDs
only ever appear as ``***abcd``. The report never changes device state.
"""

from __future__ import annotations

import contextlib
import os
import platform
import sys
import time
from pathlib import Path
from typing import Any, Final

from .errors import AppError
from .logging_setup import SECRETS, get_logger
from .models import (
    DeviceStatus,
    DiagnosticItem,
    DiagnosticReport,
    parse_ios_major,
    utc_now_iso,
)
from .storage import Storage

logger = get_logger("diagnostics")

DIAGNOSTIC_IDS: Final = (
    "sidecar",
    "service",
    "usb",
    "trust",
    "developer_mode",
    "ddi",
    "tunnel",
    "location_service",
    "data_dir",
)

_TITLES: Final[dict[str, str]] = {
    "sidecar": "Sidecar process",
    "service": "Apple Mobile Device Service",
    "usb": "USB devices",
    "trust": "Pairing trust",
    "developer_mode": "Developer Mode",
    "ddi": "Developer Disk Image",
    "tunnel": "RSD tunnel",
    "location_service": "Location simulation service",
    "data_dir": "Data directory",
}


class Diagnostics:
    """Builds :class:`DiagnosticReport` from the live sidecar state."""

    def __init__(
        self,
        manager: Any,
        storage: Storage,
        *,
        version: str,
        protocol_version: int,
        started_at: float,
        data_dir: Path,
    ) -> None:
        self._manager = manager
        self._storage = storage
        self._version = version
        self._protocol_version = protocol_version
        self._started_at = started_at
        self._data_dir = Path(data_dir)

    async def report(self, udid: str | None = None) -> DiagnosticReport:
        generated_at = utc_now_iso()
        items: list[DiagnosticItem] = []

        dirty = self._safe_read_dirty()
        items.append(await self._sidecar_item(dirty))

        service_ok, _service_detail = await self._service_item()
        items.append(service_ok)

        devices, service_available, service_unavailable_detail = await self._safe_list_devices()
        usb_item, target_udid = self._usb_item(
            devices, service_available, service_unavailable_detail, udid
        )
        items.append(usb_item)

        status: DeviceStatus | None = None
        status_error: AppError | None = None
        if target_udid is not None:
            SECRETS.register(target_udid)
            try:
                status = await self._manager.get_status(target_udid)
            except AppError as exc:
                status_error = exc
            except Exception as exc:  # pragma: no cover - defensive
                status_error = AppError("E_INTERNAL", detail=str(exc))
        items.extend(self._device_items(target_udid, status, status_error))

        registration = self._manager.get_location_channel
        del registration  # documented API presence check only
        probe_status, probe_detail = await self._safe_probe(target_udid)
        items.append(
            self._item(
                "location_service",
                probe_status,
                probe_detail,
                advice=self._location_advice(probe_status),
                facts={"channel": self._channel_name(status)},
            )
        )
        items.append(self._data_dir_item())

        summary = {"ok": 0, "warn": 0, "error": 0, "skipped": 0}
        for item in items:
            summary[item.status] += 1
        text = self._render_text(generated_at, items, summary, dirty)
        return DiagnosticReport(
            generated_at=generated_at,
            platform=f"{platform.system()} {platform.release()} ({platform.machine()})",
            app_version=self._version,
            sidecar_version=self._version,
            items=items,
            text=text,
        )

    # -- individual checks -------------------------------------------------

    async def _sidecar_item(self, dirty: dict[str, Any]) -> DiagnosticItem:
        uptime_ms = int((time.monotonic() - self._started_at) * 1000)
        frozen = bool(getattr(sys, "frozen", False))
        details = [
            f"Python {platform.python_version()} on {platform.platform()}",
            f"Sidecar version {self._version}, protocol version {self._protocol_version}",
            f"Uptime {uptime_ms / 1000:.1f} s, frozen={str(frozen).lower()}",
        ]
        if dirty.get("active"):
            details.append(
                "A previous run left a simulation marker: the device may still be using a "
                "simulated location. Reconnect the device and stop/clear it."
            )
        return self._item(
            "sidecar",
            "ok",
            "; ".join(details),
            advice="" if not dirty.get("active") else "Stop or clear the simulation to reset it.",
            facts={
                "pythonVersion": platform.python_version(),
                "pythonImplementation": platform.python_implementation(),
                "executable": sys.executable or "",
                "frozen": str(frozen).lower(),
                "pid": str(os.getpid()),
                "uptimeMs": str(uptime_ms),
                "protocolVersion": str(self._protocol_version),
                "sidecarVersion": self._version,
                "pendingSimulationMarker": str(bool(dirty.get("active"))).lower(),
            },
        )

    async def _service_item(self) -> tuple[DiagnosticItem, str]:
        available, detail = await self._safe_check_service()
        if available:
            return (
                self._item(
                    "service",
                    "ok",
                    "Apple Mobile Device Service / usbmuxd is reachable",
                    advice="",
                    facts={"available": "true"},
                ),
                detail,
            )
        return (
            self._item(
                "service",
                "error",
                detail,
                advice=(
                    "Install the classic iTunes package (which includes Apple Mobile Device "
                    "Service), make sure the service is running, then retry."
                ),
                facts={"available": "false"},
            ),
            detail,
        )

    def _usb_item(
        self,
        devices: list[Any],
        service_available: bool,
        service_detail: str,
        requested_udid: str | None,
    ) -> tuple[DiagnosticItem, str | None]:
        facts = {"deviceCount": str(len(devices))}
        if devices:
            facts["devices"] = ", ".join(SECRETS.redact(info.udid) for info in devices)
        if not service_available:
            return (
                self._item(
                    "usb",
                    "skipped",
                    f"USB visibility cannot be checked: {service_detail}",
                    advice="Fix the Apple Mobile Device Service first.",
                    facts=facts,
                ),
                requested_udid,
            )
        if requested_udid is not None and not any(info.udid == requested_udid for info in devices):
            facts["requested"] = SECRETS.redact(requested_udid)
            return (
                self._item(
                    "usb",
                    "error",
                    f"The requested device ({SECRETS.redact(requested_udid)}) is not connected",
                    advice="Reconnect the iPhone with a USB cable, unlock it and retry.",
                    facts=facts,
                ),
                requested_udid,
            )
        if requested_udid is not None:
            return (
                self._item(
                    "usb",
                    "ok",
                    "The requested device is visible",
                    advice="",
                    facts=facts,
                ),
                requested_udid,
            )
        if not devices:
            return (
                self._item(
                    "usb",
                    "warn",
                    "No iOS device is visible over USB or Wi-Fi",
                    advice=(
                        "Connect an iPhone with a USB cable, unlock it and tap Trust. Wi-Fi "
                        "discovery needs the classic iTunes Apple Mobile Device Service."
                    ),
                    facts=facts,
                ),
                None,
            )
        if len(devices) > 1:
            return (
                self._item(
                    "usb",
                    "ok",
                    f"{len(devices)} devices are visible; the first one is inspected",
                    advice="Choose a device to inspect all device-specific checks.",
                    facts=facts,
                ),
                devices[0].udid,
            )
        return (
            self._item("usb", "ok", "One iOS device is visible", advice="", facts=facts),
            devices[0].udid,
        )

    def _device_items(
        self,
        udid: str | None,
        status: DeviceStatus | None,
        status_error: AppError | None,
    ) -> list[DiagnosticItem]:
        if udid is None:
            detail = "No device is connected, so device-specific checks were skipped"
            return [
                self._item(
                    item_id, "skipped", detail, advice=self._select_device_advice(), facts={}
                )
                for item_id in ("trust", "developer_mode", "ddi", "tunnel")
            ]
        facts = {"udid": SECRETS.redact(udid)}
        if status_error is not None:
            error_detail = status_error.detail or status_error.message
            return [
                self._item(
                    "trust",
                    "error",
                    f"Device status is unavailable: {error_detail}",
                    advice=status_error.hint,
                    facts=facts,
                ),
                self._item(
                    "developer_mode",
                    "skipped",
                    "Device status is unavailable",
                    advice="Fix the device connection first.",
                    facts=facts,
                ),
                self._item(
                    "ddi",
                    "skipped",
                    "Device status is unavailable",
                    advice="Fix the device connection first.",
                    facts=facts,
                ),
                self._item(
                    "tunnel",
                    "skipped",
                    "Device status is unavailable",
                    advice="Fix the device connection first.",
                    facts=facts,
                ),
            ]
        assert status is not None
        return [
            self._trust_item(status, facts),
            self._developer_mode_item(status, facts),
            self._ddi_item(status, facts),
            self._tunnel_item(status, facts),
        ]

    def _trust_item(self, status: DeviceStatus, facts: dict[str, str]) -> DiagnosticItem:
        if status.trusted is True:
            return self._item("trust", "ok", "Device is paired and trusted", advice="", facts=facts)
        if status.trusted is False:
            # Diagnostics only probes with autopair=False, so a first-time user
            # always lands here before Connect has had a chance to pair. Do not
            # report this as an error or testers think the app is broken.
            return self._item(
                "trust",
                "warn",
                "This computer is not paired with the device yet",
                advice=(
                    "Click Connect in PAQESTRA now and look at the iPhone: tap Trust and "
                    "enter the passcode. If no prompt appears, try another data cable or USB "
                    "port, check Settings > Face ID & Passcode > Allow Access When Locked > "
                    "Accessories, then reconnect. Only if the prompt still never appears, "
                    "reset pairing on the iPhone: Settings > General > Transfer or Reset "
                    "iPhone > Reset > Reset Location & Privacy."
                ),
                facts=facts,
            )
        return self._item(
            "trust",
            "warn",
            "Pairing state could not be determined",
            advice="Unlock the iPhone and reconnect it.",
            facts=facts,
        )

    def _developer_mode_item(self, status: DeviceStatus, facts: dict[str, str]) -> DiagnosticItem:
        version = str(getattr(status, "message", "") or "")
        del version
        if status.developer_mode is True:
            return self._item(
                "developer_mode", "ok", "Developer Mode is enabled", advice="", facts=facts
            )
        if status.developer_mode is False:
            return self._item(
                "developer_mode",
                "error",
                "Developer Mode is disabled",
                advice=(
                    "On iOS 16+, open Settings > Privacy & Security > Developer Mode, enable "
                    "it and restart the device."
                ),
                facts=facts,
            )
        return self._item(
            "developer_mode",
            "skipped",
            "Developer Mode is not applicable or its state is unknown",
            advice="iOS 16+ requires Developer Mode for developer services.",
            facts=facts,
        )

    def _ddi_item(self, status: DeviceStatus, facts: dict[str, str]) -> DiagnosticItem:
        major = getattr(status, "ios_major", None)
        if major is None:
            major = parse_ios_major(_version_from_message(status.message))
        if major is not None and major >= 17:
            return self._item(
                "ddi",
                "skipped",
                "iOS 17+ mounts its personalized Developer Disk Image over the RSD tunnel; "
                "run Connect to prepare it",
                advice="Connect the device to mount the Developer Disk Image.",
                facts=facts,
            )
        if status.ddi_mounted is True:
            return self._item(
                "ddi", "ok", "Developer Disk Image is mounted", advice="", facts=facts
            )
        if status.ddi_mounted is False:
            return self._item(
                "ddi",
                "error",
                "Developer Disk Image is not mounted",
                advice="Connect the device so PAQESTRA can download and mount it.",
                facts=facts,
            )
        return self._item(
            "ddi",
            "warn",
            "Developer Disk Image state is unknown",
            advice="Connect the device and retry.",
            facts=facts,
        )

    def _tunnel_item(self, status: DeviceStatus, facts: dict[str, str]) -> DiagnosticItem:
        major = parse_ios_major(_version_from_message(status.message))
        if major is not None and major < 17:
            return self._item(
                "tunnel",
                "skipped",
                "RSD tunnels are only used on iOS 17 and later",
                advice="No tunnel is needed on this device.",
                facts=facts,
            )
        if status.tunnel == "up":
            return self._item("tunnel", "ok", "RSD tunnel is up", advice="", facts=facts)
        if status.tunnel == "failed":
            return self._item(
                "tunnel",
                "error",
                "RSD tunnel failed",
                advice=(
                    "Reconnect the device. On iOS 17.0-17.3 with Windows, start tunneld as "
                    "administrator; on iOS 17.4+ retry Connect."
                ),
                facts=facts,
            )
        if status.tunnel == "starting":
            return self._item(
                "tunnel",
                "warn",
                "RSD tunnel is starting",
                advice="Wait for the tunnel to come up, then retry.",
                facts=facts,
            )
        return self._item(
            "tunnel",
            "warn",
            "RSD tunnel is not established",
            advice=(
                "Run Connect. On iOS 17.0-17.3 with Windows you need to start tunneld as "
                "administrator first."
            ),
            facts=facts,
        )

    def _data_dir_item(self) -> DiagnosticItem:
        writable, detail = self._safe_check_writable()
        facts = {"path": SECRETS.redact(str(self._data_dir))}
        if writable:
            return self._item(
                "data_dir",
                "ok",
                f"Data directory is writable: {SECRETS.redact(str(detail))}",
                advice="",
                facts=facts,
            )
        return self._item(
            "data_dir",
            "error",
            f"Data directory is not writable: {SECRETS.redact(str(detail))}",
            advice="Check permissions and free disk space for the data directory.",
            facts=facts,
        )

    # -- helpers -----------------------------------------------------------

    def _item(
        self,
        item_id: str,
        status: str,
        detail: str,
        *,
        advice: str,
        facts: dict[str, str],
    ) -> DiagnosticItem:
        redacted_facts = {
            SECRETS.redact(str(key)): SECRETS.redact(str(value))
            for key, value in facts.items()
            if value != ""
        }
        return DiagnosticItem(
            id=item_id,
            status=status,
            title=_TITLES[item_id],
            detail=SECRETS.redact(detail),
            advice=SECRETS.redact(advice),
            facts=redacted_facts,
        )

    def _render_text(
        self,
        generated_at: str,
        items: list[DiagnosticItem],
        summary: dict[str, int],
        dirty: dict[str, Any],
    ) -> str:
        lines = [
            "PAQESTRA diagnostic report",
            f"Generated: {generated_at}",
            f"Platform: {platform.system()} {platform.release()} ({platform.machine()})",
            f"Sidecar version: {self._version}",
            f"Protocol version: {self._protocol_version}",
            f"Python: {platform.python_version()}",
            f"Data directory: {SECRETS.redact(str(self._data_dir))}",
            f"Pending simulation marker: {'yes' if dirty.get('active') else 'no'}",
            "",
        ]
        for index, item in enumerate(items, start=1):
            lines.append(f"{index}. [{item.status.upper()}] {item.id} - {item.title}")
            lines.append(f"   {item.detail}")
            if item.advice:
                lines.append(f"   Advice: {item.advice}")
            for key, value in item.facts.items():
                lines.append(f"   {key}: {value}")
            lines.append("")
        lines.append(
            "Summary: "
            f"ok={summary.get('ok', 0)} warn={summary.get('warn', 0)} "
            f"error={summary.get('error', 0)} skipped={summary.get('skipped', 0)}"
        )
        return SECRETS.redact("\n".join(lines))

    def _safe_read_dirty(self) -> dict[str, Any]:
        try:
            return self._storage.read_state()
        except Exception:
            return {"active": False}

    async def _safe_list_devices(self) -> tuple[list[Any], bool, str]:
        try:
            return await self._manager.list_devices()
        except Exception as exc:
            return [], False, f"{exc.__class__.__name__}: {exc}"

    async def _safe_check_service(self) -> tuple[bool, str]:
        try:
            return await self._manager.check_service()
        except Exception as exc:
            return False, f"{exc.__class__.__name__}: {exc}"

    async def _safe_probe(self, udid: str | None) -> tuple[str, str]:
        try:
            return await self._manager.probe_location_channel(udid)
        except AppError as exc:
            return "error", exc.detail or exc.message
        except Exception as exc:
            return "error", f"{exc.__class__.__name__}: {exc}"

    def _safe_check_writable(self) -> tuple[bool, str]:
        try:
            return self._storage.check_writable()
        except Exception as exc:
            return False, f"{exc.__class__.__name__}: {exc}"

    @staticmethod
    def _channel_name(status: DeviceStatus | None) -> str:
        return status.location_channel if status is not None else "unavailable"

    @staticmethod
    def _select_device_advice() -> str:
        return "Connect an iPhone over USB, unlock it and tap Trust, then run diagnostics again."

    @staticmethod
    def _location_advice(status: str) -> str:
        if status == "ok":
            return ""
        if status == "warn":
            return "Run Connect so PAQESTRA can prepare the Developer Disk Image and channel."
        if status == "error":
            return (
                "Reconnect the device and retry. If it keeps failing, export this report for "
                "support."
            )
        return "Connect and prepare the device to test the location service."


def _version_from_message(message: str) -> str | None:
    """Best-effort extraction of ``iOS x.y`` from a status message."""
    marker = "iOS "
    index = message.find(marker)
    if index < 0:
        return None
    tail = message[index + len(marker) :]
    token = tail.split(")", 1)[0].split(" ", 1)[0].strip()
    return token or None


def register_diagnostic_secrets(udids: list[str | None]) -> None:
    with contextlib.suppress(Exception):
        for udid in udids:
            SECRETS.register(udid)


__all__ = ["DIAGNOSTIC_IDS", "Diagnostics", "register_diagnostic_secrets"]
