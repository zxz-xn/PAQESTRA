"""Entry point: stdio JSON-RPC lifecycle for the PAQESTRA sidecar.

* ``stdin`` is read on a dedicated thread and handed to the asyncio loop through
  a queue - the most reliable pattern on Windows' Proactor event loop.
* ``stdout`` carries only JSON-RPC frames; logs go to files, stderr (warnings
  and errors) and ``log`` notifications.
* ``sidecar.ready`` is the first frame written.
* EOF on ``stdin``, ``SIGINT``, ``SIGTERM`` and ``SIGBREAK`` trigger a graceful
  shutdown that best-effort clears an active simulation and exits with code 0.
* A frame larger than 8 MiB is a protocol violation: report it and exit with a
  non-zero code so the main process restarts the sidecar.
"""

from __future__ import annotations

import argparse
import asyncio
import atexit
import contextlib
import os
import platform
import signal
import sys
import threading
import time
import traceback
from pathlib import Path
from typing import Any

from . import PROTOCOL_VERSION, __version__
from .devices import DeviceManager, Pymobiledevice3Backend
from .diagnostics import Diagnostics
from .errors import AppError
from .logging_setup import RingBufferHandler, get_logger, setup_logging, shutdown_logging
from .models import AppSettings
from .route_engine import RouteEngine
from .rpc import (
    MAX_FRAME_BYTES,
    RpcOutput,
    RpcServer,
    SidecarService,
)
from .storage import Storage, default_data_dir

LOG_LEVELS = ("trace", "debug", "info", "warn", "error")

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_PROTOCOL_VIOLATION = 2

#: Grace period for in-flight requests before shutdown begins.
DRAIN_TIMEOUT_S = 0.5
#: Total budget for the graceful shutdown (clear + resource release).
SHUTDOWN_TIMEOUT_S = 2.0

_EOF = object()
_TOO_LARGE = object()
_STOP = object()

_RUNTIME: SidecarRuntime | None = None


def resolve_data_dir(cli_value: str | Path | None) -> Path:
    """Resolve the data directory: CLI > ``PAQESTRA_DATA_DIR`` > %LOCALAPPDATA%."""
    if cli_value:
        return Path(cli_value).expanduser()
    env_value = os.environ.get("PAQESTRA_DATA_DIR")
    if env_value:
        return Path(env_value).expanduser()
    return default_data_dir()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="paqestra-sidecar",
        description=(
            "PAQESTRA Python sidecar: stdio JSON-RPC 2.0 service for iOS device discovery, "
            "Developer Disk Image preparation, RSD tunnels and location simulation."
        ),
    )
    parser.add_argument(
        "--data-dir",
        metavar="PATH",
        type=Path,
        default=None,
        help=("data directory (default: $PAQESTRA_DATA_DIR, then %%LOCALAPPDATA%%\\PAQESTRA)"),
    )
    parser.add_argument(
        "--log-level",
        choices=LOG_LEVELS,
        default="info",
        help="minimum log level written to the log file (default: info)",
    )
    parser.add_argument(
        "--rpc",
        action="store_true",
        help="serve the stdio JSON-RPC protocol (the default; accepted for compatibility)",
    )
    parser.add_argument("--version", action="store_true", help="print the sidecar version and exit")
    parser.add_argument(
        "--self-test",
        action="store_true",
        help=(
            "import the device stack and exit; used to verify that a frozen "
            "bundle contains every runtime dependency"
        ),
    )
    return parser


class _StdinPump:
    """Reads newline-framed messages from stdin on a thread and feeds the loop."""

    def __init__(self, loop: asyncio.AbstractEventLoop, queue: asyncio.Queue[object]) -> None:
        self._loop = loop
        self._queue = queue
        self._thread = threading.Thread(target=self._run, name="paqestra-stdin", daemon=True)
        self._stop = threading.Event()

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _offer(self, item: object) -> None:
        if self._loop.is_closed():
            return
        with contextlib.suppress(RuntimeError):
            # pragma: no cover - loop closed during shutdown
            self._loop.call_soon_threadsafe(self._queue.put_nowait, item)

    def _run(self) -> None:
        stream = sys.stdin.buffer
        limit = MAX_FRAME_BYTES + 2
        while not self._stop.is_set():
            try:
                chunk = stream.readline(limit)
            except (OSError, ValueError):  # pragma: no cover - stdin torn down
                break
            if not chunk:
                self._offer(_EOF)
                return
            has_newline = chunk.endswith(b"\n")
            content = chunk[:-1] if has_newline else chunk
            if content.endswith(b"\r"):
                content = content[:-1]
            if len(content) > MAX_FRAME_BYTES:
                self._offer(_TOO_LARGE)
                return
            if not has_newline and len(chunk) >= limit:
                # readline stopped at the limit without a newline: the line is
                # longer than the protocol allows.
                self._offer(_TOO_LARGE)
                return
            if content:
                self._offer(content)
            if not has_newline:
                # EOF without a trailing newline: the final frame was delivered.
                self._offer(_EOF)
                return


