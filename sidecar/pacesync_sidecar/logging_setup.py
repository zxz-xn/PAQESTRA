"""Logging infrastructure: redaction, ring buffer, file rotation and events.

Constraints from ``docs/RPC.md``:

* ``stdout`` is reserved for JSON-RPC frames; log lines never go there.
* Logs are written to rotating files under ``<dataDir>/logs`` and emitted to the
  main process as ``log`` notifications; ``stderr`` only carries warnings and
  errors (crash diagnostics).
* UDIDs are redacted everywhere: known device identifiers are registered by the
  device manager and replaced with ``***abcd``; UDID-shaped free text is
  redacted by :func:`pacesync_sidecar.errors.redact_text` as a fallback.
"""

from __future__ import annotations

import contextlib
import logging
import logging.handlers
import threading
from collections import deque
from collections.abc import Callable, Iterable
from pathlib import Path
from typing import Final

from .errors import redact_text, redact_udid
from .models import LOG_LEVELS, LogEntry, utc_now_iso

LOG_DIR_NAME: Final = "logs"
LOG_FILE_NAME: Final = "sidecar.log"
LOG_MAX_BYTES: Final = 2 * 1024 * 1024
LOG_BACKUP_COUNT: Final = 3
RING_BUFFER_SIZE: Final = 2_000

_LEVEL_TO_NAME: Final[dict[int, str]] = {
    logging.DEBUG: "debug",
    logging.INFO: "info",
    logging.WARNING: "warn",
    logging.ERROR: "error",
    logging.CRITICAL: "error",
}
_LEVEL_TO_PYTHON: Final[dict[str, int]] = {
    "trace": logging.DEBUG,
    "debug": logging.DEBUG,
    "info": logging.INFO,
    "warn": logging.WARNING,
    "error": logging.ERROR,
}
_LEVEL_RANK: Final[dict[str, int]] = {name: index for index, name in enumerate(LOG_LEVELS)}


class SecretRegistry:
    """Thread-safe registry of identifiers that must never leave the process."""

    def __init__(self) -> None:
        self._secrets: set[str] = set()
        self._lock = threading.Lock()

    def register(self, value: str | None) -> None:
        if not value:
            return
        with self._lock:
            self._secrets.add(value)

    def forget(self, value: str | None) -> None:
        if not value:
            return
        with self._lock:
            self._secrets.discard(value)

    def redact(self, text: str) -> str:
        if not text:
            return text
        with self._lock:
            secrets = sorted(self._secrets, key=len, reverse=True)
        result = text
        for secret in secrets:
            if secret in result:
                result = result.replace(secret, redact_udid(secret))
        return redact_text(result)


SECRETS: Final = SecretRegistry()


