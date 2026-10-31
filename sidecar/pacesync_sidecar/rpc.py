"""JSON-RPC 2.0 transport and method dispatch.

Transport contract (docs/RPC.md):

* one UTF-8 JSON object per line on ``stdin``/``stdout``; no TCP port;
* a single frame is at most 8 MiB (a larger frame is a protocol violation and
  the main process restarts the sidecar);
* requests carry an ``id``; notifications do not;
* app errors use ``code = -32000`` and ``data = AppErrorPayload``; schema
  failures use ``-32602``.

:class:`RpcOutput` is a thread-safe, line-framed writer so logging events and
responses can be emitted from any thread without interleaving. :class:`RpcServer`
validates frames and dispatches handlers concurrently. :class:`SidecarService`
implements every method in the contract on top of storage, the device manager,
the route engine and the diagnostics builder.
"""

from __future__ import annotations

import asyncio
import contextlib
import inspect
import json
import platform
import sys
import threading
import time
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Final

from . import PROTOCOL_VERSION, __version__
from .diagnostics import Diagnostics
from .errors import (
    APP_ERROR,
    INTERNAL_ERROR,
    INVALID_PARAMS,
    INVALID_REQUEST,
    METHOD_NOT_FOUND,
    PARSE_ERROR,
    AppError,
    InvalidParamsError,
    JsonRpcError,
    redact_udid,
    to_app_error_payload,
)
from .logging_setup import get_logger
from .logging_setup import tail as log_tail
from .models import (
    AppSettings,
    DiagnosticReport,
    SimStatus,
    parse_device_udid_params,
    parse_favorite_delete_params,
    parse_favorite_save_params,
    parse_log_tail_params,
    parse_optional_udid_params,
    parse_route_validate_params,
    parse_set_location_params,
    parse_settings_patch_params,
    parse_sim_start_params,
    parse_sim_stop_params,
)
from .route_engine import RouteEngine, RouteGeometry, validate_route
from .storage import Storage

logger = get_logger("rpc")

#: Maximum bytes in one JSON line, per docs/RPC.md.
MAX_FRAME_BYTES: Final = 8 * 1024 * 1024

Handler = Callable[[Any], Awaitable[Any]]


class FrameTooLargeError(Exception):
    """Raised when an incoming frame exceeds :data:`MAX_FRAME_BYTES`."""


class RpcOutput:
    """Thread-safe line-framed JSON writer."""

    def __init__(
        self, stream: Any | None = None, *, max_frame_bytes: int = MAX_FRAME_BYTES
    ) -> None:
        self._stream = stream if stream is not None else sys.stdout.buffer
        self._max_frame_bytes = max_frame_bytes
        self._lock = threading.Lock()
        self._closed = False

    def _write(self, message: dict[str, Any]) -> bool:
        try:
            encoded = json.dumps(
                message,
                ensure_ascii=False,
                separators=(",", ":"),
                allow_nan=False,
            ).encode("utf-8")
        except (TypeError, ValueError):  # pragma: no cover - programming error
            logger.error("refusing to serialize a non-JSON RPC message", exc_info=True)
            return False
        if len(encoded) + 1 > self._max_frame_bytes:
            logger.error(
                "refusing to send a %d-byte RPC frame (limit %d)",
                len(encoded) + 1,
                self._max_frame_bytes,
            )
            return False
        with self._lock:
            if self._closed:
                return False
            try:
                self._stream.write(encoded + b"\n")
                self._stream.flush()
                return True
            except (BrokenPipeError, OSError, ValueError):
                self._closed = True
                return False

    def notify(self, method: str, params: Any = None) -> bool:
        message: dict[str, Any] = {"jsonrpc": "2.0", "method": method}
        if params is not None:
            message["params"] = params
        return self._write(message)

    def result(self, request_id: Any, result: Any) -> bool:
        return self._write({"jsonrpc": "2.0", "id": request_id, "result": result})

    def error(
        self,
        request_id: Any,
        code: int,
        message: str,
        data: dict[str, Any] | None = None,
    ) -> bool:
        error: dict[str, Any] = {"code": code, "message": message}
        if data is not None:
            error["data"] = data
        return self._write({"jsonrpc": "2.0", "id": request_id, "error": error})

    def close(self) -> None:
        with self._lock:
            self._closed = True


@dataclass(frozen=True, slots=True)
class ParsedRequest:
    request_id: Any
    method: str
    params: Any
    has_id: bool


