"""Location simulation channels for iOS devices.

Two device mechanisms implement the same :class:`~paqestra_sidecar.route_engine.LocationSink`
contract:

* **legacy** (iOS 16 and below) - the ``com.apple.dt.simulatelocation`` developer
  service. The wire format was verified against pymobiledevice3 11.49.0
  (``pymobiledevice3/services/simulate_location.py``): a big-endian ``u32``
  command (``0`` = set, ``1`` = clear), and for ``set`` two length-prefixed
  ASCII coordinate strings - ``str(latitude)`` and ``str(longitude)``. The
  library opens a fresh developer service connection per command; PAQESTRA
  keeps one connection open for the whole simulation and writes the same
  frames, which matters at the supported 0.2 s tick interval.
* **DVT** (iOS 17+) - ``DvtProvider`` plus ``LocationSimulation`` from
  ``pymobiledevice3.services.dvt.instruments``, using the
  ``simulateLocationWithLatitude:longitude:`` and ``stopLocationSimulation``
  selectors.

Both channels translate library exceptions into :class:`AppError` with stable
codes so the route engine and RPC layer can report actionable failures.
"""

from __future__ import annotations

import asyncio
import contextlib
import struct
from typing import Any, Protocol

from .errors import AppError

#: Developer service used by iOS 16 and below (also ``DtSimulateLocation.SERVICE_NAME``).
LEGACY_SERVICE_NAME = "com.apple.dt.simulatelocation"

#: Legacy command words, big-endian ``u32``.
LEGACY_CMD_SET = 0
LEGACY_CMD_CLEAR = 1

#: Errors that mean the device is gone rather than the service being broken.
_CONNECTION_ERROR_NAMES = frozenset(
    {
        "ConnectionError",
        "ConnectionResetError",
        "ConnectionAbortedError",
        "ConnectionRefusedError",
        "BrokenPipeError",
        "OSError",
        "MuxException",
        "ConnectionTerminatedError",
        "NoDeviceConnectedError",
        "DeviceNotFoundError",
        "InvalidConnectionError",
    }
)
_PAIRING_ERROR_NAMES = frozenset(
    {
        "NotPairedError",
        "PairingError",
        "PairingDialogResponsePendingError",
        "UserDeniedPairingError",
        "FatalPairingError",
        "InvalidHostIDError",
    }
)


def encode_legacy_set_payload(lat: float, lng: float) -> bytes:
    """Encode a legacy ``set`` command exactly like ``DtSimulateLocation.set``.

    ``u32(0) | u32(len(lat)) | lat-ascii | u32(len(lng)) | lng-ascii`` - all
    integers big-endian. pymobiledevice3 builds the coordinate strings with
    ``str(value)``, so PAQESTRA does too (the values have already been rounded
    to 6 decimal places by the contract layer).
    """
    latitude = str(float(lat)).encode("ascii")
    longitude = str(float(lng)).encode("ascii")
    return (
        struct.pack(">I", LEGACY_CMD_SET)
        + struct.pack(">I", len(latitude))
        + latitude
        + struct.pack(">I", len(longitude))
        + longitude
    )


def encode_legacy_clear_payload() -> bytes:
    """Encode a legacy ``clear`` command: a single big-endian ``u32(1)``."""
    return struct.pack(">I", LEGACY_CMD_CLEAR)


def _sdk_exception_types() -> dict[str, type[BaseException]]:
    """Resolve pymobiledevice3 exception classes lazily (tests use fakes)."""
    try:
        from pymobiledevice3 import exceptions as sdk_exceptions
    except Exception:  # pragma: no cover - only when the dependency is missing
        return {}
    wanted = (
        _CONNECTION_ERROR_NAMES
        | _PAIRING_ERROR_NAMES
        | {
            "StartServiceError",
            "DeveloperModeIsNotEnabledError",
            "RSDRequiredError",
            "UserspaceTunnelUnavailableError",
            "TunneldConnectionError",
            "AccessDeniedError",
            "TimeoutError",
        }
    )
    resolved: dict[str, type[BaseException]] = {}
    for name in wanted:
        candidate = getattr(sdk_exceptions, name, None)
        if isinstance(candidate, type) and issubclass(candidate, BaseException):
            resolved[name] = candidate
    return resolved