class SidecarRuntime:
    """Owns the process-wide sidecar state and the graceful lifecycle."""

    def __init__(
        self,
        data_dir: Path,
        log_level: str,
        *,
        output: RpcOutput | None = None,
        stdin_queue: asyncio.Queue[object] | None = None,
    ) -> None:
        self.data_dir = Path(data_dir)
        self.log_level = log_level
        self.started_at = time.monotonic()
        self.output = output if output is not None else RpcOutput()
        self.storage = Storage(self.data_dir)
        self.settings: AppSettings | None = None
        self.service: SidecarService | None = None
        self.manager: DeviceManager | None = None
        self.server: RpcServer | None = None
        self.ring: RingBufferHandler | None = None
        self._queue = stdin_queue
        self._violation = False

    async def run(self) -> int:
        global _RUNTIME
        _RUNTIME = self
        self.ring = setup_logging(self.data_dir, self.log_level)
        try:
            self.storage.initialize()
        except AppError as exc:
            print(f"paqestra-sidecar: {exc.message}: {exc.detail or ''}", file=sys.stderr)
            return EXIT_ERROR
        self.settings = self.storage.load_settings()
        dirty_state = self.storage.read_state()
        manager = DeviceManager(Pymobiledevice3Backend(), self.data_dir)
        engine = RouteEngine()
        diagnostics = Diagnostics(
            manager,
            self.storage,
            version=__version__,
            protocol_version=PROTOCOL_VERSION,
            started_at=self.started_at,
            data_dir=self.data_dir,
        )
        service = SidecarService(
            output=self.output,
            storage=self.storage,
            manager=manager,
            engine=engine,
            diagnostics=diagnostics,
            settings=self.settings,
            data_dir=self.data_dir,
            started_at=self.started_at,
            dirty_state=dirty_state,
        )
        service.attach_events()
        queue = self._queue if self._queue is not None else asyncio.Queue()
        self.manager = manager
        self.service = service

        async def on_protocol_violation(_error: Exception) -> None:
            self._violation = True

        server = RpcServer(
            service.handlers, self.output, on_protocol_violation=on_protocol_violation
        )
        self.server = server
        self._install_signal_handlers(queue)
        atexit.register(_atexit_clear)

        # Contract: sidecar.ready must be the first frame written.
        self.output.notify(
            "sidecar.ready",
            {
                "version": __version__,
                "protocolVersion": PROTOCOL_VERSION,
                "pythonVersion": platform.python_version(),
                "dataDir": str(self.data_dir),
            },
        )
        if self.ring is not None:
            self.ring.event_sink = self._emit_log
        dirty_payload = service.dirty_event_payload()
        if dirty_payload is not None:
            self.output.notify("state.dirty", dirty_payload)

        manager.start_monitor()
        pump: _StdinPump | None = None
        if self._queue is None:
            pump = _StdinPump(asyncio.get_running_loop(), queue)
            pump.start()
        get_logger("lifecycle").info(
            "sidecar %s ready (python %s, protocol %s)",
            __version__,
            platform.python_version(),
            PROTOCOL_VERSION,
        )
        exit_code = EXIT_OK
        try:
            while True:
                item = await queue.get()
                if item is _EOF or item is _STOP:
                    break
                if item is _TOO_LARGE:
                    self._violation = True
                    self.output.error(
                        None,
                        -32700,
                        f"Request frame exceeds the {MAX_FRAME_BYTES}-byte protocol limit",
                    )
                    exit_code = EXIT_PROTOCOL_VIOLATION
                    break
                assert isinstance(item, bytes)
                server.submit(item)
                if self._violation:
                    exit_code = EXIT_PROTOCOL_VIOLATION
                    break
        finally:
            if pump is not None:
                pump.stop()
            await self._shutdown(server, service)
        return exit_code

    def _install_signal_handlers(self, queue: asyncio.Queue[object]) -> None:
        loop = asyncio.get_running_loop()

        def stop_handler(_signum: int, _frame: Any) -> None:
            with contextlib.suppress(RuntimeError):
                # pragma: no cover - loop already closed
                loop.call_soon_threadsafe(queue.put_nowait, _STOP)

        for signal_name in ("SIGINT", "SIGTERM", "SIGBREAK"):
            signal_value = getattr(signal, signal_name, None)
            if signal_value is None:
                continue
            try:
                signal.signal(signal_value, stop_handler)
            except (OSError, ValueError, RuntimeError):
                # Non-main thread or unsupported platform: EOF remains the fallback.
                continue
        with contextlib.suppress(NotImplementedError, RuntimeError, ValueError):
            loop.add_signal_handler(signal.SIGTERM, stop_handler, signal.SIGTERM, None)

    async def _shutdown(self, server: RpcServer, service: SidecarService) -> None:
        logger = get_logger("lifecycle")
        try:
            await asyncio.wait_for(server.drain(DRAIN_TIMEOUT_S), timeout=DRAIN_TIMEOUT_S + 0.5)
        except (TimeoutError, asyncio.TimeoutError):
            logger.warning("timed out waiting for in-flight RPC requests")
        try:
            await asyncio.wait_for(service.shutdown(), timeout=SHUTDOWN_TIMEOUT_S)
        except (TimeoutError, asyncio.TimeoutError):
            logger.warning("graceful shutdown timed out; exiting")
        except Exception:  # pragma: no cover - defensive
            logger.warning("graceful shutdown failed", exc_info=True)
        finally:
            shutdown_logging()

    def _emit_log(self, entry: Any) -> None:
        self.output.notify("log", {"entry": entry.to_dict()})


