"""JSON-RPC framing, error mapping and service-method tests."""

from __future__ import annotations

import io
import json
import re
from pathlib import Path
from typing import Any

import pytest

from conftest import FakeManager, make_device_info, run
from paqestra_sidecar import __version__
from paqestra_sidecar.errors import AppError, InvalidParamsError, JsonRpcError
from paqestra_sidecar.logging_setup import get_logger, setup_logging, tail
from paqestra_sidecar.models import DeviceStatus, LatLng, TunnelStatus
from paqestra_sidecar.rpc import (
    MAX_FRAME_BYTES,
    FrameTooLargeError,
    RpcOutput,
    RpcServer,
    decode_frame,
    parse_request,
)


def decode_lines(buffer: io.BytesIO) -> list[dict[str, Any]]:
    raw = buffer.getvalue().decode("utf-8")
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def make_server(
    handlers: dict[str, Any] | None = None,
    *,
    buffer: io.BytesIO | None = None,
) -> tuple[RpcServer, io.BytesIO]:
    stream = buffer or io.BytesIO()
    output = RpcOutput(stream)
    return RpcServer(handlers or {}, output), stream


# ---------------------------------------------------------------------------
# Framing
# ---------------------------------------------------------------------------


def test_decode_frame_rejects_invalid_utf8() -> None:
    with pytest.raises(JsonRpcError) as excinfo:
        decode_frame(b"\xff\xfe")
    assert "UTF-8" in str(excinfo.value)


def test_decode_frame_rejects_oversized_frame() -> None:
    with pytest.raises(FrameTooLargeError):
        decode_frame(b"x" * (MAX_FRAME_BYTES + 1))


def test_parse_request_valid_integer_id() -> None:
    request = parse_request('{"jsonrpc":"2.0","id":7,"method":"app.ping"}')
    assert request.request_id == 7
    assert request.method == "app.ping"
    assert request.has_id is True
    assert request.params is None


def test_parse_request_valid_string_id() -> None:
    request = parse_request('{"jsonrpc":"2.0","id":"abc","method":"app.ping","params":{}}')
    assert request.request_id == "abc"
    assert request.params == {}


def test_parse_request_rejects_missing_jsonrpc() -> None:
    with pytest.raises(JsonRpcError):
        parse_request('{"id":1,"method":"app.ping"}')


def test_parse_request_rejects_wrong_version() -> None:
    with pytest.raises(JsonRpcError):
        parse_request('{"jsonrpc":"1.0","id":1,"method":"app.ping"}')


@pytest.mark.parametrize(
    "payload",
    [
        '{"jsonrpc":"2.0","id":1}',
        '{"jsonrpc":"2.0","id":1,"method":5}',
        '{"jsonrpc":"2.0","id":true,"method":"x"}',
        '{"jsonrpc":"2.0","id":1.5,"method":"x"}',
        '{"jsonrpc":"2.0","id":1,"method":"x","params":"oops"}',
        "[]",
        "null",
    ],
)
def test_parse_request_rejects_invalid_envelopes(payload: str) -> None:
    with pytest.raises(JsonRpcError):
        parse_request(payload)


def test_parse_request_accepts_notification() -> None:
    request = parse_request('{"jsonrpc":"2.0","method":"app.ping"}')
    assert request.has_id is False


def test_parse_request_invalid_json() -> None:
    with pytest.raises(JsonRpcError) as excinfo:
        parse_request("{not json")
    assert "Parse error" in str(excinfo.value)


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------


def test_output_writes_single_line_json() -> None:
    buffer = io.BytesIO()
    output = RpcOutput(buffer)
    output.result(1, {"ok": True})
    output.notify("device.added", {"device": {"udid": "x"}})
    output.error(2, -32000, "failed", {"code": "E_INTERNAL"})
    lines = decode_lines(buffer)
    assert [line["id"] for line in lines[:1]] == [1]
    assert lines[0]["result"] == {"ok": True}
    assert lines[1]["method"] == "device.added"
    assert lines[2]["error"]["data"]["code"] == "E_INTERNAL"
    assert all(line["jsonrpc"] == "2.0" for line in lines)


