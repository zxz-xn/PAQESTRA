"""Route geometry and the simulator state machine.

Geometry
--------
Distances use the haversine formula on a mean Earth radius (IUGG
``6371008.8 m``). Interpolation happens along the great circle between two
consecutive points, parameterised by arc length, which keeps segments correct
when they cross the antimeridian (lng wrap-around) or pass near a pole. Points
are rounded to the contract's 6 decimal places only when they are emitted.

State machine
-------------
``idle -> running -> paused -> running -> stopping -> idle``

* Only one session may exist at a time.
* ``stop`` (or an error, a disconnect, or process shutdown) sends ``clear``
  **at most once** for a session; :meth:`RouteEngine._clear_once` is the single
  place that talks to the location sink about clearing and it records the
  attempt before awaiting, so re-entry can never double-clear.
* Timing uses a monotonic clock. The elapsed time excludes paused periods and
  the distance advanced per tick is derived from the real elapsed time, so a
  delayed event loop (Windows scheduling, GC) does not slow the simulation.
"""

from __future__ import annotations

import asyncio
import contextlib
import math
import time
import uuid
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import Final, Protocol, TypeVar

from .errors import AppError
from .models import (
    DEFAULT_TICK_INTERVAL_MS,
    MAX_ROUTE_POINTS,
    MAX_SPEED_MPS,
    MAX_TICK_INTERVAL_MS,
    MIN_ROUTE_POINTS,
    MIN_SEGMENT_METERS,
    MIN_SPEED_MPS,
    MIN_TICK_INTERVAL_MS,
    LatLng,
    RouteValidation,
    SimProgress,
    SimStatus,
    round_coord,
)

EARTH_RADIUS_M: Final = 6_371_008.8

T = TypeVar("T")
MaybeAsyncCallback = Callable[[T], Awaitable[None] | None]


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------


def _unit_vector(point: LatLng) -> tuple[float, float, float]:
    lat = math.radians(point.lat)
    lng = math.radians(point.lng)
    cos_lat = math.cos(lat)
    return (cos_lat * math.cos(lng), cos_lat * math.sin(lng), math.sin(lat))


def _vector_to_latlng(vector: tuple[float, float, float]) -> LatLng:
    x, y, z = vector
    norm = math.sqrt(x * x + y * y + z * z) or 1.0
    x, y, z = x / norm, y / norm, z / norm
    lat = math.degrees(math.asin(max(-1.0, min(1.0, z))))
    lng = math.degrees(math.atan2(y, x))
    return LatLng(round_coord(lat), round_coord(lng))


def _dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _cross(
    a: tuple[float, float, float], b: tuple[float, float, float]
) -> tuple[float, float, float]:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def _normalize(vector: tuple[float, float, float]) -> tuple[float, float, float]:
    norm = math.sqrt(_dot(vector, vector))
    if norm == 0.0:
        return (1.0, 0.0, 0.0)
    return (vector[0] / norm, vector[1] / norm, vector[2] / norm)


def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two WGS84 points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    delta_phi = phi2 - phi1
    delta_lambda = math.radians(lng2 - lng1)
    sin_phi = math.sin(delta_phi / 2.0)
    sin_lambda = math.sin(delta_lambda / 2.0)
    a = sin_phi * sin_phi + math.cos(phi1) * math.cos(phi2) * sin_lambda * sin_lambda
    # Floating point error can push ``a`` marginally outside [0, 1].
    a = max(0.0, min(1.0, a))
    return 2.0 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def distance_between(a: LatLng, b: LatLng) -> float:
    return haversine(a.lat, a.lng, b.lat, b.lng)


