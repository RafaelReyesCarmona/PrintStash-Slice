"""The Pinokio launcher drives the default Compose stack without losing data.

Pinokio reads only terminal text, so `pinokio/scripts/printstash.mjs` must turn
Docker's exit codes into the lines its scripts wait for. These tests run the real
script against a recording `docker` executable: no daemon or image is needed.
"""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from tests.paths import REPO_ROOT

FAKE_DOCKER = """#!/bin/sh
echo "$PRINTSTASH_HTTP_PORT $*" >> "$DOCKER_CALLS"
case " $* " in
  *" info "*) echo "${FAKE_PLATFORM-linux/x86_64}" ;;
  *" ${FAKE_FAILURE:-none} "*) exit 1 ;;
esac
"""

Run = Callable[..., subprocess.CompletedProcess[str]]


@pytest.fixture
def launcher(tmp_path: Path) -> Path:
    target = tmp_path / "repo" / "pinokio"
    (target / "scripts").mkdir(parents=True)
    source = REPO_ROOT / "pinokio" / "scripts" / "printstash.mjs"
    shutil.copy(source, target / "scripts")
    return target


@pytest.fixture
def calls(tmp_path: Path) -> Path:
    return tmp_path / "calls"


@pytest.fixture
def run(tmp_path: Path, launcher: Path, calls: Path) -> Run:
    docker = tmp_path / "bin" / "docker"
    docker.parent.mkdir()
    docker.write_text(FAKE_DOCKER)
    docker.chmod(0o755)

    def _run(command: str, **environment: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["node", "scripts/printstash.mjs", command],
            cwd=launcher,
            env={
                "PATH": f"{docker.parent}{os.pathsep}{os.environ['PATH']}",
                "DOCKER_CALLS": str(calls),
                "PRINTSTASH_PORT": str(_free_port()),
                **environment,
            },
            capture_output=True,
            text=True,
            timeout=30,
        )

    return _run


def _free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class TestInstall:
    def test_marks_a_completed_download_as_installed(self, run: Run, launcher: Path):
        run("pull")

        assert (launcher / ".installed").exists()

    def test_leaves_a_failed_download_uninstalled(self, run: Run, launcher: Path):
        (launcher / ".installed").touch()

        run("pull", FAKE_FAILURE="pull")

        assert not (launcher / ".installed").exists()

    @pytest.mark.parametrize("platform", ["linux/aarch64", "windows/x86_64", ""])
    def test_refuses_an_unusable_docker(self, run: Run, calls: Path, platform: str):
        run("pull", FAKE_PLATFORM=platform)

        assert " pull" not in calls.read_text()


class TestStart:
    def test_reports_the_address_pinokio_opens(self, run: Run):
        port = str(_free_port())

        result = run("start", PRINTSTASH_PORT=port)

        assert f"PRINTSTASH-READY http://localhost:{port}" in result.stdout

    def test_publishes_only_on_this_computer_by_default(self, run: Run, calls: Path):
        port = str(_free_port())

        run("start", PRINTSTASH_PORT=port)

        assert f"127.0.0.1:{port} compose -p printstash-pinokio up" in calls.read_text()

    def test_reports_an_occupied_port(self, run: Run):
        with socket.socket() as occupied:
            occupied.bind(("127.0.0.1", 0))
            occupied.listen()
            port = str(occupied.getsockname()[1])

            result = run("start", PRINTSTASH_PORT=port)

        assert f"PRINTSTASH-FALLO: El puerto {port}" in result.stderr

    def test_stops_the_containers_of_a_failed_start(self, run: Run, calls: Path):
        run("start", FAKE_FAILURE="up")

        assert calls.read_text().rstrip().endswith(" stop")


class TestUninstall:
    def test_keeps_the_data_volume(self, run: Run, calls: Path):
        run("uninstall")

        assert calls.read_text().rstrip().endswith("compose -p printstash-pinokio down")


class TestRepository:
    def test_every_launcher_file_is_tracked(self):
        """`.gitignore` hides what Pinokio writes there; it must not hide a script."""
        scripts = sorted((REPO_ROOT / "pinokio").glob("*.js"))

        ignored = subprocess.run(
            ["git", "check-ignore", "--no-index", *map(str, scripts)],
            cwd=REPO_ROOT,
            capture_output=True,
            text=True,
        )

        assert ignored.stdout == ""
