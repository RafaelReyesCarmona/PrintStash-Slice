"""Ciclo de vida de los G-code laminados que todavía no se han adjuntado.

El laminado deja su resultado en ``<DATA_DIR>/staging/slicer``. Mientras no se
adjunte a un modelo, ese archivo es temporal y ocupa espacio del volumen, así
que aquí se decide cuándo se descarta:

* al volver a laminar el mismo archivo, el resultado anterior se sustituye;
* al adjuntarlo, la copia temporal se borra;
* al cerrar el laminador sin adjuntar, la interfaz pide descartarlo;
* los que se queden atrás caducan (``SLICER_STAGING_TTL_MINUTES``) y un
  barrido periódico los elimina.

También limita los laminados simultáneos para que pulsar «Volver a laminar»
varias veces no acumule trabajos en el worker.
"""

from __future__ import annotations

import asyncio
import logging
import os
import re
import time
from pathlib import Path

logger = logging.getLogger(__name__)

DEFAULT_TTL_MINUTES = 360
DEFAULT_MAX_CONCURRENT = 2
JANITOR_INTERVAL_SECONDS = 600

# ``<id>_<8 hex>.gcode``: formato con el que se nombran los resultados.
_STAGED_NAME = re.compile(r"^[A-Za-z0-9_-]{1,64}_[0-9a-f]{8}\.gcode$")


def _env_int(name: str, default: int, minimum: int) -> int:
    try:
        value = int(os.getenv(name, "") or default)
    except ValueError:
        return default
    return max(minimum, value)


def data_dir() -> Path:
    return Path(os.getenv("DATA_DIR", "/data"))


def staging_dir() -> Path:
    return data_dir() / "staging" / "slicer"


def _legacy_dir() -> Path:
    """Carpeta donde las versiones anteriores dejaban los resultados."""
    return data_dir() / "staging"


def ttl_seconds() -> int:
    return _env_int("SLICER_STAGING_TTL_MINUTES", DEFAULT_TTL_MINUTES, 1) * 60


def max_concurrent() -> int:
    return _env_int("SLICER_MAX_CONCURRENT", DEFAULT_MAX_CONCURRENT, 1)


def request_timeout() -> float:
    return float(_env_int("SLICER_TIMEOUT_SECONDS", 600, 10))


def safe_id(raw: str) -> str:
    """Reduce un identificador a caracteres seguros para un nombre de archivo."""
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "_", raw or "")[:64].strip("_")
    return cleaned or "model"


def new_output_path(model_id: str, token: str) -> Path:
    directory = staging_dir()
    directory.mkdir(parents=True, exist_ok=True)
    return directory / f"{safe_id(model_id)}_{token}.gcode"


def resolve(filename: str) -> Path | None:
    """Ruta de un resultado temporal por nombre, o ``None`` si no existe."""
    name = Path(filename).name
    if not _STAGED_NAME.match(name):
        return None
    for directory in (staging_dir(), _legacy_dir()):
        candidate = directory / name
        if candidate.is_file():
            return candidate
    return None


def discard(filename: str) -> bool:
    path = resolve(filename)
    if path is None:
        return False
    try:
        path.unlink()
    except FileNotFoundError:
        return False
    return True


def discard_previous(model_id: str, keep: Path) -> int:
    """Borra los resultados anteriores del mismo identificador, salvo ``keep``."""
    pattern = re.compile(rf"^{re.escape(safe_id(model_id))}_[0-9a-f]{{8}}\.gcode$")
    removed = 0
    for directory in (staging_dir(), _legacy_dir()):
        if not directory.is_dir():
            continue
        for entry in directory.iterdir():
            if entry == keep or not pattern.match(entry.name) or not entry.is_file():
                continue
            try:
                entry.unlink()
                removed += 1
            except FileNotFoundError:
                continue
    return removed


def purge_expired(now: float | None = None) -> tuple[int, int]:
    """Elimina los resultados caducados. Devuelve (archivos, bytes liberados)."""
    cutoff = (time.time() if now is None else now) - ttl_seconds()
    files = freed = 0
    for directory in (staging_dir(), _legacy_dir()):
        if not directory.is_dir():
            continue
        for entry in directory.iterdir():
            if not entry.is_file() or not _STAGED_NAME.match(entry.name):
                continue
            try:
                stat = entry.stat()
                if stat.st_mtime > cutoff:
                    continue
                entry.unlink()
            except FileNotFoundError:
                continue
            files += 1
            freed += stat.st_size
    return files, freed


class SliceBusy(Exception):
    """No se puede aceptar otro laminado ahora mismo."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class SliceGate:
    """Un laminado a la vez por archivo y un máximo global de simultáneos."""

    def __init__(self) -> None:
        self._active: set[str] = set()

    def acquire(self, key: str) -> None:
        if key in self._active:
            raise SliceBusy(409, "Ya hay un laminado en curso para este archivo.")
        if len(self._active) >= max_concurrent():
            raise SliceBusy(
                429,
                "El servidor está laminando otros trabajos. Inténtalo de nuevo en unos segundos.",
            )
        self._active.add(key)

    def release(self, key: str) -> None:
        self._active.discard(key)

    @property
    def active(self) -> int:
        return len(self._active)


gate = SliceGate()


async def run_janitor(interval: int = JANITOR_INTERVAL_SECONDS) -> None:
    """Barrido periódico de resultados caducados (se cancela al apagar)."""
    while True:
        try:
            files, freed = await asyncio.to_thread(purge_expired)
            if files:
                logger.info(
                    "slicer staging: %d archivo(s) caducado(s), %d bytes", files, freed
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("slicer staging: fallo al limpiar resultados caducados")
        await asyncio.sleep(interval)