def interpolate(a: LatLng, b: LatLng, fraction: float) -> LatLng:
    """Interpolate along the great circle from ``a`` to ``b``.

    ``fraction`` is the fraction of the arc length, so the returned point is
    equally spaced in meters regardless of latitude. Works across the
    antimeridian and through the poles; near-antipodal points fall back to a
    deterministic half-circle because infinitely many great circles connect
    them.
    """
    if fraction <= 0.0:
        return a
    if fraction >= 1.0:
        return b
    vector_a = _unit_vector(a)
    vector_b = _unit_vector(b)
    dot = max(-1.0, min(1.0, _dot(vector_a, vector_b)))
    omega = math.acos(dot)
    sin_omega = math.sin(omega)
    if omega < 1e-12:
        return a
    if sin_omega < 1e-9:
        # Antipodal (or nearly) points: pick a deterministic orthogonal axis and
        # rotate ``a`` by ``fraction * pi`` around it.
        axis = (0.0, 0.0, 1.0) if abs(vector_a[0]) < 0.9 else (1.0, 0.0, 0.0)
        perpendicular = _normalize(_cross(vector_a, axis))
        angle = fraction * math.pi
        rotated = (
            vector_a[0] * math.cos(angle) + (_cross(perpendicular, vector_a)[0]) * math.sin(angle),
            vector_a[1] * math.cos(angle) + (_cross(perpendicular, vector_a)[1]) * math.sin(angle),
            vector_a[2] * math.cos(angle) + (_cross(perpendicular, vector_a)[2]) * math.sin(angle),
        )
        return _vector_to_latlng(rotated)
    scale_a = math.sin((1.0 - fraction) * omega) / sin_omega
    scale_b = math.sin(fraction * omega) / sin_omega
    combined = (
        vector_a[0] * scale_a + vector_b[0] * scale_b,
        vector_a[1] * scale_a + vector_b[1] * scale_b,
        vector_a[2] * scale_a + vector_b[2] * scale_b,
    )
    return _vector_to_latlng(combined)


@dataclass(frozen=True, slots=True)
class RouteGeometry:
    """Precomputed polyline geometry for fast arc-length lookups."""

    points: tuple[LatLng, ...]
    segment_lengths: tuple[float, ...]
    cumulative: tuple[float, ...]
    total_distance: float

    @classmethod
    def build(cls, points: Sequence[LatLng]) -> RouteGeometry:
        if len(points) < 2:
            raise AppError("E_INVALID_ROUTE", detail="route must contain at least 2 points")
        segments: list[float] = []
        cumulative: list[float] = [0.0]
        for index in range(len(points) - 1):
            length = distance_between(points[index], points[index + 1])
            segments.append(length)
            cumulative.append(cumulative[-1] + length)
        return cls(
            points=tuple(points),
            segment_lengths=tuple(segments),
            cumulative=tuple(cumulative),
            total_distance=cumulative[-1],
        )

    def point_at(self, distance_m: float) -> tuple[int, LatLng]:
        """Return ``(segment_index, point)`` at an arc-length position."""
        total = self.total_distance
        if total <= 0.0:
            return 0, self.points[0]
        clamped = max(0.0, min(total, distance_m))
        # Binary search for the segment containing ``clamped``.
        low, high = 0, len(self.segment_lengths) - 1
        while low < high:
            mid = (low + high) // 2
            if self.cumulative[mid + 1] < clamped:
                low = mid + 1
            else:
                high = mid
        index = low
        length = self.segment_lengths[index]
        if length <= 0.0:
            return index, self.points[index]
        fraction = (clamped - self.cumulative[index]) / length
        return index, interpolate(self.points[index], self.points[index + 1], fraction)

    @property
    def bbox(self) -> dict[str, float]:
        lats = [point.lat for point in self.points]
        lngs = [point.lng for point in self.points]
        return {
            "minLat": min(lats),
            "maxLat": max(lats),
            "minLng": min(lngs),
            "maxLng": max(lngs),
        }


