"""Sin contenedor, el worker usa las rutas del equipo y solo atiende a la API local.

Ejecutar con: ``python -m pytest orca-worker/tests``.
"""

import importlib
import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

WORKER_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def load_worker(tmp_path, monkeypatch):
    monkeypatch.setenv("ORCA_TEMP_DIR", str(tmp_path / "jobs"))
    monkeypatch.setenv("ORCA_CUSTOM_PROFILES_DIR", str(tmp_path / "custom"))
    monkeypatch.setenv("ORCA_SCRIPTS_DIR", str(tmp_path / "scripts"))
    monkeypatch.syspath_prepend(str(WORKER_DIR))

    def load(**environment):
        for name, value in environment.items():
            monkeypatch.setenv(name, str(value))
        sys.modules.pop("main", None)
        return importlib.import_module("main")

    yield load
    sys.modules.pop("main", None)


class TestLocalPaths:
    def test_defaults_are_those_of_the_image(self, load_worker, monkeypatch):
        for name in ("ORCA_BIN", "ORCA_PROFILES_DIR", "ORCA_SCRIPT_PYTHON"):
            monkeypatch.delenv(name, raising=False)

        worker = load_worker()

        assert worker.ORCA_BIN == "/opt/orcaslicer-bin/AppRun"
        assert worker.PROFILES_DIR == Path("/opt/profiles-db")
        assert worker.SCRIPT_PYTHON == "python3"

    def test_profiles_are_found_below_a_folder_with_an_underscore(
        self, load_worker, tmp_path
    ):
        # La carpeta personal del usuario puede empezar por guion bajo.
        profiles = tmp_path / "_ana" / "profiles-db"
        machine = profiles / "profiles" / "orcaslicer" / "Creality" / "machine"
        machine.mkdir(parents=True)
        (machine / "Ender.json").write_text(
            json.dumps({"type": "machine", "name": "Ender", "instantiation": "true"})
        )

        worker = load_worker(ORCA_PROFILES_DIR=profiles)

        assert [p["name"] for p in worker.build_profiles_cache()["printers"]] == ["Ender"]


class TestLocalOnly:
    def test_another_website_cannot_reach_it_by_renaming_its_host(self, load_worker):
        client = TestClient(load_worker(ORCA_LOCAL_ONLY="1").app)

        assert client.get("/scripts", headers={"Host": "evil.example"}).status_code == 400
        assert client.get("/scripts", headers={"Host": "127.0.0.1:3032"}).status_code == 200

    def test_no_website_is_allowed_to_read_its_answers(self, load_worker):
        client = TestClient(load_worker(ORCA_LOCAL_ONLY="1").app, base_url="http://127.0.0.1")

        answer = client.get("/scripts", headers={"Origin": "https://evil.example"})

        assert "access-control-allow-origin" not in answer.headers
