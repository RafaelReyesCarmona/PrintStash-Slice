"""The Pinokio launcher drives the Docker-free scripts on Linux and in WSL2.

Pinokio reads only terminal text, so `pinokio/scripts/printstash.mjs` must turn
exit codes into the lines its scripts wait for. These tests run the real helper
against recording `native/*.sh` stand-ins: nothing is installed or started.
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

FAKE_SCRIPT = """#!/bin/bash
echo "${0##*/} $PRINTSTASH_BIND:$PRINTSTASH_PORT data=${PRINTSTASH_DATA:-${XDG_DATA_HOME:-default}}" >> "$HOME/calls"
[ ! -e "$HOME/fail-${0##*/}" ]
"""

# Answers `id -u` and runs everything after --exec, like wsl.exe.
FAKE_WSL = """#!/bin/bash
echo "wsl $*" >> "$HOME/calls"
[ "$2" = "${FAKE_DISTRO:-Ubuntu-24.04}" ] || exit 1
while [ "$1" != --exec ]; do shift; done
shift
if [ "$1" = id ]; then echo "${FAKE_UID:-1000}"; exit; fi
exec "$@"
"""

AS_WINDOWS = (
    "data:text/javascript,Object.defineProperty(process,'platform',{value:'win32'})"
)

Run = Callable[..., subprocess.CompletedProcess[str]]


@pytest.fixture
def launcher(tmp_path: Path) -> Path:
    target = tmp_path / "repo" / "pinokio"
    (target / "scripts").mkdir(parents=True)
    source = REPO_ROOT / "pinokio" / "scripts" / "printstash.mjs"
    shutil.copy(source, target / "scripts")
    native = target.parent / "native"
    native.mkdir()
    for script in ("install.sh", "start.sh", "stop.sh", "uninstall.sh"):
        (native / script).write_text(FAKE_SCRIPT)
    return target


@pytest.fixture
def calls(tmp_path: Path) -> Path:
    path = tmp_path / "calls"
    path.touch()
    return path


@pytest.fixture
def run(tmp_path: Path, launcher: Path, calls: Path) -> Run:
    wsl = tmp_path / "bin" / "wsl.exe"
    wsl.parent.mkdir()
    wsl.write_text(FAKE_WSL)
    wsl.chmod(0o755)

    def _run(
        command: str, *, windows: bool = False, **environment: str
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                "node",
                *(["--import", AS_WINDOWS] if windows else []),
                "scripts/printstash.mjs",
                command,
            ],
            cwd=launcher,
            env={
                "PATH": f"{wsl.parent}{os.pathsep}{os.environ['PATH']}",
                "HOME": str(tmp_path),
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
    def test_marks_a_completed_install(self, run: Run, launcher: Path):
        run("install")

        assert (launcher / ".installed").exists()

    def test_leaves_a_failed_install_unmarked(
        self, run: Run, launcher: Path, tmp_path: Path
    ):
        (launcher / ".installed").touch()
        (tmp_path / "fail-install.sh").touch()

        result = run("install")

        assert "PRINTSTASH-FALLO: " in result.stderr
        assert not (launcher / ".installed").exists()

    def test_keeps_the_library_out_of_the_pinokio_cache(self, run: Run, calls: Path):
        run("install", XDG_DATA_HOME="/pinokio/cache/XDG_DATA_HOME")

        assert calls.read_text().rstrip().endswith("data=default")


class TestStart:
    def test_ends_a_leftover_session_first(self, run: Run, calls: Path):
        run("start")

        scripts = [line.split()[0] for line in calls.read_text().splitlines()]
        assert scripts == ["stop.sh", "start.sh"]

    def test_listens_only_on_this_computer_by_default(self, run: Run, calls: Path):
        port = str(_free_port())

        run("start", PRINTSTASH_PORT=port)

        assert f"start.sh 127.0.0.1:{port}" in calls.read_text()

    def test_reports_an_occupied_port(self, run: Run):
        with socket.create_server(("127.0.0.1", 0)) as occupied:
            port = str(occupied.getsockname()[1])

            result = run("start", PRINTSTASH_PORT=port)

        assert f"PRINTSTASH-FALLO: El puerto {port}" in result.stderr
        assert "Cambia PRINTSTASH_PORT en «Settings»" in result.stderr

    def test_uses_the_chosen_data_folder(self, run: Run, calls: Path):
        run("start", PRINTSTASH_DATA="/data")

        assert calls.read_text().rstrip().endswith("data=/data")


class TestWindows:
    def test_runs_the_scripts_inside_wsl(self, run: Run, launcher: Path, calls: Path):
        run("install", windows=True)

        recorded = calls.read_text()
        assert f"wsl -d Ubuntu-24.04 --cd {launcher.parent} --exec env" in recorded
        assert "install.sh 127.0.0.1:" in recorded

    def test_explains_how_to_add_the_missing_distribution(self, run: Run):
        result = run("install", windows=True, FAKE_DISTRO="Debian")

        assert "wsl --install -d Ubuntu-24.04" in result.stderr

    def test_asks_for_a_normal_user(self, run: Run, calls: Path):
        result = run("install", windows=True, FAKE_UID="0")

        assert "crea tu usuario" in result.stderr
        assert "install.sh" not in calls.read_text()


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
