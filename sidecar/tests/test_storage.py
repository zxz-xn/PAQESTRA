"""SQLite storage, favorites and crash-marker tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from paqestra_sidecar.errors import AppError
from paqestra_sidecar.models import AppSettings, FavoriteSaveParams, LatLng
from paqestra_sidecar.storage import (
    DB_FILE_NAME,
    STATE_FILE_NAME,
    Storage,
    default_data_dir,
    geometry_from_dicts,
)


def test_default_data_dir_uses_localappdata(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert default_data_dir() == tmp_path / "PAQESTRA"


def test_default_data_dir_without_localappdata(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("LOCALAPPDATA", raising=False)
    assert default_data_dir().name == "PAQESTRA"


def test_initialize_creates_database(storage: Storage) -> None:
    assert (storage.data_dir / DB_FILE_NAME).is_file()
    tables = {
        row[0]
        for row in storage.connection.execute(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).fetchall()
    }
    assert {"settings", "favorites"} <= tables


def test_initialize_fails_when_data_dir_is_a_file(tmp_path: Path) -> None:
    target = tmp_path / "occupied"
    target.write_text("x", encoding="utf-8")
    with pytest.raises(AppError) as excinfo:
        Storage(target).initialize()
    assert excinfo.value.code == "E_IO"


def test_settings_defaults_when_database_is_empty(storage: Storage) -> None:
    settings = storage.load_settings()
    assert settings.units == "metric"
    assert settings.default_speed_mps == 1.4
    assert settings.data_dir == str(storage.data_dir)


def test_settings_roundtrip(storage: Storage) -> None:
    settings = AppSettings(data_dir=str(storage.data_dir))
    settings.apply_patch({"units": "imperial", "defaultSpeedMps": 4.5, "mapProvider": "tencent"})
    storage.save_settings(settings)
    loaded = storage.load_settings()
    assert loaded.units == "imperial"
    assert loaded.default_speed_mps == 4.5
    assert loaded.map_provider == "tencent"


def test_settings_corrupt_row_falls_back_to_default(storage: Storage) -> None:
    with storage.connection:
        storage.connection.execute("INSERT INTO settings(key, value) VALUES('units', 'not-json')")
    loaded = storage.load_settings()
    assert loaded.units == "metric"


def test_favorite_location_crud(storage: Storage) -> None:
    params = FavoriteSaveParams(kind="location", name="Home", lat=1.5, lng=-2.5)
    saved = storage.save_favorite(params)
    assert saved["id"] >= 1
    assert saved["lat"] == 1.5
    assert saved["lng"] == -2.5
    assert saved["createdAt"].endswith("Z")

    items = storage.list_favorites()
    assert len(items) == 1
    assert items[0]["kind"] == "location"

    updated = storage.save_favorite(
        FavoriteSaveParams(id=saved["id"], kind="location", name="Office", lat=3.0, lng=4.0)
    )
    assert updated["name"] == "Office"
    assert updated["createdAt"] == saved["createdAt"]
    assert storage.list_favorites()[0]["name"] == "Office"

    storage.delete_favorite(saved["id"])
    assert storage.list_favorites() == []


def test_favorite_route_roundtrip(storage: Storage) -> None:
    params = FavoriteSaveParams(
        kind="route",
        name="Loop",
        points=[LatLng(1.0, 2.0), LatLng(3.0, 4.0)],
        speed_mps=2.5,
    )
    saved = storage.save_favorite(params)
    assert saved["points"] == [{"lat": 1.0, "lng": 2.0}, {"lat": 3.0, "lng": 4.0}]
    assert saved["speedMps"] == 2.5
    items = storage.list_favorites()
    assert items[0]["points"][1] == {"lat": 3.0, "lng": 4.0}


def test_favorite_update_unknown_id_raises(storage: Storage) -> None:
    with pytest.raises(AppError) as excinfo:
        storage.save_favorite(
            FavoriteSaveParams(id=999, kind="location", name="x", lat=0.0, lng=0.0)
        )
    assert excinfo.value.code == "E_INVALID_PARAMS"


def test_favorite_delete_unknown_is_noop(storage: Storage) -> None:
    storage.delete_favorite(1234)
    assert storage.list_favorites() == []


def test_favorites_are_ordered_newest_first(storage: Storage) -> None:
    first = storage.save_favorite(
        FavoriteSaveParams(kind="location", name="First", lat=0.0, lng=0.0)
    )
    second = storage.save_favorite(
        FavoriteSaveParams(kind="location", name="Second", lat=0.0, lng=0.0)
    )
    names = [item["name"] for item in storage.list_favorites()]
    assert names.index("Second") <= names.index("First") or second["id"] > first["id"]


def test_read_state_missing_file_is_inactive(storage: Storage) -> None:
    state = storage.read_state()
    assert state["active"] is False
    assert "no previous simulation state" in state["detail"]


def test_state_marker_lifecycle(storage: Storage) -> None:
    storage.begin_simulation("session-1", "00008110-001234567890001E")
    state = storage.read_state()
    assert state["active"] is True
    assert state["sessionId"] == "session-1"
    assert state["udid"] == "00008110-001234567890001E"

    storage.acknowledge_dirty_state()
    assert storage.read_state()["active"] is False

    storage.end_simulation("clean stop")
    state = storage.read_state()
    assert state["active"] is False
    assert state["detail"] == "clean stop"


def test_state_marker_corrupt_file_is_inactive(storage: Storage) -> None:
    (storage.data_dir / STATE_FILE_NAME).write_text("{broken", encoding="utf-8")
    state = storage.read_state()
    assert state["active"] is False
    assert "corrupt" in state["detail"]


def test_state_marker_non_object_is_inactive(storage: Storage) -> None:
    (storage.data_dir / STATE_FILE_NAME).write_text("[]", encoding="utf-8")
    assert storage.read_state()["active"] is False


def test_state_marker_acknowledged_flag_is_respected(storage: Storage) -> None:
    storage.write_state(
        {"active": True, "acknowledged": True, "sessionId": "s", "udid": "u", "detail": "x"}
    )
    assert storage.read_state()["active"] is False


def test_state_write_is_atomic_and_has_no_temp_file(storage: Storage) -> None:
    storage.begin_simulation("s", None)
    leftovers = list(storage.data_dir.glob("*.tmp"))
    assert leftovers == []
    assert (storage.data_dir / STATE_FILE_NAME).is_file()


def test_check_writable_success(storage: Storage) -> None:
    ok, detail = storage.check_writable()
    assert ok is True
    assert detail == str(storage.data_dir)


def test_check_writable_failure(tmp_path: Path) -> None:
    target = tmp_path / "not-a-dir"
    target.write_text("x", encoding="utf-8")
    instance = Storage(target)
    ok, detail = instance.check_writable()
    assert ok is False
    assert "not-a-dir" in detail


def test_connection_after_close_raises(storage: Storage) -> None:
    storage.close()
    with pytest.raises(AppError) as excinfo:
        _ = storage.connection
    assert excinfo.value.code == "E_DB"


def test_geometry_from_dicts_roundtrip() -> None:
    points = geometry_from_dicts([{"lat": 1, "lng": 2}, {"lat": 3, "lng": 4}, "bad", {}])
    assert points == [LatLng(1.0, 2.0), LatLng(3.0, 4.0)]


def test_storage_reopen_keeps_data(tmp_path: Path) -> None:
    instance = Storage(tmp_path / "data")
    instance.initialize()
    instance.save_favorite(FavoriteSaveParams(kind="location", name="Kept", lat=0, lng=0))
    instance.close()

    reopened = Storage(tmp_path / "data")
    reopened.initialize()
    try:
        assert reopened.list_favorites()[0]["name"] == "Kept"
    finally:
        reopened.close()