def test_output_refuses_frames_over_limit() -> None:
    buffer = io.BytesIO()
    output = RpcOutput(buffer, max_frame_bytes=32)
    assert output.result(1, {"payload": "x" * 100}) is False
    assert buffer.getvalue() == b""


def test_output_closed_writes_nothing() -> None:
    buffer = io.BytesIO()
    output = RpcOutput(buffer)
    output.close()
    assert output.notify("x") is False
    assert buffer.getvalue() == b""


# ---------------------------------------------------------------------------
# Server dispatch and error mapping
# ---------------------------------------------------------------------------


def test_server_success_response() -> None:
    async def handler(params: Any) -> dict[str, Any]:
        return {"pong": True, "params": params}

    server, stream = make_server({"app.ping": handler})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":1,"method":"app.ping"}'))
    message = decode_lines(stream)[0]
    assert message == {"jsonrpc": "2.0", "id": 1, "result": {"pong": True, "params": None}}


def test_server_method_not_found() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":2,"method":"nope"}'))
    error = decode_lines(stream)[0]["error"]
    assert error["code"] == -32601
    assert "nope" in error["message"]


def test_server_invalid_params_maps_to_32602() -> None:
    async def handler(_params: Any) -> None:
        raise InvalidParamsError("speedMps must be a number")

    server, stream = make_server({"sim.start": handler})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":3,"method":"sim.start"}'))
    error = decode_lines(stream)[0]["error"]
    assert error["code"] == -32602
    assert error["data"]["code"] == "E_INVALID_PARAMS"
    assert "speedMps" in error["data"]["detail"]


def test_server_app_error_maps_to_32000() -> None:
    async def handler(_params: Any) -> None:
        raise AppError("E_DEVICE_NOT_TRUSTED", detail="pending dialog", retriable=True)

    server, stream = make_server({"device.info": handler})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":4,"method":"device.info"}'))
    error = decode_lines(stream)[0]["error"]
    assert error["code"] == -32000
    assert error["data"]["code"] == "E_DEVICE_NOT_TRUSTED"
    assert error["data"]["retriable"] is True
    assert error["data"]["detail"] == "pending dialog"


def test_server_internal_error_maps_to_32603() -> None:
    async def handler(_params: Any) -> None:
        raise RuntimeError("boom")

    server, stream = make_server({"app.info": handler})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":5,"method":"app.info"}'))
    error = decode_lines(stream)[0]["error"]
    assert error["code"] == -32603
    assert error["data"]["code"] == "E_INTERNAL"


def test_server_parse_error_has_null_id() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b"{broken"))
    message = decode_lines(stream)[0]
    assert message["id"] is None
    assert message["error"]["code"] == -32700


def test_server_invalid_request_has_null_id() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b'{"jsonrpc":"2.0","id":1}'))
    message = decode_lines(stream)[0]
    assert message["id"] is None
    assert message["error"]["code"] == -32600


def test_server_invalid_utf8_reports_parse_error() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b"\xff\xfe"))
    assert decode_lines(stream)[0]["error"]["code"] == -32700


def test_server_oversized_frame_reports_violation() -> None:
    violations: list[Exception] = []

    async def on_violation(error: Exception) -> None:
        violations.append(error)

    output = RpcOutput(io.BytesIO())
    server = RpcServer({}, output, on_protocol_violation=on_violation)
    run(server.handle_frame(b"x" * (MAX_FRAME_BYTES + 1)))
    assert len(violations) == 1


def test_server_notification_executes_without_response() -> None:
    calls: list[Any] = []

    async def handler(params: Any) -> None:
        calls.append(params)

    server, stream = make_server({"app.ping": handler})
    run(server.handle_frame(b'{"jsonrpc":"2.0","method":"app.ping","params":{"x":1}}'))
    assert calls == [{"x": 1}]
    assert stream.getvalue() == b""


def test_server_notification_unknown_method_is_ignored() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b'{"jsonrpc":"2.0","method":"unknown"}'))
    assert stream.getvalue() == b""


def test_server_ignores_empty_line() -> None:
    server, stream = make_server({})
    run(server.handle_frame(b"   \n"))
    assert decode_lines(stream) == []