def _atexit_clear() -> None:
    """Last-resort clear when the process leaves without a normal shutdown."""
    runtime = _RUNTIME
    service = runtime.service if runtime is not None else None
    if service is None:
        return
    try:
        if getattr(service, "_shutting_down", False):
            return
    except Exception:
        return
    with contextlib.suppress(Exception):
        asyncio.run(asyncio.wait_for(service.shutdown(), timeout=3))


def _self_test() -> int:
    """Import everything a real device session needs.

    PyInstaller only collects what the import graph reaches at build time, and
    some pymobiledevice3 modules import optional packages at module import time
    (for example ``service_connection`` imports pygments). This check runs in CI
    against the frozen executable, so a missing module fails the build instead
    of failing on a user's phone.
    """
    try:
        # pyimg4 reads its own version via importlib.metadata; the frozen build
        # must carry its .dist-info (see build.py --copy-metadata).
        import pyimg4
        from pymobiledevice3 import service_connection
        from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
        from pymobiledevice3.services.dvt.instruments.dvt_provider import (
            DvtProvider,
        )
        from pymobiledevice3.services.dvt.instruments.location_simulation import (
            LocationSimulation,
        )
        from pymobiledevice3.services.simulate_location import DtSimulateLocation

        from . import devices, diagnostics, location, rpc, storage

        # On Windows the tunnel loads wintun.dll from pytun_pmd3 package data.
        if sys.platform == "win32":
            from pytun_pmd3 import wintun

            del wintun

        del service_connection, UserspaceRsdTunnel, DvtProvider, LocationSimulation
        del DtSimulateLocation, devices, diagnostics, location, rpc, storage, pyimg4
    except Exception:
        traceback.print_exc(file=sys.stderr)
        return EXIT_ERROR
    print(f"self-test ok: paqestra-sidecar {__version__} (device stack importable)")
    return EXIT_OK


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.version:
        print(__version__)
        return EXIT_OK
    if args.self_test:
        return _self_test()
    data_dir = resolve_data_dir(args.data_dir)
    try:
        return asyncio.run(SidecarRuntime(data_dir, args.log_level).run())
    except KeyboardInterrupt:  # pragma: no cover - signal handling normally wins
        return EXIT_OK
    except Exception:
        traceback.print_exc(file=sys.stderr)
        return EXIT_ERROR


if __name__ == "__main__":
    raise SystemExit(main())
