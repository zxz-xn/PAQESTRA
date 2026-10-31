"""Geometry and simulation state-machine tests."""

from __future__ import annotations

import asyncio
import math

import pytest

from conftest import FakeChannel, FakeClock, FakeHooks, run
from pacesync_sidecar.errors import AppError
from pacesync_sidecar.models import LatLng
from pacesync_sidecar.route_engine import (
    EARTH_RADIUS_M,
    RouteEngine,
    RouteGeometry,
    distance_between,
    haversine,
    interpolate,
    validate_route,
)


def make_engine(clock: FakeClock | None = None, hooks: FakeHooks | None = None) -> RouteEngine:
    return RouteEngine(
        clock=clock or FakeClock(),
        hooks=hooks or FakeHooks(),
        auto_tick=False,
    )


async def start_session(
    engine: RouteEngine,
    channel: FakeChannel,
    points: list[LatLng],
    *,
    speed: float = 10.0,
    loop: bool = False,
    tick_ms: int = 1000,
) -> None:
    await engine.start(
        points,
        speed_mps=speed,
        loop=loop,
        sink=channel,
        udid="00008110-001234567890001E",
        tick_interval_ms=tick_ms,
        session_id="session-1",
    )


# ---------------------------------------------------------------------------
# Geometry
# ---------------------------------------------------------------------------


def test_haversine_zero_distance() -> None:
    assert haversine(12.34, -56.78, 12.34, -56.78) == pytest.approx(0.0, abs=1e-9)


def test_haversine_one_degree_of_latitude() -> None:
    expected = EARTH_RADIUS_M * math.pi / 180.0
    assert haversine(0.0, 0.0, 1.0, 0.0) == pytest.approx(expected, rel=1e-9)


def test_haversine_is_symmetric() -> None:
    forward = haversine(37.7749, -122.4194, 48.8566, 2.3522)
    backward = haversine(48.8566, 2.3522, 37.7749, -122.4194)
    assert forward == pytest.approx(backward, rel=1e-12)


def test_haversine_across_antimeridian_is_short() -> None:
    distance = haversine(0.0, 179.9, 0.0, -179.9)
    expected = EARTH_RADIUS_M * math.radians(0.2)
    assert distance == pytest.approx(expected, rel=1e-9)


def test_haversine_clamps_antipodal_rounding() -> None:
    # Antipodal points must not raise a math domain error and should be half the circumference.
    distance = haversine(0.0, 0.0, 0.0, 180.0)
    assert distance == pytest.approx(math.pi * EARTH_RADIUS_M, rel=1e-9)


def test_distance_between_wrapper() -> None:
    assert distance_between(LatLng(0.0, 0.0), LatLng(0.0, 1.0)) == pytest.approx(
        haversine(0.0, 0.0, 0.0, 1.0)
    )


def test_interpolate_endpoints() -> None:
    a = LatLng(10.0, 20.0)
    b = LatLng(30.0, 40.0)
    assert interpolate(a, b, 0.0) == a
    assert interpolate(a, b, 1.0) == b


def test_interpolate_midpoint_crosses_antimeridian() -> None:
    a = LatLng(0.0, 179.9)
    b = LatLng(0.0, -179.9)
    midpoint = interpolate(a, b, 0.5)
    assert abs(midpoint.lat) < 1e-9
    assert abs(abs(midpoint.lng) - 180.0) < 1e-6


def test_interpolate_quarter_across_antimeridian() -> None:
    point = interpolate(LatLng(0.0, 179.9), LatLng(0.0, -179.9), 0.25)
    assert point.lng == pytest.approx(179.95, abs=1e-6)


def test_interpolate_over_the_pole() -> None:
    midpoint = interpolate(LatLng(89.9, 0.0), LatLng(89.9, 180.0), 0.5)
    assert midpoint.lat == pytest.approx(90.0, abs=1e-6)


def test_interpolate_degenerate_segment_returns_start() -> None:
    a = LatLng(1.0, 2.0)
    assert interpolate(a, a, 0.5) == a


def test_interpolate_antipodal_is_deterministic() -> None:
    first = interpolate(LatLng(0.0, 0.0), LatLng(0.0, 180.0), 0.25)
    second = interpolate(LatLng(0.0, 0.0), LatLng(0.0, 180.0), 0.25)
    assert first == second
    assert -90.0 <= first.lat <= 90.0
    assert -180.0 <= first.lng <= 180.0


