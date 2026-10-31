"""Domain models and schema validation for the PAQESTRA RPC contract.

Every type here mirrors the TypeScript declarations in
``app/src/shared/types.ts``. All request parameters are validated in this
module before any business logic runs; invalid types/ranges raise
:class:`~paqestra_sidecar.errors.InvalidParamsError`, which the RPC layer maps
to JSON-RPC ``-32602``.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Final

from .errors import InvalidParamsError

# ---------------------------------------------------------------------------
# Contract constants
# ---------------------------------------------------------------------------

PROTOCOL_VERSION: Final = 1

MIN_ROUTE_POINTS: Final = 2
MAX_ROUTE_POINTS: Final = 10_000
MIN_SEGMENT_METERS: Final = 0.5
MIN_SPEED_MPS: Final = 0.5
MAX_SPEED_MPS: Final = 30.0
MIN_TICK_INTERVAL_MS: Final = 200
MAX_TICK_INTERVAL_MS: Final = 60_000
DEFAULT_TICK_INTERVAL_MS: Final = 1_000
COORD_DECIMALS: Final = 6

CONNECTION_TYPES: Final = ("usb", "network")
TUNNEL_STATES: Final = ("idle", "starting", "up", "failed")
LOCATION_CHANNELS: Final = ("legacy", "dvt", "unavailable")
SIM_STATES: Final = ("idle", "running", "paused", "stopping")
DIAGNOSTIC_STATUSES: Final = ("ok", "warn", "error", "skipped")
LOG_LEVELS: Final = ("trace", "debug", "info", "warn", "error")
FAVORITE_KINDS: Final = ("location", "route")
MAP_PROVIDERS: Final = ("osm", "amap", "tencent", "custom")
UNIT_SYSTEMS: Final = ("metric", "imperial")

MAX_NAME_LENGTH: Final = 200
MAX_UDID_LENGTH: Final = 255
MAX_TILE_URL_LENGTH: Final = 2048
MAX_API_KEY_LENGTH: Final = 512

#: Default settings; ``data_dir`` is informational and supplied by the service.
DEFAULT_SETTINGS: Final[dict[str, Any]] = {
    "defaultSpeedMps": 1.4,
    "tickIntervalMs": DEFAULT_TICK_INTERVAL_MS,
    "units": "metric",
    "mapProvider": "amap",
    "mapCustomTileUrl": "",
    "mapApiKey": "",
    "updateCheckEnabled": True,
}

#: Default progress cadence cap (5 Hz) referenced by docs/RPC.md.
MAX_PROGRESS_HZ: Final = 5


# ---------------------------------------------------------------------------
# Low-level schema helpers
# ---------------------------------------------------------------------------

_MISSING = object()


def _invalid(detail: str) -> InvalidParamsError:
    return InvalidParamsError(detail)


def expect_mapping(value: Any, name: str) -> Mapping[str, Any]:
    if not isinstance(value, Mapping):
        raise _invalid(f"{name} must be an object")
    return value


def expect_sequence(value: Any, name: str) -> Sequence[Any]:
    if isinstance(value, (str, bytes)) or not isinstance(value, Sequence):
        raise _invalid(f"{name} must be an array")
    return value


def expect_str(
    value: Any,
    name: str,
    *,
    min_length: int = 0,
    max_length: int = MAX_NAME_LENGTH,
    allow_blank: bool = False,
) -> str:
    if not isinstance(value, str):
        raise _invalid(f"{name} must be a string")
    if not allow_blank and not value.strip():
        raise _invalid(f"{name} must not be blank")
    if len(value) < min_length:
        raise _invalid(f"{name} must be at least {min_length} characters long")
    if len(value) > max_length:
        raise _invalid(f"{name} must be at most {max_length} characters long")
    if any(ord(char) < 0x20 for char in value):
        raise _invalid(f"{name} must not contain control characters")
    return value


def expect_number(
    value: Any,
    name: str,
    *,
    minimum: float | None = None,
    maximum: float | None = None,
) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise _invalid(f"{name} must be a number")
    number = float(value)
    if math.isnan(number) or math.isinf(number):
        raise _invalid(f"{name} must be a finite number")
    if minimum is not None and number < minimum:
        raise _invalid(f"{name} must be >= {minimum}")
    if maximum is not None and number > maximum:
        raise _invalid(f"{name} must be <= {maximum}")
    return number


def expect_bool(value: Any, name: str) -> bool:
    if not isinstance(value, bool):
        raise _invalid(f"{name} must be a boolean")
    return value


def expect_optional(value: Any, name: str, *, default: Any) -> Any:
    return default if value is None else value


def expect_uint(value: Any, name: str, *, minimum: int = 0, maximum: int | None = None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise _invalid(f"{name} must be an integer")
    if value < minimum:
        raise _invalid(f"{name} must be >= {minimum}")
    if maximum is not None and value > maximum:
        raise _invalid(f"{name} must be <= {maximum}")
    return value


def reject_unknown_keys(mapping: Mapping[str, Any], allowed: Sequence[str], name: str) -> None:
    unknown = sorted(set(mapping) - set(allowed))
    if unknown:
        raise _invalid(f"{name} has unknown field(s): {', '.join(unknown)}")


def parse_udid(value: Any, name: str = "udid") -> str:
    if not isinstance(value, str):
        raise _invalid(f"{name} must be a string")
    candidate = value.strip()
    if not candidate:
        raise _invalid(f"{name} must not be blank")
    if len(candidate) > MAX_UDID_LENGTH:
        raise _invalid(f"{name} must be at most {MAX_UDID_LENGTH} characters long")
    if any(ord(char) < 0x20 for char in candidate):
        raise _invalid(f"{name} must not contain control characters")
    return candidate


def round_coord(value: float) -> float:
    """Round a WGS84 coordinate to the contract's 6 decimal places."""
    return round(float(value), COORD_DECIMALS)