def test_server_submit_dispatches_concurrently() -> None:
    async def scenario() -> None:
        async def handler(_params: Any) -> dict[str, bool]:
            return {"ok": True}

        server, stream = make_server({"app.ping": handler})
        server.submit(b'{"jsonrpc":"2.0","id":1,"method":"app.ping"}')
        await server.drain(1.0)
        assert decode_lines(stream)[0]["result"] == {"ok": True}

    run(scenario())


# ---------------------------------------------------------------------------
# SidecarService methods
# ---------------------------------------------------------------------------


def call(bundle: Any, method: str, params: Any = None) -> Any:
    return run(bundle.service.handlers[method](params))


def test_app_version_shape(bundle: Any) -> None:
    result = call(bundle, "app.version")
    assert result["version"] == __version__
    assert result["protocolVersion"] == 1
    assert result["sidecarVersion"] == __version__
    assert result["pythonVersion"]
    assert result["dataDir"].endswith("svc-data")


def test_app_ping_shape(bundle: Any) -> None:
    result = call(bundle, "app.ping")
    assert result["pong"] is True
    assert result["uptimeMs"] >= 0


def test_app_info_shape(bundle: Any) -> None:
    result = call(bundle, "app.info")
    assert result["name"] == "PAQESTRA Sidecar"
    assert result["sidecarVersion"] == __version__
    assert result["isPackaged"] is False
    assert result["commit"] is None


def test_device_list_shape(bundle: Any) -> None:
    result = call(bundle, "device.list")
    assert result["service"]["available"] is True
    assert len(result["devices"]) == 1
    assert result["devices"][0]["model"]["productType"] == "iPhone15,2"


def test_device_list_service_unavailable(tmp_path: Path) -> None:
    from paqestra_sidecar.diagnostics import Diagnostics
    from paqestra_sidecar.models import AppSettings
    from paqestra_sidecar.route_engine import RouteEngine
    from paqestra_sidecar.rpc import SidecarService
    from paqestra_sidecar.storage import Storage

    store = Storage(tmp_path / "data")
    store.initialize()
    buffer = io.BytesIO()
    manager = FakeManager(service_available=False, service_detail="usbmux down")
    service = SidecarService(
        output=RpcOutput(buffer),
        storage=store,
        manager=manager,
        engine=RouteEngine(auto_tick=False),
        diagnostics=Diagnostics(
            manager,
            store,
            version="1.0.0",
            protocol_version=1,
            started_at=0.0,
            data_dir=store.data_dir,
        ),
        settings=AppSettings(data_dir=str(store.data_dir)),
        data_dir=store.data_dir,
    )
    result = run(service.handlers["device.list"](None))
    assert result["devices"] == []
    assert result["service"] == {"available": False, "detail": "usbmux down"}
    store.close()


def test_device_info_and_connect_use_manager(bundle: Any) -> None:
    info = call(bundle, "device.info", {"udid": "00008110-001234567890001E"})
    assert info["udid"] == "00008110-001234567890001E"
    # device.info only probes the device; the session is created by Connect.
    assert info["connected"] is False
    assert "Ready to connect" in info["message"]
    status = call(bundle, "device.connect", {"udid": "00008110-001234567890001E"})
    assert status["trusted"] is True
    assert status["connected"] is True
    assert bundle.manager.connect_calls == ["00008110-001234567890001E"]


def test_device_disconnect_releases(bundle: Any) -> None:
    result = call(bundle, "device.disconnect", {"udid": "00008110-001234567890001E"})
    assert result == {"ok": True}
    assert bundle.manager.disconnect_calls == ["00008110-001234567890001E"]


def test_settings_get_and_set(bundle: Any) -> None:
    settings = call(bundle, "settings.get")
    assert settings["units"] == "metric"
    updated = call(bundle, "settings.set", {"patch": {"units": "imperial", "defaultSpeedMps": 2.5}})
    assert updated["units"] == "imperial"
    assert updated["defaultSpeedMps"] == 2.5
    reloaded = bundle.storage.load_settings()
    assert reloaded.units == "imperial"
    assert reloaded.default_speed_mps == 2.5