# ---------------------------------------------------------------------------
# Route geometry / validation
# ---------------------------------------------------------------------------


def test_route_geometry_builds_cumulative_lengths() -> None:
    geometry = RouteGeometry.build([LatLng(0.0, 0.0), LatLng(0.0, 0.001), LatLng(0.0, 0.002)])
    segment = haversine(0.0, 0.0, 0.0, 0.001)
    assert geometry.segment_lengths == pytest.approx((segment, segment))
    assert geometry.total_distance == pytest.approx(segment * 2)
    assert geometry.cumulative == pytest.approx((0.0, segment, segment * 2))


def test_route_geometry_rejects_single_point() -> None:
    with pytest.raises(AppError) as excinfo:
        RouteGeometry.build([LatLng(0.0, 0.0)])
    assert excinfo.value.code == "E_INVALID_ROUTE"


def test_route_geometry_point_at_edges() -> None:
    points = [LatLng(0.0, 0.0), LatLng(0.0, 0.001), LatLng(0.0, 0.002)]
    geometry = RouteGeometry.build(points)
    assert geometry.point_at(0.0) == (0, points[0])
    index, end = geometry.point_at(geometry.total_distance)
    assert index == 1
    assert end.lng == pytest.approx(0.002, abs=1e-6)


def test_route_geometry_bbox() -> None:
    geometry = RouteGeometry.build([LatLng(1.0, 2.0), LatLng(3.0, 4.0)])
    assert geometry.bbox == {"minLat": 1.0, "maxLat": 3.0, "minLng": 2.0, "maxLng": 4.0}


def test_validate_route_ok() -> None:
    result = validate_route([LatLng(0.0, 0.0), LatLng(0.0, 0.001)], default_speed_mps=1.4)
    assert result.ok is True
    assert result.segment_count == 1
    assert result.distance_meters == pytest.approx(111.19, abs=0.1)
    assert result.duration_seconds == pytest.approx(result.distance_meters / 1.4, rel=1e-3)
    assert result.errors == []
    assert result.bbox is not None


def test_validate_route_too_few_points() -> None:
    result = validate_route([LatLng(0.0, 0.0)])
    assert result.ok is False
    assert any("at least 2 points" in error for error in result.errors)


def test_validate_route_rejects_short_segment() -> None:
    result = validate_route([LatLng(0.0, 0.0), LatLng(0.0, 0.000001)])
    assert result.ok is False
    assert any("more than 0.5 m" in error for error in result.errors)


def test_validate_route_warns_about_short_route() -> None:
    result = validate_route([LatLng(0.0, 0.0), LatLng(0.0, 0.00005)])
    assert result.ok is True
    assert any("shorter than 10 m" in warning for warning in result.warnings)


def test_validate_route_rejects_too_many_points() -> None:
    points = [LatLng(0.0, float(index) * 0.00001) for index in range(10001)]
    result = validate_route(points)
    assert result.ok is False
    assert any("at most 10000 points" in error for error in result.errors)


# ---------------------------------------------------------------------------
# Engine lifecycle
# ---------------------------------------------------------------------------


def test_engine_sends_first_point_on_start() -> None:
    clock = FakeClock()
    engine = make_engine(clock)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    assert channel.sets == [(0.0, 0.0)]
    assert engine.state == "running"
    assert engine.session_id == "session-1"


def test_engine_tick_advances_distance() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.01)]))
    clock.advance(1.0)
    assert run(engine.tick_once()) is False
    progress = hooks.progress[-1]
    assert progress.distance == pytest.approx(10.0, abs=1e-3)
    assert progress.lat == pytest.approx(0.0, abs=1e-9)
    assert progress.lng > 0.0


def test_engine_completes_non_loop_route_and_clears_once() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    total = haversine(0.0, 0.0, 0.0, 0.001)
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], speed=10.0))
    clock.advance(math.ceil(total / 10.0) + 1.0)
    finished = run(engine.tick_once())
    assert finished is True
    assert engine.state == "idle"
    assert channel.clears == 1
    assert hooks.states[-1].state == "idle"
    assert hooks.progress[-1].distance == pytest.approx(total, abs=0.5)


