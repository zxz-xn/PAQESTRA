"""Legacy location channel framing and error translation tests."""

from __future__ import annotations

import struct
from typing import Any

import pytest

from conftest import FakeLockdown, run
from paqestra_sidecar.errors import AppError
from paqestra_sidecar.location import (
    LEGACY_CMD_CLEAR,
    LEGACY_CMD_SET,
    LEGACY_SERVICE_NAME,
    LegacyLocationChannel,
    encode_legacy_clear_payload,
    encode_legacy_set_payload,
    translate_location_error,
)


class ConnectionTerminatedError(Exception):
    """Named like the pymobiledevice3 exception for the name-based mapping."""


class NotPairedError(Exception):
    pass


class FailingService:
    def __init__(self, error: BaseException) -> None:
        self.error = error
        self.closed = False

    async def sendall(self, _data: bytes) -> None:
        raise self.error

    async def close(self) -> None:
        self.closed = True


class FailingLockdown(FakeLockdown):
    def __init__(self, error: BaseException) -> None:
        super().__init__("00008110-001234567890001E", version="16.7")
        self.error = error
        self.open_calls = 0

    async def start_lockdown_developer_service(self, _name: str) -> Any:
        self.open_calls += 1
        return FailingService(self.error)


# ---------------------------------------------------------------------------
# Wire format
# ---------------------------------------------------------------------------


def test_legacy_set_payload_matches_dtsimulatelocation_format() -> None:
    payload = encode_legacy_set_payload(37.7749, -122.4194)
    expected = (
        struct.pack(">I", LEGACY_CMD_SET)
        + struct.pack(">I", 7)
        + b"37.7749"
        + struct.pack(">I", 9)
        + b"-122.4194"
    )
    assert payload == expected


def test_legacy_set_payload_structure() -> None:
    payload = encode_legacy_set_payload(1.25, 2.5)
    command = struct.unpack_from(">I", payload, 0)[0]
    assert command == 0
    lat_length = struct.unpack_from(">I", payload, 4)[0]
    lat = payload[8 : 8 + lat_length]
    lng_length = struct.unpack_from(">I", payload, 8 + lat_length)[0]
    lng = payload[8 + lat_length + 4 :]
    assert lat == b"1.25"
    assert lng == b"2.5"
    assert lng_length == 3


def test_legacy_set_payload_uses_str_float_like_library() -> None:
    # pymobiledevice3 uses str(float), so integral values carry a trailing ".0".
    payload = encode_legacy_set_payload(37.0, -122.0)
    assert b"37.0" in payload
    assert b"-122.0" in payload


def test_legacy_clear_payload() -> None:
    assert encode_legacy_clear_payload() == struct.pack(">I", LEGACY_CMD_CLEAR)
    assert encode_legacy_clear_payload() == b"\x00\x00\x00\x01"


def test_legacy_service_name_constant() -> None:
    assert LEGACY_SERVICE_NAME == "com.apple.dt.simulatelocation"


# ---------------------------------------------------------------------------
# Channel
# ---------------------------------------------------------------------------


def test_legacy_channel_sends_frames_over_one_connection() -> None:
    lockdown = FakeLockdown("00008110-001234567890001E", version="16.7")
    channel = LegacyLocationChannel(lockdown)

    async def scenario() -> None:
        await channel.open()
        await channel.set_lat_lng(1.5, 2.5)
        await channel.set_lat_lng(3.5, 4.5)
        await channel.clear()
        await channel.close()

    run(scenario())
    assert len(lockdown.developer_service_calls) == 1
    assert lockdown.developer_service_calls[0] == LEGACY_SERVICE_NAME
    sent = lockdown.service.sent
    assert sent[0] == encode_legacy_set_payload(1.5, 2.5)
    assert sent[1] == encode_legacy_set_payload(3.5, 4.5)
    assert sent[2] == encode_legacy_clear_payload()
    assert channel.is_open is False


def test_legacy_channel_reopens_after_connection_error() -> None:
    lockdown = FailingLockdown(ConnectionTerminatedError("gone"))
    channel = LegacyLocationChannel(lockdown)

    async def scenario() -> None:
        with pytest.raises(AppError) as excinfo:
            await channel.set_lat_lng(1.0, 2.0)
        assert excinfo.value.code == "E_DEVICE_DISCONNECTED"
        with pytest.raises(AppError):
            await channel.clear()

    run(scenario())
    assert lockdown.open_calls == 2
    assert channel.is_open is False


def test_legacy_channel_maps_not_paired() -> None:
    class NotPairedLockdown(FakeLockdown):
        async def start_lockdown_developer_service(self, _name: str) -> Any:
            raise NotPairedError("no pair record")

    channel = LegacyLocationChannel(NotPairedLockdown("00008110-001234567890001E", version="16.7"))

    async def scenario() -> None:
        with pytest.raises(AppError) as excinfo:
            await channel.open()
        assert excinfo.value.code == "E_DEVICE_NOT_TRUSTED"

    run(scenario())


def test_legacy_channel_clear_failure_is_reported() -> None:
    lockdown = FakeLockdown("00008110-001234567890001E", version="16.7")
    channel = LegacyLocationChannel(lockdown)

    async def scenario() -> None:
        await channel.open()
        lockdown.service.sendall = FailingService(ConnectionTerminatedError("gone")).sendall  # type: ignore[method-assign]
        with pytest.raises(AppError) as excinfo:
            await channel.clear()
        assert excinfo.value.code == "E_DEVICE_DISCONNECTED"

    run(scenario())


# ---------------------------------------------------------------------------
# Error translation
# ---------------------------------------------------------------------------


def test_translate_app_error_passthrough() -> None:
    original = AppError("E_SIM_NOT_RUNNING")
    assert translate_location_error(original) is original


def test_translate_timeout_error() -> None:
    assert translate_location_error(TimeoutError("slow")).code == "E_TIMEOUT"


def test_translate_cancelled_error() -> None:
    assert translate_location_error(ConnectionError("reset")).code == "E_DEVICE_DISCONNECTED"


def test_translate_unknown_error_is_location_service_unavailable() -> None:
    assert translate_location_error(RuntimeError("weird")).code == "E_LOCATION_SERVICE_UNAVAILABLE"


def test_translate_missing_service_error() -> None:
    class StartServiceError(Exception):
        pass

    error = translate_location_error(StartServiceError("com.apple.dt.simulatelocation"))
    assert error.code == "E_LOCATION_SERVICE_UNAVAILABLE"
    assert "Developer Disk Image" in (error.detail or "")