def decode_frame(frame: bytes) -> str:
    if len(frame) > MAX_FRAME_BYTES:
        raise FrameTooLargeError(f"frame is {len(frame)} bytes; limit is {MAX_FRAME_BYTES}")
    try:
        return frame.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise JsonRpcError(PARSE_ERROR, f"Request is not valid UTF-8: {exc.reason}") from exc


def parse_request(raw: str) -> ParsedRequest:
    """Validate the JSON-RPC envelope; schema validation happens in the handlers."""
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise JsonRpcError(PARSE_ERROR, f"Parse error: {exc.msg} (line {exc.lineno})") from exc
    if not isinstance(payload, dict):
        raise JsonRpcError(INVALID_REQUEST, "Request must be a JSON object")
    if payload.get("jsonrpc") != "2.0":
        raise JsonRpcError(INVALID_REQUEST, 'jsonrpc must be exactly "2.0"')
    method = payload.get("method")
    if not isinstance(method, str) or not method:
        raise JsonRpcError(INVALID_REQUEST, "method must be a non-empty string")
    has_id = "id" in payload
    request_id = payload.get("id")
    if has_id and (isinstance(request_id, bool) or not isinstance(request_id, (int, str))):
        raise JsonRpcError(INVALID_REQUEST, "id must be a string or an integer")
    params = payload.get("params")
    if params is not None and not isinstance(params, (dict, list)):
        raise JsonRpcError(INVALID_REQUEST, "params must be an object, an array or null")
    return ParsedRequest(
        request_id=request_id,
        method=method,
        params=params,
        has_id=has_id,
    )


class RpcServer:
    """Validates frames, dispatches handlers and writes responses/events."""

    def __init__(
        self,
        handlers: Mapping[str, Handler],
        output: RpcOutput,
        *,
        on_protocol_violation: Callable[[FrameTooLargeError], Any] | None = None,
    ) -> None:
        self._handlers = dict(handlers)
        self.output = output
        self._on_protocol_violation = on_protocol_violation
        self._tasks: set[asyncio.Task[None]] = set()

    async def handle_frame(self, frame: bytes) -> None:
        try:
            raw = decode_frame(frame)
        except FrameTooLargeError as exc:
            self.output.error(None, PARSE_ERROR, str(exc))
            if self._on_protocol_violation is not None:
                result = self._on_protocol_violation(exc)
                if inspect.isawaitable(result):
                    await result
            return
        except JsonRpcError as exc:
            self.output.error(None, exc.code, exc.message)
            return
        if not raw.strip():
            logger.warning("ignoring an empty protocol line")
            return
        try:
            request = parse_request(raw)
        except JsonRpcError as exc:
            self.output.error(None, exc.code, exc.message)
            return
        await self._dispatch(request)

    def submit(self, frame: bytes) -> None:
        """Dispatch one frame concurrently (used by the stdin pump)."""
        task = asyncio.create_task(self.handle_frame(frame))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _dispatch(self, request: ParsedRequest) -> None:
        handler = self._handlers.get(request.method)
        if handler is None:
            if request.has_id:
                self.output.error(
                    request.request_id,
                    METHOD_NOT_FOUND,
                    f"Method not found: {request.method}",
                )
            return
        if not request.has_id:
            # The main process does not send notifications today; execute known
            # methods without a response so a future caller is not silently ignored.
            with contextlib.suppress(Exception):
                await handler(request.params)
            return
        try:
            result = await handler(request.params)
        except InvalidParamsError as exc:
            self.output.error(request.request_id, INVALID_PARAMS, exc.message, exc.to_payload())
        except AppError as exc:
            self.output.error(request.request_id, APP_ERROR, exc.message, exc.to_payload())
        except JsonRpcError as exc:
            self.output.error(request.request_id, exc.code, exc.message)
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # pragma: no cover - defensive
            logger.error("handler %s failed", request.method, exc_info=True)
            payload = to_app_error_payload(exc)
            self.output.error(request.request_id, INTERNAL_ERROR, "Internal error", payload)
        else:
            self.output.result(request.request_id, result)

    async def drain(self, timeout: float = 5.0) -> None:
        tasks = [task for task in self._tasks if not task.done()]
        if not tasks:
            return
        _done, pending = await asyncio.wait(tasks, timeout=timeout)
        for task in pending:
            task.cancel()
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)

    def handler_names(self) -> list[str]:
        return sorted(self._handlers)