def test_engine_loop_wraps_and_counts_laps() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    total = haversine(0.0, 0.0, 0.0, 0.001)
    run(
        start_session(
            engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], speed=10.0, loop=True
        )
    )
    clock.advance(math.ceil(total / 10.0) + 1.0)
    run(engine.tick_once())
    progress = hooks.progress[-1]
    assert engine.state == "running"
    assert progress.loops_completed == 1
    assert progress.distance > total
    assert channel.clears == 0


def test_engine_pause_freezes_distance_and_excludes_time() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.01)]))
    clock.advance(2.0)
    run(engine.tick_once())
    run(engine.pause())
    assert engine.state == "paused"
    clock.advance(100.0)
    assert run(engine.tick_once()) is False
    run(engine.resume())
    clock.advance(1.0)
    run(engine.tick_once())
    progress = hooks.progress[-1]
    assert progress.distance == pytest.approx(30.0, abs=1e-3)
    assert progress.elapsed_ms == pytest.approx(3000, abs=5)


def test_engine_pause_requires_running_state() -> None:
    engine = make_engine()
    with pytest.raises(AppError) as excinfo:
        run(engine.pause())
    assert excinfo.value.code == "E_SIM_NOT_RUNNING"


def test_engine_resume_requires_paused_state() -> None:
    engine = make_engine()
    with pytest.raises(AppError) as excinfo:
        run(engine.resume())
    assert excinfo.value.code == "E_SIM_NOT_RUNNING"


def test_engine_stop_is_idempotent_and_clears_once() -> None:
    clock = FakeClock()
    engine = make_engine(clock)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    clock.advance(1.0)
    run(engine.tick_once())
    status = run(engine.stop(clear=True))
    assert status.state == "idle"
    assert channel.clears == 1
    status_again = run(engine.stop(clear=True))
    assert status_again.state == "idle"
    assert channel.clears == 1


def test_engine_stop_without_clear_keeps_override() -> None:
    engine = make_engine()
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    run(engine.stop(clear=False))
    assert channel.clears == 0
    assert engine.state == "idle"


def test_engine_rejects_second_session() -> None:
    engine = make_engine()
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    with pytest.raises(AppError) as excinfo:
        run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    assert excinfo.value.code == "E_SIM_ALREADY_RUNNING"
    run(engine.stop())


def test_engine_rejects_invalid_route() -> None:
    engine = make_engine()
    channel = FakeChannel()
    with pytest.raises(AppError) as excinfo:
        run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.0000001)]))
    assert excinfo.value.code == "E_INVALID_ROUTE"


def test_engine_rejects_invalid_speed() -> None:
    engine = make_engine()
    channel = FakeChannel()
    with pytest.raises(AppError) as excinfo:
        run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], speed=100.0))
    assert excinfo.value.code == "E_INVALID_ROUTE"


def test_engine_tick_failure_clears_and_reports() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    channel.fail_on_set = True
    clock.advance(1.0)
    run(engine.tick_once())
    assert engine.state == "idle"
    assert channel.clears == 1
    assert hooks.errors
    assert hooks.errors[-1].code == "E_LOCATION_SERVICE_UNAVAILABLE"


def test_engine_preserves_typed_app_error_on_tick_failure() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    calls = {"count": 0}
    original_set = channel.set_lat_lng

    async def failing_after_start(lat: float, lng: float) -> None:
        calls["count"] += 1
        if calls["count"] > 1:
            raise AppError("E_DEVICE_DISCONNECTED", detail="cable pulled")
        await original_set(lat, lng)

    channel.set_lat_lng = failing_after_start  # type: ignore[method-assign]
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    clock.advance(1.0)
    run(engine.tick_once())
    assert hooks.errors[-1].code == "E_DEVICE_DISCONNECTED"
    assert engine.state == "idle"


def test_engine_force_clear_sends_clear_once() -> None:
    clock = FakeClock()
    engine = make_engine(clock)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    assert run(engine.force_clear()) is True
    assert channel.clears == 1
    assert run(engine.force_clear()) is False
    assert channel.clears == 1


def test_engine_device_lost_stops_and_reports() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    run(engine.notify_device_lost("usb disconnected"))
    assert engine.state == "idle"
    assert channel.clears == 1
    assert hooks.errors[-1].code == "E_DEVICE_DISCONNECTED"


def test_engine_status_reports_progress() -> None:
    clock = FakeClock()
    engine = make_engine(clock)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.01)]))
    clock.advance(1.0)
    run(engine.tick_once())
    status = engine.status
    assert status.state == "running"
    assert status.session_id == "session-1"
    assert status.device_udid == "00008110-001234567890001E"
    assert status.progress is not None
    assert status.progress.index == 0


