"""An archive made at another library path joins this one only by consent.

Two real installations: the archive is made in the first and uploaded to the
second, which keeps its library elsewhere and encrypts with its own key.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import sqlite3
import tarfile
from collections.abc import Callable, Iterator
from contextlib import closing
from dataclasses import asdict, dataclass
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlmodel import select

from app.core.config import _overlay
from app.db.models import (
    CaptureUploadSlotState,
    File,
    McpOAuthKind,
    McpOAuthRecord,
    Model,
    OwnedStorageObject,
    StorageDeleteIntent,
    StoragePublicationLocator,
    VaultGeneration,
)
from app.db.session import get_session_factory
from app.modules.backups.backup import adoption, creation, path_adaptation
from app.modules.backups.backup import restore as backup_restore
from app.modules.storage.migration_identity import namespace_ref
from app.modules.storage.storage_backend.runtime import get_backend
from app.modules.storage.storage_ownership import provider_ref_for_backend
from tests.factories import (
    build_capture_slot,
    build_file,
    build_inbox_item,
    build_model,
    build_notification_channel,
    build_owned_storage_object,
    build_printer,
    build_system_config,
    build_user,
    store_owned_bytes,
)
from tests.integration._backup_harness import (
    BackupEnv,
    backup_admin_headers,
    build_backup_env,
    seed_document_with_blob,
)

CONTENT = b"solid bracket\n"
THUMBNAIL = b"RIFF-thumbnail"
EXTERNAL_PATH = "/mnt/nas/linked.stl"


@dataclass
class ForeignArchive:
    """An archive of ``source``, waiting to be uploaded to ``here``."""

    filename: str
    payload: bytes
    source: BackupEnv
    here: BackupEnv

    @property
    def source_root(self) -> str:
        return str(self.source.root)

    def upload(self, *, adapt_paths: bool) -> adoption.UploadedBackup:
        return adoption.upload_backup_archive(
            self.filename, io.BytesIO(self.payload), adapt_paths=adapt_paths
        )

    def registered(self) -> list[Path]:
        """Everything the backup folder holds, staging leftovers included."""
        return sorted(self.here.backup_dir.iterdir())


def _seed_library(env: BackupEnv) -> None:
    backend = get_backend()
    seed_document_with_blob(env, name="guide.pdf", content=b"%PDF-guide")
    with env.new_session() as session:
        model = build_model(session, "Bracket")
        key = backend.blob_key("bracket", 1, "bracket.stl")
        thumbnail = backend.thumbnail_key(1)
        store_owned_bytes(session, backend, key, CONTENT, object_kind="artifact")
        store_owned_bytes(
            session, backend, thumbnail, THUMBNAIL, object_kind="thumbnail"
        )
        build_file(
            session,
            model,
            filename="bracket.stl",
            path=key,
            thumbnail_path=thumbnail,
            size_bytes=len(CONTENT),
            sha256=hashlib.sha256(CONTENT).hexdigest(),
        )
        build_file(
            session, model, filename="linked.stl", path=EXTERNAL_PATH, external=True
        )
        model.thumbnail_path = thumbnail
        session.add(model)
        build_system_config(
            session,
            storage_provider="local",
            storage_provider_config_json=json.dumps(
                {
                    "provider": "local",
                    "root": "vault-data",
                    "data_dir": str(backend.data_dir),
                    "thumb_dir": str(backend.thumb_dir),
                }
            ),
            storage_provider_secret_json="{}",
            data_dir=str(backend.data_dir),
            thumb_dir=str(backend.thumb_dir),
            jwt_secret="source-signing-secret",
        )
        session.commit()


Seed = Callable[[BackupEnv], None]


@pytest.fixture
def make_foreign_archive(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Iterator[Callable[..., ForeignArchive]]:
    installations: list[Iterator[BackupEnv]] = []

    def install(name: str, secrets_key: str) -> BackupEnv:
        monkeypatch.setitem(_overlay, "secrets_key", secrets_key)
        installation = build_backup_env(tmp_path / name, monkeypatch)
        installations.append(installation)
        return next(installation)

    def make(
        seed: Seed | None = None, *, same_secrets_key: bool = False
    ) -> ForeignArchive:
        source = install("docker", "source-key")
        _seed_library(source)
        if seed is not None:
            seed(source)
        archive = Path(creation.create_backup().path)
        payload = archive.read_bytes()
        here = install("native", "source-key" if same_secrets_key else "current-key")
        return ForeignArchive(archive.name, payload, source, here)

    yield make
    for installation in reversed(installations):
        next(installation, None)


def _manifest(archive: Path) -> dict:
    with tarfile.open(archive, "r:gz") as tar:
        assert tar.getnames()[0] == "manifest.json"
        stream = tar.extractfile("manifest.json")
        assert stream is not None
        return json.loads(stream.read())


def _with_manifest(payload: bytes, change: Callable[[dict], None]) -> bytes:
    """The same archive with an edited manifest."""
    return _rewritten(payload, "manifest.json", lambda raw: _edited(raw, change))


def _edited(raw: bytes, change: Callable[[dict], None]) -> bytes:
    manifest = json.loads(raw)
    change(manifest)
    return json.dumps(manifest).encode()


def _rewritten(
    payload: bytes, member: str, change: Callable[[bytes], bytes], *, extra: str = ""
) -> bytes:
    output = io.BytesIO()
    with (
        tarfile.open(fileobj=io.BytesIO(payload), mode="r:gz") as source,
        gzip.GzipFile(fileobj=output, mode="wb") as compressed,
        tarfile.open(fileobj=compressed, mode="w|") as target,
    ):
        for info in source.getmembers():
            stream = source.extractfile(info)
            assert stream is not None
            data = stream.read()
            if info.name == member:
                data = change(data)
            copied = tarfile.TarInfo(info.name)
            copied.size = len(data)
            target.addfile(copied, io.BytesIO(data))
        if extra:
            target.addfile(tarfile.TarInfo(extra), io.BytesIO())
    return output.getvalue()


def _database_text(archive: Path, tmp_path: Path, *, skip: set[str]) -> str:
    """Every text cell of the archived database outside the *skip* tables."""
    database = tmp_path / "inspected.sqlite3"
    with tarfile.open(archive, "r:gz") as tar:
        stream = tar.extractfile("db.sqlite3")
        assert stream is not None
        database.write_bytes(stream.read())
    with closing(sqlite3.connect(database)) as connection:
        tables = [
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
            if row[0] not in skip
        ]
        return "\n".join(
            f"{table}: {cell}"
            for table in tables
            for row in connection.execute(f'SELECT * FROM "{table}"')
            for cell in row
            if isinstance(cell, str)
        )


def _query(archive: Path, tmp_path: Path, query: str) -> list[tuple]:
    """Run *query* on the archived database."""
    database = tmp_path / "queried.sqlite3"
    with tarfile.open(archive, "r:gz") as tar:
        stream = tar.extractfile("db.sqlite3")
        assert stream is not None
        database.write_bytes(stream.read())
    with closing(sqlite3.connect(database)) as connection:
        return connection.execute(query).fetchall()


class TestForeignLibraryDetection:
    def test_refuses_a_foreign_archive_without_consent(self, make_foreign_archive):
        foreign = make_foreign_archive()

        with pytest.raises(path_adaptation.BackupLibraryPathDiffersError) as refused:
            foreign.upload(adapt_paths=False)

        assert refused.value.source == path_adaptation.LibraryPaths(
            f"{foreign.source_root}/files", f"{foreign.source_root}/thumbs"
        )
        assert refused.value.current == path_adaptation.LibraryPaths(
            str(foreign.here.data_dir), str(foreign.here.root / "thumbs")
        )
        assert foreign.registered() == []

    def test_accepts_an_archive_of_the_same_path_unchanged(self, backup_env):
        seed_document_with_blob(backup_env, name="guide.pdf", content=b"%PDF-guide")
        local = creation.create_backup()
        payload = Path(local.path).read_bytes()
        Path(local.path).unlink()

        uploaded = adoption.upload_backup_archive(
            "printstash-backup-20260101-000000-samepath.tar.gz",
            io.BytesIO(payload),
            adapt_paths=True,
        )

        assert uploaded.adaptation is None
        assert Path(uploaded.meta.path).read_bytes() == payload

    @pytest.mark.parametrize(
        "change",
        [
            pytest.param(lambda m: m.update(version="1"), id="v1-without-namespaces"),
            pytest.param(lambda m: m.update(storage_backend="s3"), id="remote-library"),
            pytest.param(
                lambda m: m["files"][0].update(namespace="external:/mnt/nas"),
                id="unknown-role",
            ),
            pytest.param(
                lambda m: m["files"][0].update(namespace="data:/"), id="root-folder"
            ),
            pytest.param(
                lambda m: m["files"][0].update(namespace="data:relative"),
                id="relative-folder",
            ),
            pytest.param(
                lambda m: m["files"][0].update(namespace="data:/elsewhere"),
                id="two-folders-for-one-role",
            ),
        ],
    )
    def test_leaves_unrecognised_folders_to_the_validator(
        self, make_foreign_archive, change
    ):
        foreign = make_foreign_archive()
        foreign.payload = _with_manifest(foreign.payload, change)

        with pytest.raises(RuntimeError, match="backup_restore_key_outside_storage"):
            foreign.upload(adapt_paths=True)

        assert foreign.registered() == []


class TestAdaptedManifest:
    def test_names_the_current_library(self, make_foreign_archive):
        foreign = make_foreign_archive()

        uploaded = foreign.upload(adapt_paths=True)

        manifest = _manifest(Path(uploaded.meta.path))
        roots = (foreign.here.data_dir, foreign.here.root / "thumbs")
        assert manifest["namespaces"] == [f"data:{roots[0]}", f"thumb:{roots[1]}"]
        assert {entry["namespace"] for entry in manifest["files"]} == set(
            manifest["namespaces"]
        )
        assert {entry["key"] for entry in manifest["files"]} == {
            f"{roots[0]}/bracket/v1/bracket.stl",
            f"{roots[0]}/documents/1/guide.pdf",
            f"{roots[1]}/1.webp",
        }

    def test_targets_the_current_vault(self, make_foreign_archive):
        foreign = make_foreign_archive()
        original: dict = {}
        _with_manifest(foreign.payload, original.update)

        manifest = _manifest(Path(foreign.upload(adapt_paths=True).meta.path))

        assert manifest["vault_target_ref"] == namespace_ref(get_backend())
        assert manifest["adapted_from"] == {
            "data_dir": f"{foreign.source_root}/files",
            "thumb_dir": f"{foreign.source_root}/thumbs",
            "vault_target_ref": original["vault_target_ref"],
        }


class TestAdaptedDatabase:
    # History records what happened there, so it keeps the old paths. The space
    # the backup itself had reserved is in its own snapshot and expires.
    HISTORY = {
        "capacity_reservations",
        "audit_logs",
        "jobs",
        "backup_destination_results",
        "backup_runs",
    }

    def test_no_live_row_names_the_source_library(self, make_foreign_archive, tmp_path):
        foreign = make_foreign_archive()

        uploaded = foreign.upload(adapt_paths=True)

        text = _database_text(Path(uploaded.meta.path), tmp_path, skip=self.HISTORY)
        assert [line for line in text.splitlines() if foreign.source_root in line] == []

    def test_pending_captures_point_at_the_current_library(
        self, make_foreign_archive, tmp_path
    ):
        def seed(env: BackupEnv) -> None:
            backend = get_backend()
            key = backend.capture_upload_slot_key("slot-1")
            with env.new_session() as session:
                receipt = store_owned_bytes(session, backend, key, CONTENT)
                item = build_inbox_item(session, build_user(session))
                build_capture_slot(
                    session,
                    item,
                    id="slot-1",
                    state=CaptureUploadSlotState.UPLOADED,
                    storage_key=key,
                    receipt_json=json.dumps(
                        {**asdict(receipt), "provider_ref": "source-provider"}
                    ),
                )

        foreign = make_foreign_archive(seed)

        uploaded = foreign.upload(adapt_paths=True)

        [(key, receipt)] = _query(
            Path(uploaded.meta.path),
            tmp_path,
            "SELECT storage_key, receipt_json FROM capture_upload_slots",
        )
        backend = get_backend()
        namespace = f"data:{foreign.here.data_dir}"
        assert key == backend.capture_upload_slot_key("slot-1")
        proof = json.loads(receipt)
        assert (proof["key"], proof["namespace"], proof["provider_ref"]) == (
            key,
            namespace,
            provider_ref_for_backend(backend, namespace=namespace),
        )

    def test_older_schemas_without_a_table_are_adapted(
        self, make_foreign_archive, tmp_path
    ):
        foreign = make_foreign_archive()

        def older(raw: bytes) -> bytes:
            database = tmp_path / "older.sqlite3"
            database.write_bytes(raw)
            with closing(sqlite3.connect(database)) as connection:
                for table in (
                    "storage_delete_intents",
                    "storage_publication_locators",
                    "vault_generations",
                    "staging_leases",
                    "owned_storage_objects",
                ):
                    connection.execute(f"DROP TABLE {table}")
                connection.commit()
            return database.read_bytes()

        foreign.payload = _rewritten(foreign.payload, "db.sqlite3", older)

        assert foreign.upload(adapt_paths=True).adaptation is not None


class TestRestoringAnAdaptedArchive:
    @staticmethod
    def restore(foreign: ForeignArchive) -> None:
        meta = foreign.upload(adapt_paths=True).meta
        backup_restore.restore_backup(meta.id, source_ref=meta.source_ref)

    def test_brings_the_files_to_the_current_library(self, make_foreign_archive):
        foreign = make_foreign_archive()

        self.restore(foreign)

        with get_session_factory().session() as session:
            row = session.exec(select(File).where(~File.is_external)).one()
            assert Path(row.path).is_relative_to(foreign.here.data_dir)
            assert Path(row.path).read_bytes() == CONTENT
            assert row.thumbnail_path is not None
            assert Path(row.thumbnail_path).read_bytes() == THUMBNAIL
            model = session.exec(select(Model).where(Model.name == "Bracket")).one()
            assert model.thumbnail_path == row.thumbnail_path

    def test_leaves_linked_files_at_their_own_path(self, make_foreign_archive):
        foreign = make_foreign_archive()

        self.restore(foreign)

        with get_session_factory().session() as session:
            row = session.exec(select(File).where(File.is_external)).one()
            assert row.path == EXTERNAL_PATH

    def test_owns_only_the_files_that_travelled(self, make_foreign_archive):
        def seed(env: BackupEnv) -> None:
            with env.new_session() as session:
                build_owned_storage_object(
                    session,
                    namespace=f"data:{env.data_dir}",
                    key=f"{env.data_dir}/never-archived.stl",
                )

        foreign = make_foreign_archive(seed)

        self.restore(foreign)

        backend = get_backend()
        with get_session_factory().session() as session:
            rows = session.exec(
                select(OwnedStorageObject).where(
                    OwnedStorageObject.state == "committed",
                    OwnedStorageObject.object_kind != "backup",
                )
            ).all()
            assert {(Path(row.key).name, row.object_kind) for row in rows} == {
                ("bracket.stl", "artifact"),
                ("1.webp", "thumbnail"),
                ("guide.pdf", "restored"),
            }
            assert all(
                row.provider_ref
                == provider_ref_for_backend(backend, namespace=row.namespace)
                for row in rows
            )

    def test_drops_deletions_the_source_had_authorised(self, make_foreign_archive):
        def seed(env: BackupEnv) -> None:
            with env.new_session() as session:
                session.add(
                    StorageDeleteIntent(
                        backend="local",
                        namespace=f"data:{env.data_dir}",
                        key=f"{env.data_dir}/doomed.stl",
                        object_kind="artifact",
                        token="t",
                        size_bytes=1,
                    )
                )
                session.add(VaultGeneration(activation_run_id="run-of-the-source"))
                session.commit()

        foreign = make_foreign_archive(seed)

        self.restore(foreign)

        with get_session_factory().session() as session:
            assert session.exec(select(StorageDeleteIntent)).all() == []
            assert session.exec(select(VaultGeneration)).all() == []
            anchors = session.exec(select(StoragePublicationLocator)).all()
            assert not any(foreign.source_root in row.key for row in anchors)


class TestCredentials:
    @staticmethod
    def seed(env: BackupEnv) -> None:
        with env.new_session() as session:
            build_printer(session, "Voron", api_key="printer-key")
            build_notification_channel(session, name="hook")
            session.add(
                McpOAuthRecord(key="k", kind=McpOAuthKind.ACCESS, payload='{"a":1}')
            )
            session.commit()

    def test_clears_what_this_installation_cannot_read(
        self, make_foreign_archive, tmp_path
    ):
        foreign = make_foreign_archive(self.seed)

        uploaded = foreign.upload(adapt_paths=True)

        archive = Path(uploaded.meta.path)
        assert "enc:v1:" not in _database_text(archive, tmp_path, skip=set())
        assert _query(
            archive, tmp_path, "SELECT config_json FROM notification_channels"
        ) == [("{}",)]
        assert _query(archive, tmp_path, "SELECT * FROM mcp_oauth_records") == []

    def test_counts_only_credentials_a_person_enters(self, make_foreign_archive):
        foreign = make_foreign_archive(self.seed)

        uploaded = foreign.upload(adapt_paths=True)

        # The printer key, the channel and the OAuth grant; never the
        # installation's own signing secret.
        assert uploaded.adaptation == path_adaptation.AdaptationResult(
            cleared_credentials=3
        )

    def test_keeps_them_when_the_secrets_key_is_the_same(
        self, make_foreign_archive, tmp_path
    ):
        foreign = make_foreign_archive(self.seed, same_secrets_key=True)

        uploaded = foreign.upload(adapt_paths=True)

        assert uploaded.adaptation == path_adaptation.AdaptationResult(
            cleared_credentials=0
        )
        [(api_key,)] = _query(
            Path(uploaded.meta.path), tmp_path, "SELECT api_key FROM printers"
        )
        assert api_key.startswith("enc:v1:")


class TestHostileArchive:
    @pytest.mark.parametrize(
        "key",
        ["/etc/passwd", "{root}/files/../../escape", "{root}/files", 7],
        ids=["outside", "traversal", "the-root-itself", "not-text"],
    )
    def test_refuses_keys_outside_the_declared_folders(self, make_foreign_archive, key):
        foreign = make_foreign_archive()
        if isinstance(key, str):
            key = key.format(root=foreign.source_root)
        foreign.payload = _with_manifest(
            foreign.payload, lambda m: m["files"][0].update(key=key)
        )

        with pytest.raises(RuntimeError, match="backup_restore_key_outside_storage"):
            foreign.upload(adapt_paths=True)

        assert foreign.registered() == []

    def test_refuses_bytes_that_do_not_match_the_manifest(self, make_foreign_archive):
        foreign = make_foreign_archive()
        members: list[str] = []
        _with_manifest(
            foreign.payload, lambda m: members.append(m["files"][0]["member"])
        )
        foreign.payload = _rewritten(
            foreign.payload, members[0], lambda data: b"X" * len(data)
        )

        with pytest.raises(RuntimeError, match="backup_member_hash_mismatch"):
            foreign.upload(adapt_paths=True)

        assert foreign.registered() == []

    def test_refuses_undeclared_members(self, make_foreign_archive):
        foreign = make_foreign_archive()
        foreign.payload = _rewritten(
            foreign.payload, "", lambda data: data, extra="files/smuggled"
        )

        with pytest.raises(RuntimeError, match="backup_manifest_invalid"):
            foreign.upload(adapt_paths=True)

        assert foreign.registered() == []


class TestUploadEndpoint:
    @staticmethod
    def post(client: TestClient, foreign: ForeignArchive, query: str = ""):
        return client.post(
            f"/api/v1/backups/upload{query}",
            headers=backup_admin_headers(foreign.here),
            files={"file": (foreign.filename, foreign.payload, "application/gzip")},
        )

    def test_reports_both_paths_before_adapting(
        self, client: TestClient, make_foreign_archive
    ):
        foreign = make_foreign_archive()

        response = self.post(client, foreign)

        assert response.status_code == 409, response.text
        assert response.json()["detail"] == {
            "code": "backup_library_path_differs",
            "source": {
                "data_dir": f"{foreign.source_root}/files",
                "thumb_dir": f"{foreign.source_root}/thumbs",
            },
            "current": {
                "data_dir": str(foreign.here.data_dir),
                "thumb_dir": str(foreign.here.root / "thumbs"),
            },
        }

    def test_registers_the_adapted_archive(
        self, client: TestClient, make_foreign_archive
    ):
        foreign = make_foreign_archive()

        response = self.post(client, foreign, "?adapt_paths=true")

        assert response.status_code == 201, response.text
        body = response.json()
        assert (body["paths_adapted"], body["cleared_credentials"]) == (True, 0)
        assert foreign.registered() == [foreign.here.backup_dir / foreign.filename]