def translate_location_error(
    exc: BaseException, *, context: str = "location simulation"
) -> AppError:
    """Map a raw library/transport exception to a stable :class:`AppError`."""
    if isinstance(exc, AppError):
        return exc
    name = exc.__class__.__name__
    types = _sdk_exception_types()

    def is_type(type_name: str) -> bool:
        candidate = types.get(type_name)
        return candidate is not None and isinstance(exc, candidate)

    detail = f"{context}: {name}: {exc}"
    if name in _PAIRING_ERROR_NAMES or is_type("NotPairedError"):
        return AppError("E_DEVICE_NOT_TRUSTED", detail=detail, retriable=True)
    if is_type("DeveloperModeIsNotEnabledError"):
        return AppError("E_DEVELOPER_MODE_DISABLED", detail=detail)
    if is_type("RSDRequiredError"):
        return AppError("E_TUNNEL_FAILED", detail=detail, retriable=True)
    if is_type("UserspaceTunnelUnavailableError") or is_type("TunneldConnectionError"):
        return AppError("E_TUNNEL_NOT_SUPPORTED", detail=detail)
    if is_type("AccessDeniedError"):
        return AppError("E_TUNNEL_NOT_SUPPORTED", detail=detail)
    if name in _CONNECTION_ERROR_NAMES or is_type("ConnectionTerminatedError"):
        return AppError("E_DEVICE_DISCONNECTED", detail=detail, retriable=True)
    if name in ("TimeoutError", "CancelledError"):
        if name == "CancelledError":
            return AppError("E_CANCELLED", detail=detail)
        return AppError("E_TIMEOUT", detail=detail, retriable=True)
    if is_type("StartServiceError") or name == "StartServiceError":
        return AppError(
            "E_LOCATION_SERVICE_UNAVAILABLE",
            detail=(
                f"{detail} - the developer service could not be started; make sure the Developer "
                "Disk Image is mounted and Developer Mode is enabled"
            ),
            retriable=True,
        )
    return AppError("E_LOCATION_SERVICE_UNAVAILABLE", detail=detail, retriable=True)


class _SendallService(Protocol):
    async def sendall(self, data: bytes) -> None: ...


class LegacyLocationChannel:
    """Persistent ``com.apple.dt.simulatelocation`` connection (iOS <= 16)."""

    SERVICE_NAME = LEGACY_SERVICE_NAME

    def __init__(self, lockdown: Any, *, service_name: str | None = None) -> None:
        self._lockdown = lockdown
        self._service_name = service_name or LEGACY_SERVICE_NAME
        self._service: _SendallService | None = None

    @property
    def is_open(self) -> bool:
        return self._service is not None

    async def open(self) -> None:
        if self._service is not None:
            return
        try:
            self._service = await self._lockdown.start_lockdown_developer_service(
                self._service_name
            )
        except Exception as exc:
            raise translate_location_error(exc, context=f"opening {self._service_name}") from exc

    async def _ensure_open(self) -> _SendallService:
        if self._service is None:
            await self.open()
        assert self._service is not None  # open() either sets it or raises
        return self._service

    async def set_lat_lng(self, lat: float, lng: float) -> None:
        service = await self._ensure_open()
        try:
            await service.sendall(encode_legacy_set_payload(lat, lng))
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._discard()
            raise translate_location_error(exc, context="legacy set location") from exc

    async def clear(self) -> None:
        service = await self._ensure_open()
        try:
            await service.sendall(encode_legacy_clear_payload())
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._discard()
            raise translate_location_error(exc, context="legacy clear location") from exc

    async def _discard(self) -> None:
        service, self._service = self._service, None
        if service is not None:
            with contextlib.suppress(Exception):
                await service.close()

    async def close(self) -> None:
        await self._discard()


class DvtLocationChannel:
    """``DvtProvider`` + ``LocationSimulation`` channel (iOS 17+)."""

    def __init__(self, dvt_provider: Any) -> None:
        self._provider = dvt_provider
        self._simulation: Any = None

    @property
    def is_open(self) -> bool:
        return self._simulation is not None

    async def open(self) -> None:
        if self._simulation is not None:
            return
        try:
            from pymobiledevice3.services.dvt.instruments.location_simulation import (
                LocationSimulation,
            )

            simulation = LocationSimulation(self._provider)
            await simulation.connect()
        except Exception as exc:
            self._simulation = None
            raise translate_location_error(exc, context="opening DVT LocationSimulation") from exc
        self._simulation = simulation

    async def _ensure_open(self) -> Any:
        if self._simulation is None:
            await self.open()
        assert self._simulation is not None
        return self._simulation

    async def set_lat_lng(self, lat: float, lng: float) -> None:
        simulation = await self._ensure_open()
        try:
            await simulation.set(lat, lng)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self._simulation = None
            raise translate_location_error(exc, context="DVT set location") from exc

    async def clear(self) -> None:
        simulation = await self._ensure_open()
        try:
            await simulation.clear()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            self._simulation = None
            raise translate_location_error(exc, context="DVT clear location") from exc

    async def close(self) -> None:
        simulation, self._simulation = self._simulation, None
        if simulation is not None:
            with contextlib.suppress(Exception):
                await simulation.close()


__all__ = [
    "LEGACY_SERVICE_NAME",
    "DvtLocationChannel",
    "LegacyLocationChannel",
    "encode_legacy_clear_payload",
    "encode_legacy_set_payload",
    "translate_location_error",
]