def validate_route(points: Sequence[LatLng], default_speed_mps: float = 1.4) -> RouteValidation:
    """Validate a route the same way ``route.validate`` reports it.

    ``errors`` make ``ok`` false; they describe why the route cannot be
    simulated. ``warnings`` are advisory only.
    """
    errors: list[str] = []
    warnings: list[str] = []
    count = len(points)
    if count < MIN_ROUTE_POINTS:
        errors.append(f"route must contain at least {MIN_ROUTE_POINTS} points")
    if count > MAX_ROUTE_POINTS:
        errors.append(f"route must contain at most {MAX_ROUTE_POINTS} points")

    segment_count = 0
    total_distance = 0.0
    segments: list[float] = []
    max_segment = 0.0
    geometry: RouteGeometry | None = None
    if count >= 2:
        try:
            geometry = RouteGeometry.build(points)
        except AppError as exc:  # pragma: no cover - defensive, count guard above
            errors.append(str(exc))
            geometry = None
        if geometry is not None:
            segment_count = len(geometry.segment_lengths)
            segments = list(geometry.segment_lengths)
            total_distance = geometry.total_distance
            max_segment = max(segments) if segments else 0.0
            for index, length in enumerate(segments):
                if length <= MIN_SEGMENT_METERS:
                    errors.append(
                        f"segment {index} is {length:.3f} m long; "
                        f"adjacent points must be more than {MIN_SEGMENT_METERS} m apart"
                    )
                    if len(errors) >= 20:
                        errors.append("further segment errors omitted")
                        break

    if geometry is not None:
        if total_distance < 10.0 and not errors:
            warnings.append("route is shorter than 10 m")
        if max_segment > 50_000.0:
            warnings.append(
                f"a segment is longer than 50 km ({max_segment / 1000.0:.1f} km); "
                "the simulated position will move very fast"
            )
        if count > 5_000:
            warnings.append("route has more than 5000 points; editing may be slow")

    bbox = geometry.bbox if geometry is not None else None
    duration = total_distance / default_speed_mps if default_speed_mps > 0 else 0.0
    return RouteValidation(
        ok=not errors,
        distance_meters=round(total_distance, 3),
        segment_count=segment_count,
        duration_seconds=round(duration, 3),
        errors=errors,
        warnings=warnings,
        bbox=bbox,
    )


# ---------------------------------------------------------------------------
# Location sink protocol
# ---------------------------------------------------------------------------


class LocationSink(Protocol):
    """Minimal write side of a location channel (legacy or DVT)."""

    async def set_lat_lng(self, lat: float, lng: float) -> None: ...

    async def clear(self) -> None: ...


class SimulatorHooks(Protocol):
    """Callbacks the service installs to forward engine state over RPC."""

    async def on_progress(self, progress: SimProgress) -> None: ...

    async def on_state(self, status: SimStatus) -> None: ...

    async def on_error(self, error: AppError) -> None: ...


async def _maybe_await(value: Awaitable[None] | None) -> None:
    if value is not None:
        await value


# ---------------------------------------------------------------------------
# Simulator engine
# ---------------------------------------------------------------------------