def test_settings_set_rejects_invalid_patch(bundle: Any) -> None:
    with pytest.raises(InvalidParamsError):
        call(bundle, "settings.set", {"patch": {"defaultSpeedMps": 99}})
    with pytest.raises(InvalidParamsError):
        call(bundle, "settings.set", {})


def test_favorites_roundtrip(bundle: Any) -> None:
    saved = call(
        bundle,
        "favorites.save",
        {"kind": "location", "name": "Home", "lat": 1.5, "lng": -2.5},
    )
    assert saved["kind"] == "location"
    assert saved["id"] >= 1
    assert saved["createdAt"].endswith("Z")
    listing = call(bundle, "favorites.list")
    assert len(listing["items"]) == 1
    assert listing["items"][0]["name"] == "Home"
    route = call(
        bundle,
        "favorites.save",
        {
            "kind": "route",
            "name": "Loop",
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}],
            "speedMps": 2.0,
        },
    )
    assert route["kind"] == "route"
    assert route["speedMps"] == 2.0
    call(bundle, "favorites.delete", {"id": saved["id"]})
    assert len(call(bundle, "favorites.list")["items"]) == 1


def test_favorites_save_update(bundle: Any) -> None:
    saved = call(bundle, "favorites.save", {"kind": "location", "name": "A", "lat": 0, "lng": 0})
    updated = call(
        bundle,
        "favorites.save",
        {"id": saved["id"], "kind": "location", "name": "B", "lat": 1, "lng": 1},
    )
    assert updated["id"] == saved["id"]
    assert updated["name"] == "B"
    assert updated["createdAt"] == saved["createdAt"]


def test_favorites_delete_unknown_is_idempotent(bundle: Any) -> None:
    assert call(bundle, "favorites.delete", {"id": 999}) == {"ok": True}


def test_route_validate_ok(bundle: Any) -> None:
    result = call(
        bundle, "route.validate", {"points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}]}
    )
    assert result["ok"] is True
    assert result["segmentCount"] == 1
    assert result["distanceMeters"] > 100
    assert result["bbox"]["minLat"] == 0


def test_route_validate_reports_errors(bundle: Any) -> None:
    result = call(bundle, "route.validate", {"points": [{"lat": 0, "lng": 0}]})
    assert result["ok"] is False
    assert result["errors"]


def test_route_validate_uses_default_speed(bundle: Any) -> None:
    call(bundle, "settings.set", {"patch": {"defaultSpeedMps": 2.0}})
    result = call(
        bundle,
        "route.validate",
        {"points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}]},
    )
    assert result["durationSeconds"] == pytest.approx(result["distanceMeters"] / 2.0, rel=1e-3)


def test_location_set_and_clear(bundle: Any) -> None:
    result = call(bundle, "location.set", {"lat": 12.345678, "lng": -98.765432})
    assert result == {"ok": True, "lat": 12.345678, "lng": -98.765432}
    assert bundle.channel.sets == [(12.345678, -98.765432)]
    assert bundle.storage.read_state()["active"] is True
    cleared = call(bundle, "location.clear")
    assert cleared == {"ok": True, "cleared": True}
    assert bundle.storage.read_state()["active"] is False


def test_location_clear_without_session_returns_false(tmp_path: Path) -> None:
    from paqestra_sidecar.diagnostics import Diagnostics
    from paqestra_sidecar.models import AppSettings
    from paqestra_sidecar.route_engine import RouteEngine
    from paqestra_sidecar.rpc import SidecarService
    from paqestra_sidecar.storage import Storage

    store = Storage(tmp_path / "d")
    store.initialize()
    manager = FakeManager(clear_result=False)
    service = SidecarService(
        output=RpcOutput(io.BytesIO()),
        storage=store,
        manager=manager,
        engine=RouteEngine(auto_tick=False),
        diagnostics=Diagnostics(
            manager,
            store,
            version="1.0.0",
            protocol_version=1,
            started_at=0.0,
            data_dir=store.data_dir,
        ),
        settings=AppSettings(data_dir=str(store.data_dir)),
        data_dir=store.data_dir,
    )
    assert run(service.handlers["location.clear"](None)) == {"ok": True, "cleared": False}
    store.close()


def test_sim_start_status_pause_resume_stop(bundle: Any) -> None:
    points = [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.01}]
    started = call(bundle, "sim.start", {"points": points, "speedMps": 5.0, "loop": False})
    assert started["state"] == "running"
    assert started["sessionId"]
    assert started["totalDistance"] == pytest.approx(1111.9, abs=1.0)
    status = call(bundle, "sim.status")
    assert status["state"] == "running"
    paused = call(bundle, "sim.pause")
    assert paused["state"] == "paused"
    resumed = call(bundle, "sim.resume")
    assert resumed["state"] == "running"
    stopped = call(bundle, "sim.stop", {"clear": True})
    assert stopped["state"] == "idle"
    assert bundle.channel.clears == 1
    assert bundle.storage.read_state()["active"] is False


def test_sim_stop_is_idempotent_for_clear(bundle: Any) -> None:
    points = [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}]
    call(bundle, "sim.start", {"points": points, "speedMps": 2.0, "loop": False})
    call(bundle, "sim.stop", {"clear": True})
    assert bundle.channel.clears == 1
    call(bundle, "sim.stop", {"clear": True})
    assert bundle.channel.clears == 1


