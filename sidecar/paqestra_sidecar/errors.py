"""Application error model.

This module mirrors ``app/src/shared/errors.ts`` exactly:

* :data:`APP_ERROR_CODES` is the same closed set of stable machine codes.
* :class:`AppError` carries ``code``/``message``/``hint``/``detail``/``retriable``.
* :class:`JsonRpcError` models the JSON-RPC 2.0 standard error codes; the RPC
  layer maps it to a response with the given numeric ``code``.
* Every application error crosses the wire as ``code = -32000`` with
  ``data = AppErrorPayload``.

Messages are English because the renderer localizes known codes; the payload
text is what appears verbatim in logs, diagnostics reports and error toasts.
"""

from __future__ import annotations

import re
from typing import Any, Final

# JSON-RPC 2.0 standard error codes (mirrors RPC_ERROR_CODES in errors.ts).
PARSE_ERROR: Final = -32700
INVALID_REQUEST: Final = -32600
METHOD_NOT_FOUND: Final = -32601
INVALID_PARAMS: Final = -32602
INTERNAL_ERROR: Final = -32603
APP_ERROR: Final = -32000

#: Stable application error codes. Keep in sync with ``APP_ERROR_CODES``.
APP_ERROR_CODES: Final = (
    "E_SERVICE_UNAVAILABLE",
    "E_DEVICE_NOT_FOUND",
    "E_DEVICE_NOT_TRUSTED",
    "E_DEVELOPER_MODE_DISABLED",
    "E_DDI_UNAVAILABLE",
    "E_DDI_MOUNT_FAILED",
    "E_TUNNEL_FAILED",
    "E_TUNNEL_NOT_SUPPORTED",
    "E_IOS_UNSUPPORTED",
    "E_LOCATION_SERVICE_UNAVAILABLE",
    "E_SIM_ALREADY_RUNNING",
    "E_SIM_NOT_RUNNING",
    "E_INVALID_ROUTE",
    "E_INVALID_PARAMS",
    "E_DEVICE_DISCONNECTED",
    "E_IO",
    "E_DB",
    "E_TIMEOUT",
    "E_CANCELLED",
    "E_SIDECAR_UNAVAILABLE",
    "E_SIDECAR_CRASHED",
    "E_UPDATE_CHECK_FAILED",
    "E_INTERNAL",
)

#: Default user-facing hint per code (what happened / what to do about it).
DEFAULT_HINTS: Final[dict[str, str]] = {
    "E_SERVICE_UNAVAILABLE": (
        "Install the classic iTunes package, which ships Apple Mobile Device Service, "
        "make sure the service is running, then retry."
    ),
    "E_DEVICE_NOT_FOUND": (
        "Reconnect the iPhone with a USB cable, unlock it, then refresh the device list."
    ),
    "E_DEVICE_NOT_TRUSTED": (
        "Click Connect with the iPhone unlocked and tap Trust (then enter the passcode). "
        "If no prompt appears, reset the pairing on the iPhone: Settings > General > "
        "Transfer or Reset iPhone > Reset > Reset Location & Privacy, then reconnect."
    ),
    "E_DEVELOPER_MODE_DISABLED": (
        "On iOS 17+, open Settings > Privacy & Security > Developer Mode, turn it on and "
        "restart the device, then reconnect."
    ),
    "E_DDI_UNAVAILABLE": (
        "Connect to the internet and retry. If it keeps failing, place the matching "
        "Developer Disk Image in the PAQESTRA data directory manually."
    ),
    "E_DDI_MOUNT_FAILED": (
        "Restart the iPhone, reconnect it with a different USB cable or port, then retry."
    ),
    "E_TUNNEL_FAILED": (
        "Open the diagnostics page and check the tunnel item. Reconnect the device and retry; "
        "on iOS 17.0-17.3 make sure tunneld is running as administrator."
    ),
    "E_TUNNEL_NOT_SUPPORTED": (
        "iOS 17.0-17.3 on Windows requires starting tunneld as administrator. Update iOS to "
        "17.4 or later, or restart PAQESTRA as administrator, then retry."
    ),
    "E_IOS_UNSUPPORTED": (
        "PAQESTRA supports iOS 16, 17 and 18. Update the device to a supported iOS version."
    ),
    "E_LOCATION_SERVICE_UNAVAILABLE": (
        "Open the diagnostics page and check the location service item, reconnect the device "
        "and retry."
    ),
    "E_SIM_ALREADY_RUNNING": "Stop the current simulation before starting a new one.",
    "E_SIM_NOT_RUNNING": "Start a simulation first, then pause or resume it.",
    "E_INVALID_ROUTE": (
        "Check the number of route points (2-10000), the coordinate ranges and that "
        "consecutive points are more than 0.5 m apart."
    ),
    "E_INVALID_PARAMS": "Check the request parameters against the PAQESTRA RPC contract.",
    "E_DEVICE_DISCONNECTED": "Reconnect the iPhone, then start the simulation again.",
    "E_IO": "Check the permissions and free disk space of the PAQESTRA data directory.",
    "E_DB": (
        "Check the permissions and free disk space of the PAQESTRA data directory, then "
        "restart PAQESTRA."
    ),
    "E_TIMEOUT": "Retry the operation.",
    "E_CANCELLED": "Retry the operation.",
    "E_SIDECAR_UNAVAILABLE": "Wait for the sidecar to become ready, or restart PAQESTRA.",
    "E_SIDECAR_CRASHED": (
        "Restart PAQESTRA. If the sidecar keeps crashing, export the log bundle for support."
    ),
    "E_UPDATE_CHECK_FAILED": "Check the network connection and retry later.",
    "E_INTERNAL": (
        "Retry the operation. If it keeps failing, open the Logs page and export the log "
        "bundle for support."
    ),
}

