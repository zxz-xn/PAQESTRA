"""SQLite persistence for settings and favorites, plus the crash marker.

Data directory layout (``%LOCALAPPDATA%\\Pacesync`` by default, overridable with
``--data-dir``)::

    pacesync.db     SQLite database: settings key/value + favorites
    state.json      simulation crash marker written on start / cleared on stop
    logs/           rotating sidecar log files (owned by logging_setup)
    ddi/            Developer Disk Image cache (owned by devices)

The SQLite schema is versioned with ``PRAGMA user_version`` and migrated in
:meth:`Storage.initialize`. Every failure surfaces as an :class:`AppError` with
``E_IO`` (filesystem) or ``E_DB`` (database), so the renderer can show a
consistent, actionable message.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from contextlib import suppress
from pathlib import Path
from typing import Any, Final

from .errors import AppError
from .models import (
    AppSettings,
    FavoriteSaveParams,
    LatLng,
    utc_now_iso,
)

DB_FILE_NAME: Final = "pacesync.db"
STATE_FILE_NAME: Final = "state.json"
SCHEMA_VERSION: Final = 1


def default_data_dir() -> Path:
    """Return the default data directory: ``%LOCALAPPDATA%\\Pacesync``."""
    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        return Path(local_app_data) / "Pacesync"
    return Path.home() / "AppData" / "Local" / "Pacesync"


class Storage:
    """Thread-safe wrapper around the sidecar's SQLite database and state file."""

    def __init__(self, data_dir: Path | str) -> None:
        self.data_dir = Path(data_dir).expanduser()
        self.db_path = self.data_dir / DB_FILE_NAME
        self.state_path = self.data_dir / STATE_FILE_NAME
        self._connection: sqlite3.Connection | None = None
        self._lock = threading.RLock()

    # -- lifecycle ---------------------------------------------------------

    def initialize(self) -> None:
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise AppError(
                "E_IO",
                message=f"Cannot create the data directory: {self.data_dir}",
                detail=str(exc),
            ) from exc
        try:
            connection = sqlite3.connect(self.db_path, timeout=10)
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot open the Pacesync database",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc
        connection.row_factory = sqlite3.Row
        with self._lock:
            self._connection = connection
            try:
                connection.execute("PRAGMA journal_mode=WAL")
                connection.execute("PRAGMA synchronous=NORMAL")
                connection.execute("PRAGMA foreign_keys=ON")
                self._migrate(connection)
                connection.commit()
            except sqlite3.Error as exc:
                connection.close()
                self._connection = None
                raise AppError(
                    "E_DB",
                    message="Cannot initialize the Pacesync database",
                    detail=f"{exc.__class__.__name__}: {exc}",
                ) from exc

    def close(self) -> None:
        with self._lock:
            if self._connection is not None:
                with suppress(sqlite3.Error):
                    self._connection.commit()
                with suppress(sqlite3.Error):
                    self._connection.close()
                self._connection = None

    @property
    def connection(self) -> sqlite3.Connection:
        if self._connection is None:
            raise AppError("E_DB", message="Database is not open")
        return self._connection

    def _migrate(self, connection: sqlite3.Connection) -> None:
        version = int(connection.execute("PRAGMA user_version").fetchone()[0])
        if version < 1:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS favorites (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL CHECK (kind IN ('location', 'route')),
                    name TEXT NOT NULL,
                    lat REAL,
                    lng REAL,
                    points TEXT,
                    speed_mps REAL,
                    created_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_favorites_kind ON favorites(kind);
                """
            )
        if version < SCHEMA_VERSION:
            connection.execute(f"PRAGMA user_version={SCHEMA_VERSION}")

    # -- settings ----------------------------------------------------------

    def load_settings(self) -> AppSettings:
        rows: list[sqlite3.Row]
        try:
            with self._lock:
                rows = self.connection.execute("SELECT key, value FROM settings").fetchall()
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot read settings",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc
        raw: dict[str, Any] = {}
        for row in rows:
            try:
                raw[str(row["key"])] = json.loads(row["value"])
            except (TypeError, ValueError):
                # A torn or hand-edited row must not brick startup: fall back to
                # the default for that key.
                continue
        return AppSettings.from_dict(raw, data_dir=str(self.data_dir))

    def save_settings(self, settings: AppSettings) -> None:
        payload = settings.to_dict()
        payload.pop("dataDir", None)
        try:
            with self._lock:
                connection = self.connection
                with connection:
                    connection.executemany(
                        "INSERT INTO settings(key, value) VALUES(?, ?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        [(key, json.dumps(value)) for key, value in payload.items()],
                    )
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot save settings",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc

    # -- favorites ---------------------------------------------------------

    def list_favorites(self) -> list[dict[str, Any]]:
        try:
            with self._lock:
                rows = self.connection.execute(
                    "SELECT id, kind, name, lat, lng, points, speed_mps, created_at "
                    "FROM favorites ORDER BY created_at DESC, id DESC"
                ).fetchall()
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot read favorites",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc
        return [self._favorite_from_row(row) for row in rows]

    def save_favorite(self, params: FavoriteSaveParams) -> dict[str, Any]:
        now = utc_now_iso()
        points_json: str | None = None
        if params.kind == "route":
            points_json = json.dumps(
                [point.to_dict() for point in params.points or []], separators=(",", ":")
            )
        try:
            with self._lock:
                connection = self.connection
                with connection:
                    if params.id is not None:
                        existing = connection.execute(
                            "SELECT id, created_at FROM favorites WHERE id=?", (params.id,)
                        ).fetchone()
                        if existing is None:
                            raise AppError(
                                "E_INVALID_PARAMS",
                                message="Favorite not found",
                                detail=f"favorites.save: no favorite with id {params.id}",
                            )
                        connection.execute(
                            "UPDATE favorites SET kind=?, name=?, lat=?, lng=?, points=?, "
                            "speed_mps=? WHERE id=?",
                            (
                                params.kind,
                                params.name,
                                params.lat,
                                params.lng,
                                points_json,
                                params.speed_mps,
                                params.id,
                            ),
                        )
                        favorite_id = params.id
                        created_at = str(existing["created_at"])
                    else:
                        cursor = connection.execute(
                            "INSERT INTO favorites(kind, name, lat, lng, points, speed_mps, "
                            "created_at) VALUES(?, ?, ?, ?, ?, ?, ?)",
                            (
                                params.kind,
                                params.name,
                                params.lat,
                                params.lng,
                                points_json,
                                params.speed_mps,
                                now,
                            ),
                        )
                        favorite_id = int(cursor.lastrowid or 0)
                        created_at = now
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot save the favorite",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc
        return {
            "id": favorite_id,
            "kind": params.kind,
            "name": params.name,
            **({"lat": params.lat, "lng": params.lng} if params.kind == "location" else {}),
            **(
                {
                    "points": [point.to_dict() for point in params.points or []],
                    "speedMps": params.speed_mps,
                }
                if params.kind == "route"
                else {}
            ),
            "createdAt": created_at,
        }

    def delete_favorite(self, favorite_id: int) -> None:
        try:
            with self._lock:
                connection = self.connection
                with connection:
                    connection.execute("DELETE FROM favorites WHERE id=?", (favorite_id,))
        except sqlite3.Error as exc:
            raise AppError(
                "E_DB",
                message="Cannot delete the favorite",
                detail=f"{exc.__class__.__name__}: {exc}",
            ) from exc

    @staticmethod
    def _favorite_from_row(row: sqlite3.Row) -> dict[str, Any]:
        kind = str(row["kind"])
        base: dict[str, Any] = {
            "id": int(row["id"]),
            "kind": kind,
            "name": str(row["name"]),
        }
        if kind == "location":
            base["lat"] = float(row["lat"]) if row["lat"] is not None else 0.0
            base["lng"] = float(row["lng"]) if row["lng"] is not None else 0.0
        else:
            points: list[dict[str, float]] = []
            raw = row["points"]
            if isinstance(raw, str) and raw:
                try:
                    decoded = json.loads(raw)
                except ValueError:
                    decoded = []
                if isinstance(decoded, list):
                    for item in decoded:
                        if not isinstance(item, dict):
                            continue
                        lat = item.get("lat")
                        lng = item.get("lng")
                        if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
                            points.append({"lat": float(lat), "lng": float(lng)})
            base["points"] = points
            base["speedMps"] = float(row["speed_mps"]) if row["speed_mps"] is not None else 1.4
        base["createdAt"] = str(row["created_at"])
        return base

    # -- crash marker ------------------------------------------------------

    def read_state(self) -> dict[str, Any]:
        """Read ``state.json``; missing or corrupt files report ``active=False``."""
        try:
            raw = self.state_path.read_text(encoding="utf-8")
        except FileNotFoundError:
            return {"active": False, "detail": "no previous simulation state"}
        except OSError as exc:
            return {"active": False, "detail": f"cannot read state.json: {exc}"}
        try:
            decoded = json.loads(raw)
        except ValueError:
            return {"active": False, "detail": "state.json is corrupt"}
        if not isinstance(decoded, dict):
            return {"active": False, "detail": "state.json is not an object"}
        active = decoded.get("active") is True and decoded.get("acknowledged") is not True
        detail = str(decoded.get("detail") or "previous run may still be simulating a location")
        return {
            "active": active,
            "sessionId": decoded.get("sessionId"),
            "udid": decoded.get("udid"),
            "startedAt": decoded.get("startedAt"),
            "acks": decoded.get("acknowledged") is True,
            "detail": detail,
        }

    def write_state(self, state: dict[str, Any]) -> None:
        self._atomic_write_json(self.state_path, state)

    def begin_simulation(self, session_id: str, udid: str | None) -> None:
        self.write_state(
            {
                "active": True,
                "acknowledged": False,
                "sessionId": session_id,
                "udid": udid,
                "startedAt": utc_now_iso(),
                "detail": (
                    "a simulation was active when the sidecar exited; the device may still be "
                    "using the simulated location"
                ),
            }
        )

    def end_simulation(self, reason: str = "clean shutdown") -> None:
        self.write_state(
            {
                "active": False,
                "acknowledged": True,
                "sessionId": None,
                "udid": None,
                "endedAt": utc_now_iso(),
                "detail": reason,
            }
        )

    def acknowledge_dirty_state(self) -> None:
        state = self.read_state()
        state["active"] = False
        state["acknowledged"] = True
        self.write_state(state)

    def _atomic_write_json(self, path: Path, payload: dict[str, Any]) -> None:
        temporary = path.with_suffix(path.suffix + ".tmp")
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            with temporary.open("w", encoding="utf-8", newline="\n") as handle:
                json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
                handle.write("\n")
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, path)
        except OSError as exc:
            with suppress(OSError):
                temporary.unlink()
            raise AppError(
                "E_IO",
                message="Cannot write the simulation state file",
                detail=str(exc),
            ) from exc

    # -- diagnostics helper ------------------------------------------------

    def check_writable(self) -> tuple[bool, str]:
        """Probe that the data directory accepts a write and a rename."""
        probe = self.data_dir / ".pacesync-write-test"
        try:
            self.data_dir.mkdir(parents=True, exist_ok=True)
            probe.write_text("pacesync\n", encoding="utf-8")
            probe.unlink()
            return True, str(self.data_dir)
        except OSError as exc:
            with suppress(OSError):
                probe.unlink()
            return False, str(exc)


def geometry_from_dicts(items: Any) -> list[LatLng]:
    """Convert a list of ``{"lat", "lng"}`` mappings to :class:`LatLng` values."""
    points: list[LatLng] = []
    if not isinstance(items, list):
        return points
    for item in items:
        if isinstance(item, dict):
            lat = item.get("lat")
            lng = item.get("lng")
            if isinstance(lat, (int, float)) and isinstance(lng, (int, float)):
                points.append(LatLng(float(lat), float(lng)))
    return points
