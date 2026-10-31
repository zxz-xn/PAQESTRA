"""Schema validation, settings and error-model tests."""

from __future__ import annotations

import math

import pytest

from paqestra_sidecar.errors import (
    APP_ERROR_CODES,
    AppError,
    InvalidParamsError,
    default_hints_present,
    is_app_error_payload,
    redact_text,
    redact_udid,
    to_app_error_payload,
)
from paqestra_sidecar.models import (
    DEFAULT_TICK_INTERVAL_MS,
    AppSettings,
    LatLng,
    parse_device_udid_params,
    parse_favorite_delete_params,
    parse_favorite_save_params,
    parse_latlng,
    parse_log_tail_params,
    parse_optional_udid_params,
    parse_points,
    parse_route_validate_params,
    parse_set_location_params,
    parse_settings_patch_params,
    parse_sim_start_params,
    parse_sim_stop_params,
    round_coord,
)

# ---------------------------------------------------------------------------
# Error model
# ---------------------------------------------------------------------------


def test_error_codes_match_typescript_contract() -> None:
    assert "E_DEVICE_NOT_TRUSTED" in APP_ERROR_CODES
    assert "E_INVALID_ROUTE" in APP_ERROR_CODES
    assert "E_TUNNEL_NOT_SUPPORTED" in APP_ERROR_CODES
    assert len(APP_ERROR_CODES) == 23
    assert len(set(APP_ERROR_CODES)) == len(APP_ERROR_CODES)
    assert default_hints_present()


def test_app_error_payload_shape() -> None:
    error = AppError(
        "E_DEVICE_NOT_TRUSTED",
        message="Device is not trusted",
        detail="PairingDialogResponsePending",
        retriable=True,
    )
    payload = error.to_payload()
    assert payload == {
        "code": "E_DEVICE_NOT_TRUSTED",
        "message": "Device is not trusted",
        "hint": error.hint,
        "detail": "PairingDialogResponsePending",
        "retriable": True,
    }
    assert is_app_error_payload(payload)


def test_app_error_is_serializable_and_redacts_details_on_demand() -> None:
    payload = to_app_error_payload(RuntimeError("boom"))
    assert payload["code"] == "E_INTERNAL"
    assert "RuntimeError" in payload["detail"]


def test_invalid_params_error_uses_contract_code() -> None:
    error = InvalidParamsError("params.speedMps must be a number")
    assert error.code == "E_INVALID_PARAMS"
    assert error.detail == "params.speedMps must be a number"
    assert is_app_error_payload(error.to_payload())


def test_redact_udid_keeps_last_four() -> None:
    assert redact_udid("00008110-001234567890001E") == "***001E"
    assert redact_udid("") == "unknown"
    assert redact_udid(None) == "unknown"


def test_redact_text_handles_classic_and_dashed_udids() -> None:
    text = "device 0123456789abcdef0123456789abcdef01234567 here"
    assert redact_text(text) == "device ***4567 here"
    dashed = "pair 00008030-001A2D4C0A68802E"
    assert redact_text(dashed) == "pair ***802E"
    assert redact_text("no identifiers") == "no identifiers"


# ---------------------------------------------------------------------------
# Coordinates and routes
# ---------------------------------------------------------------------------


def test_parse_latlng_rounds_to_six_decimals() -> None:
    point = parse_latlng({"lat": 12.123456789, "lng": -179.9999999}, "point")
    assert point == LatLng(12.123457, -180.0)
    assert round_coord(1.0000004) == 1.0


def test_parse_latlng_rejects_out_of_range() -> None:
    with pytest.raises(InvalidParamsError):
        parse_latlng({"lat": 91, "lng": 0}, "point")
    with pytest.raises(InvalidParamsError):
        parse_latlng({"lat": 0, "lng": 181}, "point")


@pytest.mark.parametrize("bad_lat", ["12", True, None, math.nan, math.inf])
def test_parse_latlng_rejects_invalid_numbers(bad_lat: object) -> None:
    with pytest.raises(InvalidParamsError):
        parse_latlng({"lat": bad_lat, "lng": 0}, "point")


def test_parse_points_rejects_non_array() -> None:
    with pytest.raises(InvalidParamsError):
        parse_points({"lat": 1, "lng": 2}, "points")


def test_parse_points_accepts_empty_and_bounded_lists() -> None:
    assert parse_points([], "points") == []
    points = parse_points([{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}], "points")
    assert len(points) == 2