def test_sim_start_while_running_rejected(bundle: Any) -> None:
    points = [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}]
    call(bundle, "sim.start", {"points": points, "speedMps": 2.0, "loop": False})
    with pytest.raises(AppError) as excinfo:
        call(bundle, "sim.start", {"points": points, "speedMps": 2.0, "loop": False})
    assert excinfo.value.code == "E_SIM_ALREADY_RUNNING"
    call(bundle, "sim.stop")


def test_sim_start_short_route_rejected(bundle: Any) -> None:
    with pytest.raises(AppError) as excinfo:
        call(
            bundle,
            "sim.start",
            {"points": [{"lat": 0, "lng": 0}], "speedMps": 2.0, "loop": False},
        )
    assert excinfo.value.code == "E_INVALID_ROUTE"


def test_location_set_while_simulating_rejected(bundle: Any) -> None:
    points = [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}]
    call(bundle, "sim.start", {"points": points, "speedMps": 2.0, "loop": False})
    with pytest.raises(AppError) as excinfo:
        call(bundle, "location.set", {"lat": 1, "lng": 1})
    assert excinfo.value.code == "E_SIM_ALREADY_RUNNING"
    call(bundle, "sim.stop")


def test_pause_and_resume_reject_wrong_state(bundle: Any) -> None:
    with pytest.raises(AppError) as excinfo:
        call(bundle, "sim.pause")
    assert excinfo.value.code == "E_SIM_NOT_RUNNING"
    with pytest.raises(AppError) as excinfo:
        call(bundle, "sim.resume")
    assert excinfo.value.code == "E_SIM_NOT_RUNNING"


def test_diagnostics_report_shape(bundle: Any) -> None:
    report = call(bundle, "diagnostics.report", None)
    assert [item["id"] for item in report["items"]] == [
        "sidecar",
        "service",
        "usb",
        "trust",
        "developer_mode",
        "ddi",
        "tunnel",
        "location_service",
        "data_dir",
    ]
    assert report["text"].startswith("PAQESTRA diagnostic report")
    assert re.fullmatch(r"\d+\.\d+\.\d+", report["sidecarVersion"])
    assert report["summary"]["ok"] >= 1


def test_diagnostics_report_redacts_udid(bundle: Any) -> None:
    udid = "00008110-001234567890001E"
    report = call(bundle, "diagnostics.report", {"udid": udid})
    assert udid not in report["text"]
    assert "***001E" in report["text"]


def test_tunnel_event_uses_nested_status(bundle: Any) -> None:
    tunnel = TunnelStatus(udid="dev1", status="up", detail="ok", port=1234)
    run(bundle.service.on_tunnel(tunnel))
    message = [msg for msg in bundle.messages() if msg.get("method") == "tunnel.status"][-1]
    assert message["params"]["udid"] == "dev1"
    assert message["params"]["status"]["status"] == "up"
    assert message["params"]["status"]["port"] == 1234