def test_engine_rejects_tick_interval_below_minimum() -> None:
    engine = make_engine()
    channel = FakeChannel()
    with pytest.raises(AppError) as excinfo:
        run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], tick_ms=100))
    assert excinfo.value.code == "E_INVALID_ROUTE"


def test_engine_rejects_zero_length_route() -> None:
    engine = make_engine()
    channel = FakeChannel()
    with pytest.raises(AppError):
        run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.0)]))


def test_progress_is_rounded_to_six_decimals() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(1.0, 2.0), LatLng(1.0, 2.01)]))
    clock.advance(1.0)
    run(engine.tick_once())
    progress = hooks.progress[-1]
    assert progress.lat == round(progress.lat, 6)
    assert progress.lng == round(progress.lng, 6)


def test_engine_tick_once_while_idle_is_noop() -> None:
    engine = make_engine()
    assert run(engine.tick_once()) is False
    assert engine.state == "idle"


def test_engine_clear_failure_is_reported_as_not_cleared() -> None:
    engine = make_engine()
    channel = FakeChannel(fail_on_clear=True)
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    assert run(engine.force_clear()) is False
    assert engine.clear_attempted is True
    assert engine.clear_succeeded is False
    assert channel.clears == 1


def test_engine_does_not_send_after_stop() -> None:
    clock = FakeClock()
    engine = make_engine(clock)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.01)]))
    run(engine.stop(clear=True))
    sent_before = len(channel.sets)
    clock.advance(5.0)
    assert run(engine.tick_once()) is False
    assert len(channel.sets) == sent_before


def test_engine_loop_remaining_matches_lap() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    total = haversine(0.0, 0.0, 0.0, 0.001)
    run(
        start_session(
            engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], speed=10.0, loop=True
        )
    )
    clock.advance(2.0)
    run(engine.tick_once())
    progress = hooks.progress[-1]
    assert progress.remaining == pytest.approx(total - 20.0, abs=1e-3)
    assert 0.0 <= progress.progress <= 1.0


def test_engine_eta_matches_speed() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    total = haversine(0.0, 0.0, 0.0, 0.001)
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)], speed=10.0))
    clock.advance(2.0)
    run(engine.tick_once())
    progress = hooks.progress[-1]
    expected_eta = (total - 20.0) / 10.0 * 1000.0
    assert progress.eta_ms == pytest.approx(expected_eta, abs=2.0)


def test_async_hooks_are_awaited() -> None:
    clock = FakeClock()
    seen: list[str] = []

    class Hooks:
        async def on_progress(self, _progress: object) -> None:
            seen.append("progress")

        async def on_state(self, _status: object) -> None:
            seen.append("state")

        async def on_error(self, _error: object) -> None:
            seen.append("error")

    engine = RouteEngine(clock=clock, hooks=Hooks(), auto_tick=False)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.001)]))
    clock.advance(1.0)
    run(engine.tick_once())
    assert "progress" in seen
    assert "state" in seen
    run(engine.stop())


def test_engine_elapsed_accumulates_across_pause() -> None:
    clock = FakeClock()
    hooks = FakeHooks()
    engine = make_engine(clock, hooks)
    channel = FakeChannel()
    run(start_session(engine, channel, [LatLng(0.0, 0.0), LatLng(0.0, 0.1)]))
    clock.advance(1.0)
    run(engine.tick_once())
    run(engine.pause())
    clock.advance(10.0)
    run(engine.resume())
    clock.advance(1.0)
    run(engine.tick_once())
    assert hooks.progress[-1].elapsed_ms == pytest.approx(2000, abs=5)


def test_engine_concurrent_start_is_rejected() -> None:
    async def scenario() -> None:
        engine = make_engine()
        channel = FakeChannel()
        points = [LatLng(0.0, 0.0), LatLng(0.0, 0.01)]

        async def attempt() -> None:
            await engine.start(points, speed_mps=5.0, loop=False, sink=channel)

        results = await asyncio.gather(attempt(), attempt(), return_exceptions=True)
        errors = [item for item in results if isinstance(item, AppError)]
        assert len(errors) == 1
        assert errors[0].code == "E_SIM_ALREADY_RUNNING"
        await engine.stop()

    run(scenario())