def utc_now_iso() -> str:
    """Current UTC time as ISO-8601 with a ``Z`` suffix (millisecond precision)."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


# ---------------------------------------------------------------------------
# Geography models
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class LatLng:
    """A WGS84 coordinate rounded to 6 decimal places."""

    lat: float
    lng: float

    def to_dict(self) -> dict[str, float]:
        return {"lat": self.lat, "lng": self.lng}


def parse_latlng(value: Any, name: str) -> LatLng:
    mapping = expect_mapping(value, name)
    lat = expect_number(mapping.get("lat", _MISSING), f"{name}.lat", minimum=-90.0, maximum=90.0)
    lng = expect_number(mapping.get("lng", _MISSING), f"{name}.lng", minimum=-180.0, maximum=180.0)
    return LatLng(round_coord(lat), round_coord(lng))


def parse_points(value: Any, name: str = "points") -> list[LatLng]:
    sequence = expect_sequence(value, name)
    if len(sequence) > MAX_ROUTE_POINTS:
        raise _invalid(f"{name} must contain at most {MAX_ROUTE_POINTS} points")
    points: list[LatLng] = []
    for index, item in enumerate(sequence):
        points.append(parse_latlng(item, f"{name}[{index}]"))
    return points


def parse_ios_major(version: str | None) -> int | None:
    """Return the iOS major version (``"17.4.1"`` -> ``17``) or ``None``."""
    if not version:
        return None
    head = str(version).strip().split(".", 1)[0]
    try:
        return int(head)
    except ValueError:
        return None


def parse_ios_version(version: str | None) -> tuple[int, int] | None:
    """Return ``(major, minor)`` for an iOS version string, or ``None``."""
    if not version:
        return None
    parts = str(version).strip().split(".")
    try:
        major = int(parts[0])
    except (IndexError, ValueError):
        return None
    try:
        minor = int(parts[1]) if len(parts) > 1 else 0
    except ValueError:
        minor = 0
    return major, minor


# ---------------------------------------------------------------------------
# Device models
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class DeviceModel:
    identifier: str
    name: str
    product_type: str

    def to_dict(self) -> dict[str, str]:
        return {"identifier": self.identifier, "name": self.name, "productType": self.product_type}


@dataclass(frozen=True, slots=True)
class DeviceInfo:
    udid: str
    name: str
    model: DeviceModel
    ios_version: str
    connection: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "udid": self.udid,
            "name": self.name,
            "model": self.model.to_dict(),
            "iosVersion": self.ios_version,
            "connection": self.connection,
        }


@dataclass(slots=True)
class DeviceStatus:
    udid: str
    connected: bool
    trusted: bool | None
    developer_mode: bool | None
    ddi_mounted: bool | None
    tunnel: str
    location_channel: str
    message: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "udid": self.udid,
            "connected": self.connected,
            "trusted": self.trusted,
            "developerMode": self.developer_mode,
            "ddiMounted": self.ddi_mounted,
            "tunnel": self.tunnel,
            "locationChannel": self.location_channel,
            "message": self.message,
        }


@dataclass(frozen=True, slots=True)
class TunnelStatus:
    udid: str
    status: str
    detail: str
    port: int | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "udid": self.udid,
            "status": self.status,
            "detail": self.detail,
            "port": self.port,
        }


# ---------------------------------------------------------------------------
# Simulation models
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class SimProgress:
    session_id: str
    index: int
    lat: float
    lng: float
    distance: float
    total_distance: float
    remaining: float
    elapsed_ms: int
    eta_ms: int
    speed_mps: float
    progress: float
    loops_completed: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "sessionId": self.session_id,
            "index": self.index,
            "lat": self.lat,
            "lng": self.lng,
            "distance": self.distance,
            "totalDistance": self.total_distance,
            "remaining": self.remaining,
            "elapsedMs": self.elapsed_ms,
            "etaMs": self.eta_ms,
            "speedMps": self.speed_mps,
            "progress": self.progress,
            "loopsCompleted": self.loops_completed,
        }


@dataclass(frozen=True, slots=True)
class SimStatus:
    state: str
    session_id: str | None
    device_udid: str | None
    progress: SimProgress | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "state": self.state,
            "sessionId": self.session_id,
            "deviceUdid": self.device_udid,
            "progress": self.progress.to_dict() if self.progress is not None else None,
        }


@dataclass(frozen=True, slots=True)
class SimStartParams:
    points: list[LatLng]
    speed_mps: float
    loop: bool
    tick_interval_ms: int = DEFAULT_TICK_INTERVAL_MS
    udid: str | None = None


@dataclass(frozen=True, slots=True)
class RouteValidation:
    ok: bool
    distance_meters: float
    segment_count: int
    duration_seconds: float
    errors: list[str]
    warnings: list[str]
    bbox: dict[str, float] | None

    def to_dict(self) -> dict[str, Any]:
        return {
            "ok": self.ok,
            "distanceMeters": self.distance_meters,
            "segmentCount": self.segment_count,
            "durationSeconds": self.duration_seconds,
            "errors": list(self.errors),
            "warnings": list(self.warnings),
            "bbox": dict(self.bbox) if self.bbox is not None else None,
        }


# ---------------------------------------------------------------------------
# Diagnostics models
# ---------------------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class DiagnosticItem:
    id: str
    status: str
    title: str
    detail: str
    advice: str
    facts: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "status": self.status,
            "title": self.title,
            "detail": self.detail,
            "advice": self.advice,
            "facts": dict(self.facts),
        }


@dataclass(frozen=True, slots=True)
class DiagnosticReport:
    generated_at: str
    platform: str
    app_version: str
    sidecar_version: str
    items: list[DiagnosticItem]
    text: str

    def summary(self) -> dict[str, int]:
        summary = {"ok": 0, "warn": 0, "error": 0, "skipped": 0}
        for item in self.items:
            if item.status in summary:
                summary[item.status] += 1
        return summary

    def to_dict(self) -> dict[str, Any]:
        return {
            "generatedAt": self.generated_at,
            "platform": self.platform,
            "appVersion": self.app_version,
            "sidecarVersion": self.sidecar_version,
            "items": [item.to_dict() for item in self.items],
            "summary": self.summary(),
            "text": self.text,
        }


# ---------------------------------------------------------------------------
# Settings / favorites / logs
# ---------------------------------------------------------------------------


@dataclass(slots=True)
class AppSettings:
    default_speed_mps: float = 1.4
    tick_interval_ms: int = DEFAULT_TICK_INTERVAL_MS
    units: str = "metric"
    map_provider: str = "amap"
    map_custom_tile_url: str = ""
    map_api_key: str = ""
    update_check_enabled: bool = True
    data_dir: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "defaultSpeedMps": self.default_speed_mps,
            "tickIntervalMs": self.tick_interval_ms,
            "units": self.units,
            "mapProvider": self.map_provider,
            "mapCustomTileUrl": self.map_custom_tile_url,
            "mapApiKey": self.map_api_key,
            "updateCheckEnabled": self.update_check_enabled,
            "dataDir": self.data_dir,
        }

    @classmethod
    def from_dict(cls, data: Mapping[str, Any], data_dir: str) -> AppSettings:
        settings = cls(data_dir=data_dir)
        for key in DEFAULT_SETTINGS:
            if key in data:
                settings._set_field(key, data[key])
        return settings

    def apply_patch(self, patch: Any) -> AppSettings:
        mapping = expect_mapping(patch, "patch")
        allowed = (*tuple(DEFAULT_SETTINGS), "dataDir")
        reject_unknown_keys(mapping, allowed, "patch")
        for key, value in mapping.items():
            if key == "dataDir":
                # dataDir is informational: the renderer may echo it back in a
                # full settings object, but the real data directory is owned by
                # the sidecar process and cannot be changed at runtime.
                continue
            self._set_field(key, value)
        return self

    def _set_field(self, key: str, value: Any) -> None:
        if key == "defaultSpeedMps":
            self.default_speed_mps = expect_number(
                value, key, minimum=MIN_SPEED_MPS, maximum=MAX_SPEED_MPS
            )
        elif key == "tickIntervalMs":
            self.tick_interval_ms = expect_uint(
                value, key, minimum=MIN_TICK_INTERVAL_MS, maximum=MAX_TICK_INTERVAL_MS
            )
        elif key == "units":
            self.units = _expect_enum(value, key, UNIT_SYSTEMS)
        elif key == "mapProvider":
            self.map_provider = _expect_enum(value, key, MAP_PROVIDERS)
        elif key == "mapCustomTileUrl":
            url = expect_str(value, key, max_length=MAX_TILE_URL_LENGTH, allow_blank=True).strip()
            if url and not (url.startswith("http://") or url.startswith("https://")):
                raise _invalid(f"{key} must be an http(s) URL")
            if url and "{" in url and not all(token in url for token in ("{z}", "{x}", "{y}")):
                raise _invalid(f"{key} must contain {{z}}, {{x}} and {{y}} placeholders")
            self.map_custom_tile_url = url
        elif key == "mapApiKey":
            self.map_api_key = expect_str(
                value, key, max_length=MAX_API_KEY_LENGTH, allow_blank=True
            ).strip()
        elif key == "updateCheckEnabled":
            self.update_check_enabled = expect_bool(value, key)
        elif key == "dataDir":
            expect_str(value, key, max_length=MAX_TILE_URL_LENGTH, allow_blank=True)
        else:  # pragma: no cover - guarded by reject_unknown_keys
            raise _invalid(f"unknown settings key: {key}")


def _expect_enum(value: Any, name: str, allowed: Sequence[str]) -> str:
    if not isinstance(value, str) or value not in allowed:
        raise _invalid(f"{name} must be one of: {', '.join(allowed)}")
    return value


@dataclass(frozen=True, slots=True)
class FavoriteSaveParams:
    kind: str
    name: str
    id: int | None = None
    lat: float | None = None
    lng: float | None = None
    points: list[LatLng] | None = None
    speed_mps: float | None = None


@dataclass(frozen=True, slots=True)
class LogEntry:
    time: str
    level: str
    source: str
    scope: str
    message: str

    def to_dict(self) -> dict[str, str]:
        return {
            "time": self.time,
            "level": self.level,
            "source": self.source,
            "scope": self.scope,
            "message": self.message,
        }


# ---------------------------------------------------------------------------
# Request parameter parsers
# ---------------------------------------------------------------------------


def parse_device_udid_params(params: Any) -> str:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("udid",), "params")
    return parse_udid(mapping.get("udid", _MISSING))


def parse_optional_udid_params(params: Any) -> str | None:
    if params is None:
        return None
    if not isinstance(params, Mapping):
        raise _invalid("params must be an object when provided")
    reject_unknown_keys(params, ("udid",), "params")
    udid = params.get("udid")
    if udid is None:
        return None
    return parse_udid(udid)


def parse_set_location_params(params: Any) -> tuple[LatLng, str | None]:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("lat", "lng", "udid"), "params")
    lat = expect_number(mapping.get("lat", _MISSING), "lat", minimum=-90.0, maximum=90.0)
    lng = expect_number(mapping.get("lng", _MISSING), "lng", minimum=-180.0, maximum=180.0)
    udid = mapping.get("udid")
    return (
        LatLng(round_coord(lat), round_coord(lng)),
        parse_udid(udid) if udid is not None else None,
    )


def parse_sim_start_params(params: Any) -> SimStartParams:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("points", "speedMps", "loop", "tickIntervalMs", "udid"), "params")
    points = parse_points(mapping.get("points", _MISSING), "points")
    speed = expect_number(
        mapping.get("speedMps", _MISSING),
        "speedMps",
        minimum=MIN_SPEED_MPS,
        maximum=MAX_SPEED_MPS,
    )
    if "loop" not in mapping:
        raise _invalid("loop must be a boolean")
    loop = expect_bool(mapping["loop"], "loop")
    tick = mapping.get("tickIntervalMs")
    tick_interval = (
        DEFAULT_TICK_INTERVAL_MS
        if tick is None
        else expect_uint(
            tick,
            "tickIntervalMs",
            minimum=MIN_TICK_INTERVAL_MS,
            maximum=MAX_TICK_INTERVAL_MS,
        )
    )
    udid_value = mapping.get("udid")
    udid = parse_udid(udid_value) if udid_value is not None else None
    return SimStartParams(
        points=points,
        speed_mps=speed,
        loop=loop,
        tick_interval_ms=tick_interval,
        udid=udid,
    )


def parse_route_validate_params(params: Any) -> list[LatLng]:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("points",), "params")
    return parse_points(mapping.get("points", _MISSING), "points")


def parse_sim_stop_params(params: Any) -> bool:
    """Return whether the simulated location should be cleared (default true)."""
    if params is None:
        return True
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("clear",), "params")
    clear = mapping.get("clear")
    if clear is None:
        return True
    return expect_bool(clear, "clear")


def parse_favorite_save_params(params: Any) -> FavoriteSaveParams:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(
        mapping, ("id", "kind", "name", "lat", "lng", "points", "speedMps"), "params"
    )
    kind = _expect_enum(mapping.get("kind", _MISSING), "kind", FAVORITE_KINDS)
    name = expect_str(mapping.get("name", _MISSING), "name", max_length=MAX_NAME_LENGTH)
    favorite_id: int | None = None
    if mapping.get("id") is not None:
        favorite_id = expect_uint(mapping["id"], "id", minimum=1)

    lat: float | None = None
    lng: float | None = None
    points: list[LatLng] | None = None
    speed: float | None = None

    if kind == "location":
        if mapping.get("lat") is None or mapping.get("lng") is None:
            raise _invalid("lat and lng are required for a location favorite")
        lat = expect_number(mapping["lat"], "lat", minimum=-90.0, maximum=90.0)
        lng = expect_number(mapping["lng"], "lng", minimum=-180.0, maximum=180.0)
        lat, lng = round_coord(lat), round_coord(lng)
        if mapping.get("points") is not None:
            raise _invalid("points must be omitted for a location favorite")
        if mapping.get("speedMps") is not None:
            raise _invalid("speedMps must be omitted for a location favorite")
    else:
        if mapping.get("points") is None:
            raise _invalid("points are required for a route favorite")
        points = parse_points(mapping["points"], "points")
        if mapping.get("lat") is not None or mapping.get("lng") is not None:
            raise _invalid("lat and lng must be omitted for a route favorite")
        default_speed = DEFAULT_SETTINGS["defaultSpeedMps"]
        speed = expect_number(
            mapping.get("speedMps", default_speed),
            "speedMps",
            minimum=MIN_SPEED_MPS,
            maximum=MAX_SPEED_MPS,
        )
    return FavoriteSaveParams(
        kind=kind,
        name=name,
        id=favorite_id,
        lat=lat,
        lng=lng,
        points=points,
        speed_mps=speed,
    )


def parse_favorite_delete_params(params: Any) -> int:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("id",), "params")
    return expect_uint(mapping.get("id", _MISSING), "id", minimum=1)


def parse_log_tail_params(params: Any) -> tuple[str | None, int]:
    if params is None:
        return None, 200
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("level", "limit"), "params")
    level = mapping.get("level")
    if level is not None:
        level = _expect_enum(level, "level", LOG_LEVELS)
    limit_value = mapping.get("limit")
    limit = (
        200 if limit_value is None else expect_uint(limit_value, "limit", minimum=1, maximum=2000)
    )
    return level, limit


def parse_settings_patch_params(params: Any) -> Any:
    mapping = expect_mapping(params, "params")
    reject_unknown_keys(mapping, ("patch",), "params")
    if "patch" not in mapping:
        raise _invalid("patch is required")
    return mapping["patch"]