def test_device_status_and_added_events(bundle: Any) -> None:
    info = make_device_info()
    status = DeviceStatus(
        udid=info.udid,
        connected=True,
        trusted=True,
        developer_mode=True,
        ddi_mounted=False,
        tunnel="idle",
        location_channel="legacy",
        message="ok",
    )
    run(bundle.service.on_device_added(info))
    run(bundle.service.on_status(status))
    methods = [msg.get("method") for msg in bundle.messages()]
    assert "device.added" in methods
    assert "device.status" in methods


def test_error_event_shape(bundle: Any) -> None:
    bundle.service.emit_error(AppError("E_IO", detail="disk full"), context="settings")
    message = [msg for msg in bundle.messages() if msg.get("method") == "error"][-1]
    assert message["params"]["error"]["code"] == "E_IO"
    assert message["params"]["context"] == "settings"


def test_dirty_event_payload_redacts_udid(tmp_path: Path) -> None:
    from paqestra_sidecar.diagnostics import Diagnostics
    from paqestra_sidecar.models import AppSettings
    from paqestra_sidecar.route_engine import RouteEngine
    from paqestra_sidecar.rpc import SidecarService
    from paqestra_sidecar.storage import Storage

    store = Storage(tmp_path / "d")
    store.initialize()
    manager = FakeManager()
    service = SidecarService(
        output=RpcOutput(io.BytesIO()),
        storage=store,
        manager=manager,
        engine=RouteEngine(auto_tick=False),
        diagnostics=Diagnostics(
            manager,
            store,
            version="1.0.0",
            protocol_version=1,
            started_at=0.0,
            data_dir=store.data_dir,
        ),
        settings=AppSettings(data_dir=str(store.data_dir)),
        data_dir=store.data_dir,
        dirty_state={"active": True, "udid": "00008110-001234567890001E", "detail": "crashed"},
    )
    payload = service.dirty_event_payload()
    assert payload is not None
    assert payload["active"] is True
    assert "***001E" in payload["detail"]
    assert "00008110" not in payload["detail"]
    store.close()


def test_dirty_event_payload_inactive_returns_none(bundle: Any) -> None:
    assert bundle.service.dirty_event_payload() is None


def test_log_tail_returns_entries(tmp_path: Path) -> None:
    setup_logging(tmp_path)
    get_logger("test").info("hello from the sidecar test")
    found = [entry for entry in tail("info", 50) if "hello from the sidecar test" in entry.message]
    assert found
    assert found[-1].source == "sidecar"
    assert found[-1].level == "info"


def test_service_shutdown_closes_manager(bundle: Any) -> None:
    run(bundle.service.shutdown())
    assert bundle.manager.shutdown_called is True


def test_rpc_end_to_end_sim_status(bundle: Any) -> None:
    request = {"jsonrpc": "2.0", "id": 42, "method": "sim.status"}
    run(bundle.server.handle_frame(json.dumps(request).encode("utf-8")))
    message = bundle.messages()[-1]
    assert message["id"] == 42
    assert message["result"]["state"] == "idle"


def test_rpc_end_to_end_unknown_method(bundle: Any) -> None:
    request = {"jsonrpc": "2.0", "id": 43, "method": "route.exportGpx"}
    run(bundle.server.handle_frame(json.dumps(request).encode("utf-8")))
    message = bundle.messages()[-1]
    assert message["error"]["code"] == -32601


def test_rpc_end_to_end_invalid_params(bundle: Any) -> None:
    request = {"jsonrpc": "2.0", "id": 44, "method": "sim.start", "params": {"points": []}}
    run(bundle.server.handle_frame(json.dumps(request).encode("utf-8")))
    message = bundle.messages()[-1]
    assert message["error"]["code"] == -32602
    assert message["error"]["data"]["code"] == "E_INVALID_PARAMS"


def test_lat_lng_model_serialization() -> None:
    assert LatLng(1.0, 2.0).to_dict() == {"lat": 1.0, "lng": 2.0}


def test_engine_clear_flag_is_reported(bundle: Any) -> None:
    assert isinstance(bundle.engine.clear_succeeded, bool)
    assert bundle.engine.clear_attempted is False
