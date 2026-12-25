"""El worker no debe dejar carpetas de laminado ni procesos al terminar.

Ejecutar con: ``python -m pytest orca-worker/tests`` (necesita fastapi, httpx
y pytest, los mismos que la imagen del worker).
"""

import importlib
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest
from fastapi import HTTPException

WORKER_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def worker(tmp_path, monkeypatch):
    monkeypatch.setenv("ORCA_TEMP_DIR", str(tmp_path / "jobs"))
    monkeypatch.setenv("ORCA_CUSTOM_PROFILES_DIR", str(tmp_path / "custom"))
    monkeypatch.setenv("ORCA_SCRIPTS_DIR", str(tmp_path / "scripts"))
    monkeypatch.setenv("ORCA_MAX_CONCURRENT_JOBS", "1")
    monkeypatch.syspath_prepend(str(WORKER_DIR))
    sys.modules.pop("main", None)
    module = importlib.import_module("main")
    yield module
    sys.modules.pop("main", None)


def _request(worker):
    return worker.SliceRequest(
        model_path="/data/cube.stl",
        output_gcode_path="/tmp/out.gcode",
        printer_profile="p",
        filament_profile="f",
        process_profile="q",
    )


def _job_dirs(worker):
    return list(worker.TEMP_DIR.iterdir())


class TestJobDirectoryIsAlwaysRemoved:
    def test_removed_after_success(self, worker, monkeypatch):
        def fake(req, job_id, job_dir):
            (job_dir / "out").mkdir()
            (job_dir / "out" / "big.gcode").write_text("G1")
            return {"status": "success"}

        monkeypatch.setattr(worker, "_run_slice", fake)

        assert worker.slice_model(_request(worker)) == {"status": "success"}
        assert _job_dirs(worker) == []

    def test_removed_after_failure(self, worker, monkeypatch):
        def fake(req, job_id, job_dir):
            (job_dir / "orca.log").write_text("x" * 1000)
            raise HTTPException(status_code=500, detail="CLI code 1")

        monkeypatch.setattr(worker, "_run_slice", fake)

        with pytest.raises(HTTPException):
            worker.slice_model(_request(worker))
        assert _job_dirs(worker) == []

    def test_removed_when_profiles_are_missing(self, worker, monkeypatch):
        def missing(_name):
            raise FileNotFoundError("perfil")

        monkeypatch.setattr(worker, "resolve_any_profile", missing)

        with pytest.raises(HTTPException) as err:
            worker.slice_model(_request(worker))
        assert err.value.status_code == 404
        assert _job_dirs(worker) == []

    def test_slot_is_released_after_every_outcome(self, worker, monkeypatch):
        monkeypatch.setattr(
            worker, "_run_slice", lambda *_: (_ for _ in ()).throw(RuntimeError("boom"))
        )
        for _ in range(3):
            with pytest.raises(RuntimeError):
                worker.slice_model(_request(worker))

        monkeypatch.setattr(worker, "_run_slice", lambda *_: {"status": "success"})
        assert worker.slice_model(_request(worker)) == {"status": "success"}


class TestRepeatedAttempts:
    def test_excess_jobs_are_refused_instead_of_queued(self, worker, monkeypatch):
        assert worker._JOB_SLOTS.acquire(blocking=False)  # un laminado en marcha
        monkeypatch.setattr(worker, "_run_slice", lambda *_: pytest.fail("no debe ejecutarse"))

        with pytest.raises(HTTPException) as err:
            worker.slice_model(_request(worker))

        assert err.value.status_code == 429
        assert err.value.headers["Retry-After"] == "5"
        assert _job_dirs(worker) == []
        worker._JOB_SLOTS.release()

    def test_timeout_is_reported_and_cleaned_up(self, worker, monkeypatch):
        monkeypatch.setattr(worker, "resolve_any_profile", lambda _n: {"name": "x"})
        monkeypatch.setattr(worker, "sanitize_orca_json", lambda d: d)

        def too_slow(cmd, timeout):
            raise subprocess.TimeoutExpired(cmd, timeout)

        monkeypatch.setattr(worker, "run_with_timeout", too_slow)

        with pytest.raises(HTTPException) as err:
            worker.slice_model(_request(worker))

        assert err.value.status_code == 504
        assert _job_dirs(worker) == []


class TestTimeoutKillsTheWholeProcessGroup:
    def test_children_do_not_survive_the_timeout(self, worker, tmp_path):
        marker = tmp_path / "alive"
        # El hijo sigue escribiendo si nadie lo mata (como Xvfb/OrcaSlicer).
        script = f"( while true; do date +%s > {marker}; sleep 0.2; done ) & wait"

        started = time.monotonic()
        with pytest.raises(subprocess.TimeoutExpired):
            worker.run_with_timeout(["sh", "-c", script], timeout=1)
        assert time.monotonic() - started < 5

        time.sleep(0.6)
        before = marker.read_text()
        time.sleep(0.6)
        assert marker.read_text() == before


class TestStaleSweep:
    def test_startup_sweep_removes_everything_inactive(self, worker):
        (worker.TEMP_DIR / "old-job" / "out").mkdir(parents=True)
        (worker.TEMP_DIR / "stray.log").write_text("x")

        assert worker.sweep_job_dirs(None) == 2
        assert _job_dirs(worker) == []

    def test_periodic_sweep_respects_age_and_active_jobs(self, worker):
        stale = worker.TEMP_DIR / "stale"
        recent = worker.TEMP_DIR / "recent"
        running = worker.TEMP_DIR / "running"
        for d in (stale, recent, running):
            d.mkdir()
        old = time.time() - 2 * 3600
        for d in (stale, running):
            os.utime(d, (old, old))
        worker._ACTIVE_JOBS.add("running")

        worker.sweep_job_dirs(worker.STALE_JOB_SECONDS)

        assert not stale.exists()
        assert recent.exists() and running.exists()
        worker._ACTIVE_JOBS.discard("running")