class _EngineHooks:
    """Forwards route-engine callbacks to JSON-RPC events."""

    def __init__(self, service: SidecarService) -> None:
        self._service = service

    async def on_progress(self, progress: Any) -> None:
        self._service.output.notify("sim.progress", {"progress": progress.to_dict()})

    async def on_state(self, status: SimStatus) -> None:
        await self._service.emit_sim_state(status)

    async def on_error(self, error: AppError) -> None:
        self._service.emit_error(error, context="sim")


class SidecarService:
    """Business logic behind the RPC methods."""

    def __init__(
        self,
        *,
        output: RpcOutput,
        storage: Storage,
        manager: Any,
        engine: RouteEngine,
        diagnostics: Diagnostics,
        settings: AppSettings,
        data_dir: Path,
        started_at: float | None = None,
        dirty_state: dict[str, Any] | None = None,
    ) -> None:
        self.output = output
        self.storage = storage
        self.manager = manager
        self.engine = engine
        self.diagnostics = diagnostics
        self.settings = settings
        self.data_dir = Path(data_dir)
        self.started_at = time.monotonic() if started_at is None else started_at
        self.dirty_state: dict[str, Any] = dict(dirty_state or {})
        self._single_set_udid: str | None = None
        self._clear_sent_for_marker = False
        self._shutting_down = False
        engine.set_hooks(_EngineHooks(self))
        self.handlers: dict[str, Handler] = {
            "app.version": self.app_version,
            "app.ping": self.app_ping,
            "app.info": self.app_info,
            "device.list": self.device_list,
            "device.info": self.device_info,
            "device.connect": self.device_connect,
            "device.disconnect": self.device_disconnect,
            "location.set": self.location_set,
            "location.clear": self.location_clear,
            "sim.start": self.sim_start,
            "sim.pause": self.sim_pause,
            "sim.resume": self.sim_resume,
            "sim.stop": self.sim_stop,
            "sim.status": self.sim_status,
            "route.validate": self.route_validate,
            "diagnostics.report": self.diagnostics_report,
            "settings.get": self.settings_get,
            "settings.set": self.settings_set,
            "favorites.list": self.favorites_list,
            "favorites.save": self.favorites_save,
            "favorites.delete": self.favorites_delete,
            "log.tail": self.log_tail,
        }

    # -- event wiring ------------------------------------------------------

    def attach_events(self) -> None:
        self.manager.on_device_added = self.on_device_added
        self.manager.on_device_removed = self.on_device_removed
        self.manager.on_status = self.on_status
        self.manager.on_tunnel = self.on_tunnel
        self.manager.on_error = self.on_error

    async def on_device_added(self, info: Any) -> None:
        self.output.notify("device.added", {"device": info.to_dict()})

    async def on_device_removed(self, udid: str) -> None:
        if self.engine.device_udid == udid and self.engine.state in (
            "running",
            "paused",
            "stopping",
        ):
            await self.engine.notify_device_lost()
            self._end_marker("device disconnected during simulation")
        self.output.notify("device.removed", {"udid": udid})

    async def on_status(self, status: Any) -> None:
        self.output.notify("device.status", {"status": status.to_dict()})

    async def on_tunnel(self, tunnel: Any) -> None:
        # The TypeScript event type nests the full TunnelStatus object.
        self.output.notify(
            "tunnel.status",
            {"udid": tunnel.udid, "status": tunnel.to_dict()},
        )

    async def on_error(self, error: AppError) -> None:
        self.emit_error(error, context="device")

    def emit_error(self, error: AppError, *, context: str | None = None) -> None:
        params: dict[str, Any] = {"error": error.to_payload()}
        if context:
            params["context"] = context
        self.output.notify("error", params)

    async def emit_sim_state(self, status: SimStatus) -> None:
        self.output.notify("sim.state", {"status": status.to_dict()})
        if status.state == "idle" and self.engine.clear_succeeded:
            self._end_marker("simulation stopped")
        if status.state == "idle":
            self._single_set_udid = None

    # -- app ---------------------------------------------------------------

    async def app_version(self, _params: Any) -> dict[str, Any]:
        return {
            "version": __version__,
            "protocolVersion": PROTOCOL_VERSION,
            "sidecarVersion": __version__,
            "pythonVersion": platform.python_version(),
            "platform": f"{platform.system()} {platform.release()}",
            "dataDir": str(self.data_dir),
        }

    async def app_ping(self, _params: Any) -> dict[str, Any]:
        return {
            "pong": True,
            "uptimeMs": int((time.monotonic() - self.started_at) * 1000),
        }

    async def app_info(self, _params: Any) -> dict[str, Any]:
        return {
            "name": "Pacesync Sidecar",
            "version": __version__,
            "electron": "",
            "chrome": "",
            "node": "",
            "platform": platform.system(),
            "arch": platform.machine(),
            "userDataDir": str(self.data_dir),
            "logsDir": str(self.data_dir / "logs"),
            "sidecarVersion": __version__,
            "isPackaged": bool(getattr(sys, "frozen", False)),
            "commit": None,
        }

    # -- devices -----------------------------------------------------------

    async def device_list(self, _params: Any) -> dict[str, Any]:
        devices, available, detail = await self.manager.list_devices()
        return {
            "devices": [info.to_dict() for info in devices],
            "service": {"available": available, "detail": detail},
        }

    async def device_info(self, params: Any) -> dict[str, Any]:
        udid = parse_device_udid_params(params)
        status = await self.manager.get_status(udid)
        return status.to_dict()

    async def device_connect(self, params: Any) -> dict[str, Any]:
        udid = parse_device_udid_params(params)
        if self.engine.device_udid not in (None, udid) and self.engine.state in (
            "running",
            "paused",
            "stopping",
        ):
            raise AppError(
                "E_SIM_ALREADY_RUNNING",
                detail="a simulation is active on another device; stop it before connecting this one",
            )
        status = await self.manager.connect(udid)
        return status.to_dict()

    async def device_disconnect(self, params: Any) -> dict[str, Any]:
        udid = parse_device_udid_params(params)
        if self.engine.device_udid == udid and self.engine.state in (
            "running",
            "paused",
            "stopping",
        ):
            await self.engine.stop(clear=True)
            self._end_marker("device disconnected")
        await self.manager.disconnect(udid)
        return {"ok": True}

    # -- location ----------------------------------------------------------

    async def location_set(self, params: Any) -> dict[str, Any]:
        point, udid = parse_set_location_params(params)
        if self.engine.state in ("running", "paused", "stopping"):
            raise AppError(
                "E_SIM_ALREADY_RUNNING",
                detail="stop the running simulation before setting a single location",
            )
        session = await self.manager.resolve_session(udid)
        channel = session.channel
        if channel is None:
            raise AppError("E_LOCATION_SERVICE_UNAVAILABLE")
        await channel.set_lat_lng(point.lat, point.lng)
        self._single_set_udid = session.udid
        self._clear_sent_for_marker = False
        self.storage.begin_simulation(f"point-{uuid.uuid4().hex}", session.udid)
        self.dirty_state = {"active": True}
        return {"ok": True, "lat": point.lat, "lng": point.lng}

    async def location_clear(self, params: Any) -> dict[str, Any]:
        udid = parse_optional_udid_params(params)
        cleared = await self.manager.clear_location(udid)
        if cleared:
            self._single_set_udid = None
            self._end_marker("location cleared")
        return {"ok": True, "cleared": cleared}

    # -- simulation --------------------------------------------------------

    async def sim_start(self, params: Any) -> dict[str, Any]:
        parsed = parse_sim_start_params(params)
        if self.engine.state in ("running", "paused", "stopping"):
            raise AppError(
                "E_SIM_ALREADY_RUNNING",
                detail=f"simulation state is {self.engine.state}",
            )
        geometry = RouteGeometry.build(parsed.points)
        session = await self.manager.resolve_session(parsed.udid)
        if session.channel is None:
            raise AppError("E_LOCATION_SERVICE_UNAVAILABLE")
        session_id = uuid.uuid4().hex
        self._clear_sent_for_marker = False
        self.storage.begin_simulation(session_id, session.udid)
        self.dirty_state = {"active": True}
        try:
            status = await self.engine.start(
                parsed.points,
                speed_mps=parsed.speed_mps,
                loop=parsed.loop,
                sink=session.channel,
                udid=session.udid,
                tick_interval_ms=parsed.tick_interval_ms,
                session_id=session_id,
            )
        except BaseException:
            self._end_marker("simulation failed to start")
            raise
        return {
            "sessionId": session_id,
            "state": status.state,
            "totalDistance": round(geometry.total_distance, 3),
        }

    async def sim_pause(self, _params: Any) -> dict[str, Any]:
        status = await self.engine.pause()
        return status.to_dict()

    async def sim_resume(self, _params: Any) -> dict[str, Any]:
        status = await self.engine.resume()
        return status.to_dict()

    async def sim_stop(self, params: Any) -> dict[str, Any]:
        clear = parse_sim_stop_params(params)
        status = await self.engine.stop(clear=clear)
        if clear:
            cleared = self.engine.clear_succeeded
            if self.engine.clear_attempted:
                # The session's single clear was already sent; never repeat it.
                self._clear_sent_for_marker = True
            elif self._marker_active() and not self._clear_sent_for_marker:
                self._clear_sent_for_marker = True
                cleared = await self.manager.clear_location(None) or cleared
            if cleared:
                self._end_marker("simulation stopped")
        return status.to_dict()

    async def sim_status(self, _params: Any) -> dict[str, Any]:
        return self.engine.status.to_dict()

    async def route_validate(self, params: Any) -> dict[str, Any]:
        points = parse_route_validate_params(params)
        validation = validate_route(points, self.settings.default_speed_mps)
        return validation.to_dict()

    # -- diagnostics / settings / favorites / logs ------------------------

    async def diagnostics_report(self, params: Any) -> dict[str, Any]:
        udid = parse_optional_udid_params(params)
        report: DiagnosticReport = await self.diagnostics.report(udid)
        return report.to_dict()

    async def settings_get(self, _params: Any) -> dict[str, Any]:
        self.settings.data_dir = str(self.data_dir)
        return self.settings.to_dict()

    async def settings_set(self, params: Any) -> dict[str, Any]:
        patch = parse_settings_patch_params(params)
        updated = AppSettings.from_dict(self.settings.to_dict(), str(self.data_dir))
        updated.apply_patch(patch)
        self.storage.save_settings(updated)
        self.settings = updated
        return updated.to_dict()

    async def favorites_list(self, _params: Any) -> dict[str, Any]:
        return {"items": self.storage.list_favorites()}

    async def favorites_save(self, params: Any) -> dict[str, Any]:
        parsed = parse_favorite_save_params(params)
        return self.storage.save_favorite(parsed)

    async def favorites_delete(self, params: Any) -> dict[str, Any]:
        favorite_id = parse_favorite_delete_params(params)
        self.storage.delete_favorite(favorite_id)
        return {"ok": True}

    async def log_tail(self, params: Any) -> dict[str, Any]:
        level, limit = parse_log_tail_params(params)
        entries = log_tail(level, limit)
        return {"entries": [entry.to_dict() for entry in entries]}

    # -- lifecycle ---------------------------------------------------------

    def dirty_event_payload(self) -> dict[str, Any] | None:
        if not self.dirty_state.get("active"):
            return None
        raw_udid = self.dirty_state.get("udid")
        detail = str(
            self.dirty_state.get("detail") or "a previous run may still be simulating a location"
        )
        if raw_udid:
            detail = f"{detail}; last device: {redact_udid(str(raw_udid))}"
        return {"active": True, "detail": detail}

    def _end_marker(self, reason: str) -> None:
        self.dirty_state = {"active": False}
        try:
            self.storage.end_simulation(reason)
        except AppError:
            logger.warning("could not clear the simulation marker", exc_info=True)

    def _marker_active(self) -> bool:
        return bool(self.dirty_state.get("active"))

    async def shutdown(self) -> None:
        """Best-effort clear + release resources; always safe to call twice."""
        if self._shutting_down:
            return
        self._shutting_down = True
        cleared = False
        try:
            cleared = await self.engine.force_clear()
        except Exception:
            logger.warning("best-effort simulation clear failed", exc_info=True)
        single_udid = self._single_set_udid
        if single_udid is not None:
            try:
                if await self.manager.clear_location(single_udid):
                    cleared = True
            except Exception:
                logger.warning("best-effort single location clear failed", exc_info=True)
        # If a marker is still active but no channel is left to clear it, keep the
        # marker so the next start can warn the user.
        if cleared or not self._marker_active():
            self._end_marker("sidecar shut down cleanly")
        try:
            await self.manager.shutdown()
        except Exception:
            logger.warning("device manager shutdown failed", exc_info=True)
        self.output.close()

    async def recover_dirty_location(self) -> None:
        """Try to clear a device override recorded by a previous crash."""
        raw_udid = self.dirty_state.get("udid")
        if not self._marker_active() or not raw_udid:
            return
        try:
            if await self.manager.clear_location(str(raw_udid)):
                self._end_marker("previous simulation cleared")
        except Exception:
            logger.debug("dirty-state recovery failed", exc_info=True)


__all__ = [
    "MAX_FRAME_BYTES",
    "FrameTooLargeError",
    "ParsedRequest",
    "RpcOutput",
    "RpcServer",
    "SidecarService",
    "decode_frame",
    "parse_request",
]