class RouteEngine:
    """Single-session route simulator driven by a monotonic clock."""

    def __init__(
        self,
        *,
        clock: Callable[[], float] = time.monotonic,
        hooks: SimulatorHooks | None = None,
        auto_tick: bool = True,
    ) -> None:
        self._clock = clock
        self._hooks = hooks
        self._auto_tick = auto_tick
        self._status = "idle"
        self._session_id: str | None = None
        self._device_udid: str | None = None
        self._geometry: RouteGeometry | None = None
        self._speed_mps = 1.4
        self._loop = False
        self._tick_interval_s = DEFAULT_TICK_INTERVAL_MS / 1000.0
        self._distance = 0.0
        self._lap_distance = 0.0
        self._loops_completed = 0
        self._active_elapsed = 0.0
        self._segment_started_at = 0.0
        self._last_progress: SimProgress | None = None
        self._sink: LocationSink | None = None
        self._clear_attempted = False
        self._clear_succeeded = False
        self._task: asyncio.Task[None] | None = None
        self._lock = asyncio.Lock()

    # -- accessors ---------------------------------------------------------

    @property
    def status(self) -> SimStatus:
        return SimStatus(
            state=self._status,
            session_id=self._session_id,
            device_udid=self._device_udid,
            progress=self._last_progress,
        )

    @property
    def state(self) -> str:
        return self._status

    @property
    def session_id(self) -> str | None:
        return self._session_id

    @property
    def device_udid(self) -> str | None:
        return self._device_udid

    @property
    def has_pending_clear(self) -> bool:
        """True when a session was interrupted without a confirmed clear."""
        return self._sink is not None and not self._clear_attempted

    @property
    def clear_attempted(self) -> bool:
        """Whether the current/last session already attempted its single ``clear``."""
        return self._clear_attempted

    @property
    def clear_succeeded(self) -> bool:
        """Whether the single ``clear`` attempt for the last session succeeded."""
        return self._clear_succeeded

    # -- lifecycle ---------------------------------------------------------

    def set_hooks(self, hooks: SimulatorHooks | None) -> None:
        self._hooks = hooks

    async def start(
        self,
        points: Sequence[LatLng],
        *,
        speed_mps: float,
        loop: bool,
        sink: LocationSink,
        udid: str | None = None,
        tick_interval_ms: int = DEFAULT_TICK_INTERVAL_MS,
        session_id: str | None = None,
    ) -> SimStatus:
        async with self._lock:
            if self._status in ("running", "paused", "stopping"):
                raise AppError(
                    "E_SIM_ALREADY_RUNNING",
                    detail=f"simulation state is {self._status}",
                )
            if len(points) < MIN_ROUTE_POINTS:
                raise AppError(
                    "E_INVALID_ROUTE",
                    detail=f"route must contain at least {MIN_ROUTE_POINTS} points",
                )
            if len(points) > MAX_ROUTE_POINTS:
                raise AppError(
                    "E_INVALID_ROUTE",
                    detail=f"route must contain at most {MAX_ROUTE_POINTS} points",
                )
            if not (MIN_SPEED_MPS <= speed_mps <= MAX_SPEED_MPS):
                raise AppError(
                    "E_INVALID_ROUTE",
                    detail=f"speedMps must be between {MIN_SPEED_MPS} and {MAX_SPEED_MPS}",
                )
            if not (MIN_TICK_INTERVAL_MS <= tick_interval_ms <= MAX_TICK_INTERVAL_MS):
                raise AppError(
                    "E_INVALID_ROUTE",
                    detail=(
                        f"tickIntervalMs must be between {MIN_TICK_INTERVAL_MS} and "
                        f"{MAX_TICK_INTERVAL_MS}"
                    ),
                )
            geometry = RouteGeometry.build(points)
            for index, length in enumerate(geometry.segment_lengths):
                if length <= MIN_SEGMENT_METERS:
                    raise AppError(
                        "E_INVALID_ROUTE",
                        detail=(
                            f"segment {index} is {length:.3f} m long; adjacent points must be "
                            f"more than {MIN_SEGMENT_METERS} m apart"
                        ),
                    )

            self._geometry = geometry
            self._speed_mps = float(speed_mps)
            self._loop = bool(loop)
            self._tick_interval_s = tick_interval_ms / 1000.0
            self._distance = 0.0
            self._lap_distance = 0.0
            self._loops_completed = 0
            self._active_elapsed = 0.0
            self._clear_attempted = False
            self._clear_succeeded = False
            self._sink = sink
            self._session_id = session_id or uuid.uuid4().hex
            self._device_udid = udid
            self._last_progress = None
            self._status = "running"
            now = self._clock()
            self._segment_started_at = now
            await self._emit_state()

        # Send the first position immediately so the device jumps to the start
        # point without waiting a full tick.
        try:
            start_point = geometry.point_at(0.0)[1]
            await sink.set_lat_lng(start_point.lat, start_point.lng)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._fail_session(exc)
            raise
        self._start_task()
        return self.status

    async def pause(self) -> SimStatus:
        async with self._lock:
            if self._status != "running":
                raise AppError("E_SIM_NOT_RUNNING", detail=f"simulation state is {self._status}")
            self._accumulate_elapsed()
            self._status = "paused"
            await self._cancel_task()
            await self._emit_state()
            return self.status

    async def resume(self) -> SimStatus:
        async with self._lock:
            if self._status != "paused":
                raise AppError("E_SIM_NOT_RUNNING", detail=f"simulation state is {self._status}")
            self._segment_started_at = self._clock()
            self._status = "running"
            await self._emit_state()
        self._start_task()
        return self.status

    async def stop(self, *, clear: bool = True) -> SimStatus:
        async with self._lock:
            if self._status not in ("running", "paused", "stopping"):
                return self.status
            self._accumulate_elapsed()
            self._status = "stopping"
            await self._cancel_task()
            await self._emit_state()
            if clear:
                await self._clear_once()
            self._status = "idle"
            self._session_id = None
            self._device_udid = None
            self._last_progress = None
            self._sink = None
            await self._emit_state()
            return self.status

    async def notify_device_lost(self, detail: str = "device disconnected") -> SimStatus:
        """Stop after a disconnect and best-effort clear (clear is likely N/A)."""
        was_active = self._status in ("running", "paused", "stopping")
        status = await self.stop(clear=True)
        if was_active:
            await self._emit_error(AppError("E_DEVICE_DISCONNECTED", detail=detail, retriable=True))
        return status

    async def force_clear(self) -> bool:
        """Best-effort clear used during shutdown; returns True when sent."""
        async with self._lock:
            if self._status in ("running", "paused", "stopping"):
                self._accumulate_elapsed()
                self._status = "stopping"
                await self._cancel_task()
                await self._emit_state()
            cleared = await self._clear_once()
            if self._status not in ("idle",):
                self._status = "idle"
                self._session_id = None
                self._device_udid = None
                self._last_progress = None
                self._sink = None
                await self._emit_state()
            return cleared

    async def tick_once(self) -> bool:
        """Advance exactly one tick (deterministic stepping for tests/embedders).

        Only available when the engine was created with ``auto_tick=False``; a
        normal engine drives itself with an asyncio task.
        """
        if self._status != "running":
            return False
        return await self._tick()

    # -- internals ---------------------------------------------------------

    def _start_task(self) -> None:
        if not self._auto_tick:
            return
        if self._task is not None and not self._task.done():
            return
        self._task = asyncio.create_task(self._run(), name="pacesync-sim-tick")

    async def _cancel_task(self) -> None:
        task = self._task
        self._task = None
        if task is None or task.done():
            return
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await task

    async def _run(self) -> None:
        try:
            while self._status == "running":
                await asyncio.sleep(self._tick_interval_s)
                if self._status != "running":
                    return
                finished = await self._tick()
                if finished:
                    return
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # pragma: no cover - defensive: _tick handles most
            await self._fail_session(exc)

    async def _tick(self) -> bool:
        """Advance the simulation one tick. Returns True when the route ended."""
        geometry = self._geometry
        sink = self._sink
        if geometry is None or sink is None:
            return True
        now = self._clock()
        delta_seconds = max(0.0, now - self._segment_started_at)
        self._segment_started_at = now
        self._active_elapsed += delta_seconds
        advance = self._speed_mps * delta_seconds
        total = geometry.total_distance
        if not self._loop:
            # Never claim more distance than the route itself.
            advance = min(advance, max(0.0, total - self._lap_distance))
        self._distance += advance
        self._lap_distance += advance

        loops = 0
        if self._loop:
            if total > 0.0:
                while self._lap_distance >= total:
                    self._lap_distance -= total
                    loops += 1
            self._loops_completed += loops
        finished = False
        if not self._loop and self._lap_distance >= total:
            self._lap_distance = total
            finished = True

        index, point = geometry.point_at(self._lap_distance)
        try:
            await sink.set_lat_lng(point.lat, point.lng)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            await self._fail_session(exc)
            return True

        progress = self._build_progress(index, point, total)
        self._last_progress = progress
        await self._emit_progress(progress)
        if finished:
            await self._finish_session()
        return finished

    def _build_progress(self, index: int, point: LatLng, total: float) -> SimProgress:
        remaining = max(0.0, total - self._lap_distance)
        elapsed_ms = round(self._elapsed_seconds() * 1000.0)
        eta_ms = round(remaining / self._speed_mps * 1000.0) if self._speed_mps > 0 else 0
        progress = (self._lap_distance / total) if total > 0.0 else 0.0
        return SimProgress(
            session_id=self._session_id or "",
            index=index,
            lat=round_coord(point.lat),
            lng=round_coord(point.lng),
            distance=round(self._distance, 3),
            total_distance=round(total, 3),
            remaining=round(remaining, 3),
            elapsed_ms=elapsed_ms,
            eta_ms=eta_ms,
            speed_mps=self._speed_mps,
            progress=round(max(0.0, min(1.0, progress)), 6),
            loops_completed=self._loops_completed,
        )

    async def _finish_session(self) -> None:
        """Route completed (non-loop): restore the real location exactly once."""
        async with self._lock:
            if self._status != "running":
                return
            self._status = "stopping"
            await self._emit_state()
            await self._clear_once()
            self._status = "idle"
            self._session_id = None
            self._device_udid = None
            self._sink = None
            await self._emit_state()

    async def _fail_session(self, exc: BaseException) -> None:
        """Handle a location-channel failure: clear best-effort, go idle, report."""
        async with self._lock:
            if self._status == "idle":
                return
            was_active = self._status in ("running", "paused", "stopping")
            self._status = "stopping"
            if self._task is not None and self._task is not asyncio.current_task():
                await self._cancel_task()
            else:
                self._task = None
            await self._emit_state()
            await self._clear_once()
            self._status = "idle"
            self._session_id = None
            self._device_udid = None
            self._last_progress = None
            self._sink = None
            await self._emit_state()
        if was_active:
            error = (
                exc
                if isinstance(exc, AppError)
                else AppError(
                    "E_LOCATION_SERVICE_UNAVAILABLE",
                    detail=f"{exc.__class__.__name__}: {exc}",
                    retriable=True,
                )
            )
            await self._emit_error(error)

    async def _clear_once(self) -> bool:
        """Send ``clear`` at most once for the current session. Returns success."""
        if self._clear_attempted:
            return False
        self._clear_attempted = True
        sink = self._sink
        if sink is None:
            return False
        try:
            await sink.clear()
            self._clear_succeeded = True
            return True
        except asyncio.CancelledError:
            raise
        except Exception:
            # Best effort: the device went away or the service already died.
            self._clear_succeeded = False
            return False

    def _accumulate_elapsed(self) -> None:
        if self._status == "running":
            now = self._clock()
            self._active_elapsed += max(0.0, now - self._segment_started_at)
            self._segment_started_at = now

    def _elapsed_seconds(self) -> float:
        if self._status == "running":
            return self._active_elapsed + max(0.0, self._clock() - self._segment_started_at)
        return self._active_elapsed

    async def _emit_progress(self, progress: SimProgress) -> None:
        if self._hooks is not None:
            await _maybe_await(self._hooks.on_progress(progress))

    async def _emit_state(self) -> None:
        if self._hooks is not None:
            await _maybe_await(self._hooks.on_state(self.status))

    async def _emit_error(self, error: AppError) -> None:
        if self._hooks is not None:
            await _maybe_await(self._hooks.on_error(error))


__all__ = [
    "EARTH_RADIUS_M",
    "LocationSink",
    "RouteEngine",
    "RouteGeometry",
    "SimulatorHooks",
    "distance_between",
    "haversine",
    "interpolate",
    "validate_route",
]