#: Generic message per code, used when a call site does not provide a specific one.
DEFAULT_MESSAGES: Final[dict[str, str]] = {
    "E_SERVICE_UNAVAILABLE": "Apple Mobile Device Service is not available",
    "E_DEVICE_NOT_FOUND": "Device not found",
    "E_DEVICE_NOT_TRUSTED": "Device is not trusted",
    "E_DEVELOPER_MODE_DISABLED": "Developer mode is disabled",
    "E_DDI_UNAVAILABLE": "Developer Disk Image is unavailable",
    "E_DDI_MOUNT_FAILED": "Failed to mount the Developer Disk Image",
    "E_TUNNEL_FAILED": "Failed to establish the RSD tunnel",
    "E_TUNNEL_NOT_SUPPORTED": "The RSD tunnel is not supported on this system",
    "E_IOS_UNSUPPORTED": "iOS version is not supported",
    "E_LOCATION_SERVICE_UNAVAILABLE": "Location simulation service is unavailable",
    "E_SIM_ALREADY_RUNNING": "A simulation is already running",
    "E_SIM_NOT_RUNNING": "No simulation is running",
    "E_INVALID_ROUTE": "Invalid route",
    "E_INVALID_PARAMS": "Invalid parameters",
    "E_DEVICE_DISCONNECTED": "Device disconnected",
    "E_IO": "File I/O error",
    "E_DB": "Database error",
    "E_TIMEOUT": "Operation timed out",
    "E_CANCELLED": "Operation cancelled",
    "E_SIDECAR_UNAVAILABLE": "Sidecar is not available",
    "E_SIDECAR_CRASHED": "Sidecar crashed",
    "E_UPDATE_CHECK_FAILED": "Update check failed",
    "E_INTERNAL": "Internal error",
}

#: Matches classic 40-hex UDIDs and 8-16 hex dashed identifiers, plus the
#: 24-hex identifiers iPhones report without a dash.
_HEX_UDID_RE = re.compile(r"\b[0-9a-fA-F]{40}\b")
_DASHED_UDID_RE = re.compile(r"\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{16}\b")
_COMPACT_UDID_RE = re.compile(r"\b[0-9a-fA-F]{24}\b")


class AppError(Exception):
    """An application-level failure that crosses the wire as an AppErrorPayload."""

    def __init__(
        self,
        code: str,
        message: str | None = None,
        hint: str | None = None,
        detail: str | None = None,
        retriable: bool = False,
    ) -> None:
        if code not in DEFAULT_HINTS:  # pragma: no cover - developer error guard
            raise ValueError(f"unknown application error code: {code!r}")
        resolved_message = message or DEFAULT_MESSAGES[code]
        super().__init__(resolved_message)
        self.code = code
        self.message = resolved_message
        self.hint = hint or DEFAULT_HINTS[code]
        self.detail = detail
        self.retriable = bool(retriable)

    def to_payload(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "code": self.code,
            "message": self.message,
            "hint": self.hint,
        }
        if self.detail:
            payload["detail"] = self.detail
        if self.retriable:
            payload["retriable"] = True
        return payload

    def __str__(self) -> str:  # pragma: no cover - convenience only
        return self.message


class JsonRpcError(Exception):
    """A JSON-RPC 2.0 protocol error (parse/invalid request/method/params/internal)."""

    def __init__(self, code: int, message: str) -> None:
        super().__init__(message)
        self.code = int(code)
        self.message = message


class InvalidParamsError(AppError):
    """Parameter validation failure: wire code -32602 with E_INVALID_PARAMS payload."""

    def __init__(self, detail: str, message: str | None = None) -> None:
        super().__init__(
            "E_INVALID_PARAMS",
            message=message or "Invalid parameters",
            detail=detail,
            retriable=False,
        )


def default_hints_present() -> bool:
    """Every application code has both a default message and an actionable hint."""
    return all(code in DEFAULT_HINTS and code in DEFAULT_MESSAGES for code in APP_ERROR_CODES)


def is_app_error_payload(value: Any) -> bool:
    """Mirror of ``isAppErrorPayload`` from errors.ts."""
    if not isinstance(value, dict):
        return False
    return (
        isinstance(value.get("code"), str)
        and value["code"] in APP_ERROR_CODES
        and isinstance(value.get("message"), str)
        and isinstance(value.get("hint"), str)
    )


def to_app_error_payload(error: BaseException) -> dict[str, Any]:
    """Normalize any exception into an ``AppErrorPayload`` dictionary."""
    if isinstance(error, AppError):
        return error.to_payload()
    message = str(error).strip() or error.__class__.__name__
    return {
        "code": "E_INTERNAL",
        "message": message,
        "hint": DEFAULT_HINTS["E_INTERNAL"],
        "detail": f"{error.__class__.__module__}.{error.__class__.__name__}",
    }


def redact_udid(udid: str | None) -> str:
    """Keep only the last four characters of a UDID, mirroring ``redactUdid``."""
    if not udid:
        return "unknown"
    visible = udid[-4:]
    return f"***{visible}"


def redact_text(text: str) -> str:
    """Redact UDID-shaped tokens inside free text (mirrors ``redactText``)."""
    if not text:
        return text
    redacted = _HEX_UDID_RE.sub(lambda match: redact_udid(match.group(0)), text)
    redacted = _DASHED_UDID_RE.sub(lambda match: redact_udid(match.group(0)), redacted)
    return _COMPACT_UDID_RE.sub(lambda match: redact_udid(match.group(0)), redacted)