def test_parse_points_rejects_too_many() -> None:
    raw = [{"lat": 0, "lng": 0} for _ in range(10001)]
    with pytest.raises(InvalidParamsError):
        parse_points(raw, "points")


def test_parse_points_rejects_bad_item() -> None:
    with pytest.raises(InvalidParamsError) as excinfo:
        parse_points([{"lat": 0, "lng": 0}, {"lat": "x", "lng": 0}], "points")
    assert "points[1].lat" in (excinfo.value.detail or "")


# ---------------------------------------------------------------------------
# Request parameter parsers
# ---------------------------------------------------------------------------


def test_parse_sim_start_defaults_tick_interval() -> None:
    parsed = parse_sim_start_params(
        {"points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}], "speedMps": 1.4, "loop": True}
    )
    assert parsed.tick_interval_ms == DEFAULT_TICK_INTERVAL_MS
    assert parsed.loop is True
    assert parsed.udid is None


def test_parse_sim_start_accepts_all_fields() -> None:
    parsed = parse_sim_start_params(
        {
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}],
            "speedMps": 30,
            "loop": False,
            "tickIntervalMs": 200,
            "udid": " 00008110-001234567890001E ",
        }
    )
    assert parsed.speed_mps == 30.0
    assert parsed.tick_interval_ms == 200
    assert parsed.udid == "00008110-001234567890001E"


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"points": [], "speedMps": 1.4},
        {"points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}], "speedMps": 0.1, "loop": False},
        {"points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}], "speedMps": 31, "loop": False},
        {
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}],
            "speedMps": 1.4,
            "loop": False,
            "tickIntervalMs": 100,
        },
        {
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}],
            "speedMps": 1.4,
            "loop": False,
            "tickIntervalMs": 60001,
        },
        {
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}],
            "speedMps": 1.4,
            "loop": "no",
        },
        {
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}],
            "speedMps": 1.4,
            "loop": False,
            "unknown": 1,
        },
    ],
)
def test_parse_sim_start_rejects_invalid(params: dict[str, object]) -> None:
    with pytest.raises(InvalidParamsError):
        parse_sim_start_params(params)


def test_parse_set_location_params() -> None:
    point, udid = parse_set_location_params({"lat": 1.5, "lng": -2.5})
    assert point == LatLng(1.5, -2.5)
    assert udid is None
    point, udid = parse_set_location_params({"lat": 0, "lng": 0, "udid": "abc"})
    assert udid == "abc"
    with pytest.raises(InvalidParamsError):
        parse_set_location_params({"lat": 0})


def test_parse_optional_udid_params() -> None:
    assert parse_optional_udid_params(None) is None
    assert parse_optional_udid_params({}) is None
    assert parse_optional_udid_params({"udid": "abc"}) == "abc"
    with pytest.raises(InvalidParamsError):
        parse_optional_udid_params({"udid": 5})
    with pytest.raises(InvalidParamsError):
        parse_optional_udid_params({"other": 1})


def test_parse_device_udid_requires_udid() -> None:
    assert parse_device_udid_params({"udid": "x"}) == "x"
    with pytest.raises(InvalidParamsError):
        parse_device_udid_params({})
    with pytest.raises(InvalidParamsError):
        parse_device_udid_params({"udid": ""})


def test_parse_sim_stop_defaults_to_clear() -> None:
    assert parse_sim_stop_params(None) is True
    assert parse_sim_stop_params({}) is True
    assert parse_sim_stop_params({"clear": False}) is False
    with pytest.raises(InvalidParamsError):
        parse_sim_stop_params({"clear": "yes"})


def test_parse_route_validate_params() -> None:
    points = parse_route_validate_params({"points": [{"lat": 0, "lng": 0}]})
    assert points == [LatLng(0.0, 0.0)]
    with pytest.raises(InvalidParamsError):
        parse_route_validate_params({})


def test_parse_log_tail_params() -> None:
    assert parse_log_tail_params(None) == (None, 200)
    assert parse_log_tail_params({"level": "warn", "limit": 50}) == ("warn", 50)
    with pytest.raises(InvalidParamsError):
        parse_log_tail_params({"level": "verbose"})
    with pytest.raises(InvalidParamsError):
        parse_log_tail_params({"limit": 0})
    with pytest.raises(InvalidParamsError):
        parse_log_tail_params({"limit": 5000})


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------


def test_settings_defaults() -> None:
    settings = AppSettings(data_dir="C:/data")
    payload = settings.to_dict()
    assert payload["defaultSpeedMps"] == 1.4
    assert payload["tickIntervalMs"] == 1000
    assert payload["mapProvider"] == "amap"
    assert payload["updateCheckEnabled"] is True
    assert payload["dataDir"] == "C:/data"


