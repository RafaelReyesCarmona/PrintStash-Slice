"""Un 3MF de proyecto con scripts guardados se lamina sin ellos.

Ejecutar con: ``python -m pytest orca-worker/tests``.
"""

import importlib
import json
import sys
import zipfile
from pathlib import Path

import pytest

WORKER_DIR = Path(__file__).resolve().parents[1]
SETTINGS = "Metadata/project_settings.config"


@pytest.fixture
def worker(tmp_path, monkeypatch):
    monkeypatch.setenv("ORCA_TEMP_DIR", str(tmp_path / "jobs"))
    monkeypatch.setenv("ORCA_CUSTOM_PROFILES_DIR", str(tmp_path / "custom"))
    monkeypatch.syspath_prepend(str(WORKER_DIR))
    sys.modules.pop("main", None)
    yield importlib.import_module("main")
    sys.modules.pop("main", None)


@pytest.fixture
def project(tmp_path):
    def build(settings, name="cube.3mf"):
        path = tmp_path / name
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("3D/3dmodel.model", "<model/>")
            if settings is not None:
                archive.writestr(SETTINGS, json.dumps(settings))
        return path

    return build


class TestEmbeddedScripts:
    # OrcaSlicer rechaza también una lista con un script vacío.
    @pytest.mark.parametrize("scripts", [["/usr/bin/python3 weave.py;"], [""]])
    @pytest.mark.parametrize("name", ["cube.3mf", "CUBE.3MF"])
    def test_are_removed_from_a_copy(self, worker, project, tmp_path, scripts, name):
        original = project({"post_process": scripts, "layer_height": "0.2"}, name)
        before = original.read_bytes()

        cleaned = worker.without_embedded_scripts(str(original), tmp_path / "jobs")

        with zipfile.ZipFile(cleaned) as archive:
            assert json.loads(archive.read(SETTINGS)) == {
                "post_process": [],
                "layer_height": "0.2",
            }
            assert archive.read("3D/3dmodel.model") == b"<model/>"
        assert original.read_bytes() == before

    @pytest.mark.parametrize("settings", [{"post_process": []}, {}, None])
    def test_a_project_without_them_is_used_as_it_is(
        self, worker, project, tmp_path, settings
    ):
        original = str(project(settings))

        assert worker.without_embedded_scripts(original, tmp_path / "jobs") == original

    def test_an_unreadable_file_is_left_to_orcaslicer(self, worker, tmp_path):
        broken = tmp_path / "broken.3mf"
        broken.write_text("no es un zip")

        assert worker.without_embedded_scripts(str(broken), tmp_path) == str(broken)
