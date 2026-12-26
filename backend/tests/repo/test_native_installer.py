"""The Docker-free scripts refuse to run where they would damage or mislead.

`native/*.sh` runs PrintStash directly on Linux or WSL2. These tests run the
real scripts up to their guards; nothing is downloaded or started.
"""

from __future__ import annotations

import os
import socket
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from tests.paths import REPO_ROOT

Run = Callable[..., subprocess.CompletedProcess[str]]


@pytest.fixture
def home(tmp_path: Path) -> Path:
    return tmp_path / "printstash"


@pytest.fixture
def run(tmp_path: Path, home: Path) -> Run:
    # The scripts refuse root, which is who runs the tests in some containers.
    fake_id = tmp_path / "bin" / "id"
    fake_id.parent.mkdir()
    fake_id.write_text('#!/bin/sh\necho "${FAKE_UID:-1000}"\n')
    fake_id.chmod(0o755)

    def _run(script: str, **environment: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["bash", str(REPO_ROOT / "native" / script)],
            env={
                "PATH": f"{fake_id.parent}{os.pathsep}{os.environ['PATH']}",
                "HOME": str(tmp_path),
                "PRINTSTASH_HOME": str(home),
                **environment,
            },
            capture_output=True,
            text=True,
            timeout=30,
        )

    return _run


class TestGuards:
    @pytest.mark.parametrize(
        "script", ["install.sh", "start.sh", "stop.sh", "uninstall.sh"]
    )
    def test_refuses_to_run_as_root(self, run: Run, home: Path, script: str):
        result = run(script, FAKE_UID="0")

        assert result.returncode == 1
        assert "sin sudo" in result.stderr
        assert not home.exists()

    @pytest.mark.parametrize("name", ["PRINTSTASH_HOME", "PRINTSTASH_DATA"])
    @pytest.mark.parametrize("folder", ["/mnt/c/printstash", "relativa"])
    def test_refuses_to_install_outside_the_linux_disk(
        self, run: Run, name: str, folder: str
    ):
        result = run("install.sh", **{name: folder})

        assert result.returncode == 1
        assert "PRINTSTASH-FALLO" in result.stderr


class TestStart:
    def test_asks_to_install_first(self, run: Run):
        result = run("start.sh")

        assert result.returncode == 1
        assert "native/install.sh" in result.stderr

    def test_names_the_busy_port(self, run: Run, home: Path):
        home.mkdir()
        (home / ".installed").touch()
        with socket.create_server(("127.0.0.1", 0)) as server:
            port = str(server.getsockname()[1])

            result = run("start.sh", PRINTSTASH_PORT=port)

        assert result.returncode == 1
        assert f"El puerto {port} está ocupado" in result.stderr

    def test_explains_a_data_folder_it_cannot_use(self, run: Run, home: Path):
        home.mkdir()
        (home / ".installed").touch()
        (home / "file").touch()

        result = run("start.sh", PRINTSTASH_DATA=str(home / "file" / "data"))

        assert result.returncode == 1
        assert "Repite la instalación" in result.stderr


class TestStop:
    def test_never_signals_a_process_that_reused_the_number(self, run: Run, home: Path):
        (home / "run").mkdir(parents=True)
        with subprocess.Popen(["sleep", "30"]) as other:
            (home / "run" / "pid").write_text(str(other.pid))

            result = run("stop.sh")

            assert result.returncode == 0
            assert other.poll() is None
            other.kill()


class TestUninstall:
    def test_keeps_only_what_belongs_to_the_user(self, run: Run, home: Path):
        for part in ("app", "tools", "data"):
            (home / part).mkdir(parents=True)
        (home / "stepweave_bricklayers.py").touch()

        run("uninstall.sh")

        assert sorted(entry.name for entry in home.iterdir()) == [
            "data",
            "stepweave_bricklayers.py",
        ]