def test_settings_apply_patch_updates_fields() -> None:
    settings = AppSettings(data_dir="C:/data")
    settings.apply_patch(
        {
            "defaultSpeedMps": 3.0,
            "tickIntervalMs": 500,
            "units": "imperial",
            "mapProvider": "amap",
            "mapCustomTileUrl": "https://tiles.example/{z}/{x}/{y}.png",
            "mapApiKey": "secret",
            "updateCheckEnabled": False,
        }
    )
    assert settings.default_speed_mps == 3.0
    assert settings.tick_interval_ms == 500
    assert settings.units == "imperial"
    assert settings.map_provider == "amap"
    assert settings.map_api_key == "secret"
    assert settings.update_check_enabled is False


def test_settings_patch_ignores_data_dir() -> None:
    settings = AppSettings(data_dir="C:/real")
    settings.apply_patch({"dataDir": "C:/elsewhere"})
    assert settings.data_dir == "C:/real"


def test_settings_patch_rejects_unknown_key() -> None:
    with pytest.raises(InvalidParamsError):
        AppSettings(data_dir="").apply_patch({"nope": 1})


@pytest.mark.parametrize(
    "patch",
    [
        {"defaultSpeedMps": 0.1},
        {"defaultSpeedMps": 31},
        {"tickIntervalMs": 100},
        {"tickIntervalMs": 60001},
        {"units": "metric-imperial"},
        {"mapProvider": "google"},
        {"mapCustomTileUrl": "ftp://tiles/{z}/{x}/{y}.png"},
        {"mapCustomTileUrl": "https://tiles/{z}.png"},
        {"updateCheckEnabled": "yes"},
        {"mapApiKey": 5},
    ],
)
def test_settings_patch_rejects_invalid_values(patch: dict[str, object]) -> None:
    with pytest.raises(InvalidParamsError):
        AppSettings(data_dir="").apply_patch(patch)


def test_settings_blank_tile_url_allowed() -> None:
    settings = AppSettings(data_dir="")
    settings.apply_patch({"mapCustomTileUrl": "", "mapApiKey": ""})
    assert settings.map_custom_tile_url == ""
    assert settings.map_api_key == ""


def test_parse_settings_patch_params() -> None:
    assert parse_settings_patch_params({"patch": {"units": "metric"}}) == {"units": "metric"}
    with pytest.raises(InvalidParamsError):
        parse_settings_patch_params({})
    with pytest.raises(InvalidParamsError):
        parse_settings_patch_params({"patch": {}, "extra": 1})


# ---------------------------------------------------------------------------
# Favorites
# ---------------------------------------------------------------------------


def test_parse_favorite_save_location() -> None:
    parsed = parse_favorite_save_params(
        {"kind": "location", "name": "Home", "lat": 1.25, "lng": -2.5}
    )
    assert parsed.kind == "location"
    assert parsed.lat == 1.25
    assert parsed.lng == -2.5
    assert parsed.id is None


def test_parse_favorite_save_route_default_speed() -> None:
    parsed = parse_favorite_save_params(
        {
            "kind": "route",
            "name": "Loop",
            "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 0.001}],
        }
    )
    assert parsed.points is not None and len(parsed.points) == 2
    assert parsed.speed_mps == 1.4


def test_parse_favorite_save_rejects_missing_fields() -> None:
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params({"kind": "location", "name": "Home"})
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params({"kind": "route", "name": "Loop"})


def test_parse_favorite_save_rejects_mixed_fields() -> None:
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params(
            {"kind": "location", "name": "x", "lat": 0, "lng": 0, "points": []}
        )
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params(
            {
                "kind": "route",
                "name": "x",
                "points": [{"lat": 0, "lng": 0}, {"lat": 0, "lng": 1}],
                "lat": 0,
            }
        )


def test_parse_favorite_save_rejects_bad_name_and_kind() -> None:
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params({"kind": "location", "name": "  ", "lat": 0, "lng": 0})
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params({"kind": "other", "name": "x"})
    with pytest.raises(InvalidParamsError):
        parse_favorite_save_params({"kind": "location", "name": "x" * 201, "lat": 0, "lng": 0})


def test_parse_favorite_delete_params() -> None:
    assert parse_favorite_delete_params({"id": 7}) == 7
    with pytest.raises(InvalidParamsError):
        parse_favorite_delete_params({"id": 0})
    with pytest.raises(InvalidParamsError):
        parse_favorite_delete_params({"id": True})
