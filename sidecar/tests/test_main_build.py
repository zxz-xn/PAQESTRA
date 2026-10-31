"""Lifecycle (ready/EOF/shutdown) and build.py tests."""

from __future__ import annotations

import asyncio
import io
import json
from pathlib import Path

import build as build_module
import pytest

from conftest import run
from paqestra_sidecar import __version__
from paqestra_sidecar.__main__ import (
    _STOP,
    EXIT_OK,
    SidecarRuntime,
    build_parser,
    resolve_data_dir,
)
from paqestra_sidecar.rpc import RpcOutput

# ---------------------------------------------------------------------------
# CLI / data directory resolution
# ---------------------------------------------------------------------------


def test_resolve_data_dir_prefers_cli(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAQESTRA_DATA_DIR", str(tmp_path / "env"))
    assert resolve_data_dir(str(tmp_path / "cli")) == tmp_path / "cli"


def test_resolve_data_dir_uses_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAQESTRA_DATA_DIR", str(tmp_path / "env"))
    assert resolve_data_dir(None) == tmp_path / "env"


def test_resolve_data_dir_falls_back_to_localappdata(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("PAQESTRA_DATA_DIR", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    assert resolve_data_dir(None) == tmp_path / "PAQESTRA"


def test_parser_defaults() -> None:
    args = build_parser().parse_args([])
    assert args.data_dir is None
    assert args.log_level == "info"
    assert args.version is False


def test_parser_accepts_all_options(tmp_path: Path) -> None:
    args = build_parser().parse_args(
        ["--data-dir", str(tmp_path), "--log-level", "debug", "--rpc", "--version"]
    )
    assert args.data_dir == tmp_path
    assert args.log_level == "debug"
    assert args.rpc is True
    assert args.version is True


# ---------------------------------------------------------------------------
# Runtime lifecycle
# ---------------------------------------------------------------------------


def test_runtime_sends_ready_first_and_exits_on_stop(tmp_path: Path) -> None:
    async def scenario() -> tuple[int, list[dict]]:
        queue: asyncio.Queue[object] = asyncio.Queue()
        await queue.put(_STOP)
        buffer = io.BytesIO()
        runtime = SidecarRuntime(
            tmp_path / "data", "debug", output=RpcOutput(buffer), stdin_queue=queue
        )
        code = await runtime.run()
        raw = buffer.getvalue().decode("utf-8")
        return code, [json.loads(line) for line in raw.splitlines() if line.strip()]

    code, messages = run(scenario())
    assert code == EXIT_OK
    assert messages[0]["method"] == "sidecar.ready"
    assert messages[0]["params"]["protocolVersion"] == 1
    assert messages[0]["params"]["version"] == __version__


def test_runtime_dispatches_request_before_eof(tmp_path: Path) -> None:
    async def scenario() -> tuple[int, list[dict]]:
        queue: asyncio.Queue[object] = asyncio.Queue()
        await queue.put(b'{"jsonrpc":"2.0","id":1,"method":"app.ping"}')
        await queue.put(_STOP)
        buffer = io.BytesIO()
        runtime = SidecarRuntime(
            tmp_path / "data", "debug", output=RpcOutput(buffer), stdin_queue=queue
        )
        code = await runtime.run()
        raw = buffer.getvalue().decode("utf-8")
        return code, [json.loads(line) for line in raw.splitlines() if line.strip()]

    code, messages = run(scenario())
    assert code == EXIT_OK
    assert messages[0]["method"] == "sidecar.ready"
    response = next(message for message in messages if message.get("id") == 1)
    assert response["result"]["pong"] is True


def test_runtime_keeps_uncleared_state_marker_on_shutdown(tmp_path: Path) -> None:
    from paqestra_sidecar.storage import Storage

    data_dir = tmp_path / "data"
    store = Storage(data_dir)
    store.initialize()
    store.begin_simulation("old-session", "00008110-001234567890001E")
    store.close()

    async def scenario() -> int:
        queue: asyncio.Queue[object] = asyncio.Queue()
        await queue.put(_STOP)
        runtime = SidecarRuntime(
            data_dir, "debug", output=RpcOutput(io.BytesIO()), stdin_queue=queue
        )
        return await runtime.run()

    assert run(scenario()) == EXIT_OK
    reopened = Storage(data_dir)
    reopened.initialize()
    try:
        # No device was available to clear the old override, so the marker stays
        # active to warn the user on the next start.
        assert reopened.read_state()["active"] is True
    finally:
        reopened.close()


# ---------------------------------------------------------------------------
# build.py
# ---------------------------------------------------------------------------


@pytest.fixture
def isolated_build(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    dist = tmp_path / "dist"
    work = tmp_path / "build"
    executable = dist / build_module.TARGET_NAME / f"{build_module.TARGET_NAME}.exe"
    monkeypatch.setattr(build_module, "DIST_DIR", dist)
    monkeypatch.setattr(build_module, "WORK_DIR", work)
    monkeypatch.setattr(build_module, "SPEC_DIR", work)
    monkeypatch.setattr(build_module, "ENTRY_FILE", work / "entry.py")
    monkeypatch.setattr(build_module, "EXECUTABLE", executable)
    return executable


def test_build_help_exits_zero(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as excinfo:
        build_module.main(["--help"])
    assert excinfo.value.code == 0
    assert "PyInstaller" in capsys.readouterr().out


def test_build_skip_existing(isolated_build: Path) -> None:
    isolated_build.parent.mkdir(parents=True)
    isolated_build.write_bytes(b"exe")
    assert build_module.main(["--skip-existing"]) == 0


def test_build_reports_missing_pyinstaller(
    isolated_build: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(build_module, "_pyinstaller_available", lambda: False)
    assert build_module.main([]) == 2
    assert "PyInstaller is not installed" in capsys.readouterr().err


def test_build_clean_removes_artifacts(isolated_build: Path) -> None:
    isolated_build.parent.mkdir(parents=True)
    isolated_build.write_bytes(b"exe")
    build_module._clean(clean_cache=True)
    assert not isolated_build.exists()
    assert not build_module.WORK_DIR.exists()


def test_build_write_entry(isolated_build: Path) -> None:
    entry = build_module._write_entry()
    content = entry.read_text(encoding="utf-8")
    assert "from paqestra_sidecar.__main__ import main" in content
    assert "sys.exit(main())" in content


def test_build_target_name_and_onedir_contract() -> None:
    assert build_module.TARGET_NAME == "paqestra-sidecar"
    assert build_module.EXECUTABLE.name.endswith(".exe")
    assert build_module.EXECUTABLE.parent.name == "paqestra-sidecar"