class RedactingFilter(logging.Filter):
    """Redacts the fully formatted message before it reaches any handler."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - malformed format arguments
            message = str(record.msg)
        record.msg = SECRETS.redact(message)
        record.args = None
        return True


class RedactingFormatter(logging.Formatter):
    """Final safety net that redacts the entire formatted log line."""

    def format(self, record: logging.LogRecord) -> str:
        return SECRETS.redact(super().format(record))


class RingBufferHandler(logging.Handler):
    """Keeps the most recent entries for ``log.tail`` and forwards them as events."""

    def __init__(
        self,
        event_sink: Callable[[LogEntry], None] | None = None,
        max_entries: int = RING_BUFFER_SIZE,
    ) -> None:
        super().__init__()
        self._entries: deque[LogEntry] = deque(maxlen=max_entries)
        self._lock = threading.Lock()
        self.event_sink = event_sink

    def emit(self, record: logging.LogRecord) -> None:
        try:
            entry = LogEntry(
                time=utc_now_iso(),
                level=_LEVEL_TO_NAME.get(record.levelno, "info"),
                source="sidecar",
                scope=_scope_for(record),
                message=SECRETS.redact(record.getMessage()),
            )
        except Exception:  # pragma: no cover - logging must never raise
            return
        with self._lock:
            self._entries.append(entry)
        sink = self.event_sink
        if sink is not None:
            with contextlib.suppress(Exception):
                # pragma: no cover - a broken pipe must not crash logging
                sink(entry)

    def tail(self, level: str | None = None, limit: int = 200) -> list[LogEntry]:
        minimum_rank = _LEVEL_RANK.get(level or "trace", 0)
        with self._lock:
            snapshot = list(self._entries)
        filtered = [entry for entry in snapshot if _LEVEL_RANK.get(entry.level, 0) >= minimum_rank]
        if limit > 0:
            filtered = filtered[-limit:]
        return filtered

    def clear(self) -> None:
        with self._lock:
            self._entries.clear()

    def __len__(self) -> int:
        with self._lock:
            return len(self._entries)


_RING_HANDLER: RingBufferHandler | None = None
_CONFIGURED = False
_CONFIG_LOCK = threading.Lock()


def _scope_for(record: logging.LogRecord) -> str:
    explicit = getattr(record, "scope", None)
    if isinstance(explicit, str) and explicit:
        return explicit
    name = record.name
    if name.startswith("pacesync."):
        return name[len("pacesync.") :]
    return name


def _level_name(level: str) -> int:
    return _LEVEL_TO_PYTHON.get(level.lower(), logging.INFO)


def setup_logging(
    data_dir: Path,
    level: str = "info",
    *,
    event_sink: Callable[[LogEntry], None] | None = None,
) -> RingBufferHandler:
    """Configure the ``pacesync`` logger tree and return the ring buffer handler.

    Safe to call once per process. Additional calls update the level and the
    event sink without duplicating handlers.
    """
    global _RING_HANDLER, _CONFIGURED
    with _CONFIG_LOCK:
        logger = logging.getLogger("pacesync")
        logger.setLevel(_level_name(level))
        logger.propagate = False
        if _CONFIGURED and _RING_HANDLER is not None:
            _RING_HANDLER.event_sink = event_sink
            return _RING_HANDLER

        logger.handlers.clear()
        logger.filters.clear()
        logger.addFilter(RedactingFilter())

        ring = RingBufferHandler(event_sink=event_sink)
        ring.setFormatter(RedactingFormatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
        logger.addHandler(ring)

        log_dir = Path(data_dir) / LOG_DIR_NAME
        try:
            log_dir.mkdir(parents=True, exist_ok=True)
            file_handler = logging.handlers.RotatingFileHandler(
                log_dir / LOG_FILE_NAME,
                maxBytes=LOG_MAX_BYTES,
                backupCount=LOG_BACKUP_COUNT,
                encoding="utf-8",
                delay=True,
            )
            file_handler.setFormatter(
                RedactingFormatter("%(asctime)s %(levelname)s %(name)s %(message)s")
            )
            file_handler.setLevel(_level_name(level))
            logger.addHandler(file_handler)
        except OSError:
            # A read-only data directory must not prevent the sidecar from
            # starting; diagnostics report the data directory separately.
            pass

        stderr_handler = logging.StreamHandler()
        stderr_handler.setLevel(logging.WARNING)
        stderr_handler.setFormatter(
            RedactingFormatter("%(asctime)s %(levelname)s %(name)s %(message)s")
        )
        logger.addHandler(stderr_handler)

        _RING_HANDLER = ring
        _CONFIGURED = True
        return ring


def get_logger(scope: str) -> logging.Logger:
    """Return the logger for ``scope`` (appears as the ``scope`` in log entries)."""
    return logging.getLogger(f"pacesync.{scope}")


def set_level(level: str) -> None:
    logging.getLogger("pacesync").setLevel(_level_name(level))


def tail(level: str | None = None, limit: int = 200) -> list[LogEntry]:
    if _RING_HANDLER is None:
        return []
    return _RING_HANDLER.tail(level=level, limit=limit)


def shutdown_logging() -> None:
    logging.shutdown()


def register_secrets(values: Iterable[str | None]) -> None:
    for value in values:
        SECRETS.register(value)
