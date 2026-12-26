import json, re, os, shlex, signal, subprocess, tempfile, threading, time, uuid, zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel
import shutil

app = FastAPI(title="PrintStash OrcaSlicer Worker")

if os.getenv("ORCA_LOCAL_ONLY") == "1":
    # Sin contenedor, el worker escucha en el equipo del usuario: sin CORS y con
    # el Host comprobado, una página web cualquiera no puede darle órdenes.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

PROFILES_DIR = Path(os.getenv("ORCA_PROFILES_DIR", "/opt/profiles-db"))
CUSTOM_PROFILES_DIR = Path(os.getenv("ORCA_CUSTOM_PROFILES_DIR", "/data/custom_profiles"))
ORCA_BIN = os.getenv("ORCA_BIN", "/opt/orcaslicer-bin/AppRun")
# StepWeave se distribuye compilado para CPython 3.12.
SCRIPT_PYTHON = os.getenv("ORCA_SCRIPT_PYTHON", "python3")
TEMP_DIR = Path(os.getenv("ORCA_TEMP_DIR", "/tmp/orca_jobs"))

TEMP_DIR.mkdir(parents=True, exist_ok=True)
(CUSTOM_PROFILES_DIR / "filament").mkdir(parents=True, exist_ok=True)
(CUSTOM_PROFILES_DIR / "process").mkdir(parents=True, exist_ok=True)

SCRIPTS_DIR = Path(os.getenv("ORCA_SCRIPTS_DIR", "/opt/orca/post_scripts"))
SCRIPTS_DIR.mkdir(parents=True, exist_ok=True)


def _env_int(name: str, default: int, minimum: int) -> int:
    try:
        return max(minimum, int(os.getenv(name, "") or default))
    except ValueError:
        return default


# Laminados simultáneos y tiempo máximo de cada uno. Un trabajo que se cuelga o
# que el usuario repite sin parar no debe acumular procesos ni carpetas.
MAX_CONCURRENT_JOBS = _env_int("ORCA_MAX_CONCURRENT_JOBS", 2, 1)
SLICE_TIMEOUT_S = _env_int("ORCA_SLICE_TIMEOUT_S", 590, 10)
STALE_JOB_SECONDS = _env_int("ORCA_STALE_JOB_MINUTES", 60, 1) * 60
SWEEP_INTERVAL_S = 600

_JOB_SLOTS = threading.BoundedSemaphore(MAX_CONCURRENT_JOBS)
_ACTIVE_JOBS: set[str] = set()
_ACTIVE_LOCK = threading.Lock()


def sweep_job_dirs(max_age_s: Optional[float] = None) -> int:
    """Elimina carpetas de trabajo olvidadas en TEMP_DIR (sin tocar las activas).

    Con ``max_age_s=None`` borra todas las inactivas: es lo que se hace al
    arrancar, cuando no puede haber ningún laminado en marcha.
    """
    removed = 0
    now = time.time()
    with _ACTIVE_LOCK:
        active = set(_ACTIVE_JOBS)
    for entry in TEMP_DIR.iterdir():
        if entry.name in active:
            continue
        try:
            if max_age_s is not None and now - entry.stat().st_mtime < max_age_s:
                continue
        except FileNotFoundError:
            continue
        if entry.is_dir():
            shutil.rmtree(entry, ignore_errors=True)
        else:
            entry.unlink(missing_ok=True)
        removed += 1
    # xvfb-run deja sus carpetas de autenticación si se interrumpe a la fuerza.
    for leftover in Path(tempfile.gettempdir()).glob("xvfb-run.*"):
        try:
            if max_age_s is None or now - leftover.stat().st_mtime >= max_age_s:
                shutil.rmtree(leftover, ignore_errors=True)
        except FileNotFoundError:
            continue
    return removed


def _janitor_loop() -> None:
    while True:
        time.sleep(SWEEP_INTERVAL_S)
        try:
            sweep_job_dirs(STALE_JOB_SECONDS)
        except Exception:
            pass


sweep_job_dirs(None)
threading.Thread(target=_janitor_loop, name="orca-job-janitor", daemon=True).start()


def run_with_timeout(cmd: List[str], timeout: float) -> subprocess.CompletedProcess:
    """Ejecuta ``cmd`` y, si se pasa de tiempo, mata todo su grupo de procesos.

    ``xvfb-run`` lanza Xvfb y OrcaSlicer como hijos; matar solo al padre dejaría
    al laminador consumiendo CPU sin que nadie espere su resultado.
    """
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )
    try:
        out, err = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.communicate()
        raise
    return subprocess.CompletedProcess(cmd, proc.returncode, out, err)

_PROFILES_CACHE: Optional[Dict[str, List[Dict[str, Any]]]] = None


class SliceRequest(BaseModel):
    model_path: str
    output_gcode_path: str
    printer_profile: str
    filament_profile: str
    process_profile: str
    overrides: Dict[str, Any] = {}
    post_process_script: Optional[str] = None
    stepweave_config: Optional[Dict[str, Any]] = None

class InspectProfileRequest(BaseModel):
    printer_profile: str
    filament_profile: str
    process_profile: str


class SaveCustomProfileRequest(BaseModel):
    category: str
    name: str
    base_profile: str
    overrides: dict[str, Any] = {}
    mode: str = "create"
    profile_id: str | None = None
    associated_filament_id: str | None = None
    associated_filament_name: str | None = None


def flatten_profile_json(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Desempaqueta el formato versionado {'settings': {key: {ver: val}}} a un dict plano de OrcaSlicer."""
    if "settings" not in raw or not isinstance(raw["settings"], dict):
        return dict(raw)

    flat: Dict[str, Any] = {}
    if "name" in raw and raw["name"]:
        flat["name"] = raw["name"]

    for key, ver_map in raw["settings"].items():
        if not isinstance(ver_map, dict):
            if ver_map is not None:
                flat[key] = ver_map
            continue
        # Ordenar versiones semánticas ("2.2.0", "2.3.2", "2.5.0") y tomar el último valor no None
        chosen = None
        for ver in sorted(ver_map.keys(), key=lambda s: [int(p) if p.isdigit() else 0 for p in s.split(".")]):
            if ver_map[ver] is not None:
                chosen = ver_map[ver]
        if chosen is not None:
            flat[key] = chosen

    return flat


def build_profiles_cache(force: bool = False) -> Dict[str, List[Dict[str, Any]]]:
    global _PROFILES_CACHE
    if _PROFILES_CACHE is not None and not force:
        return _PROFILES_CACHE

    printers, filaments, processes = [], [], []
    roots = [PROFILES_DIR / "profiles" / "orcaslicer", CUSTOM_PROFILES_DIR]

    for root in roots:
        if not root.exists():
            continue
        is_custom = (root == CUSTOM_PROFILES_DIR)
        for p in root.rglob("*.json"):
            if any(part.startswith("_") for part in p.relative_to(root).parts):
                continue

            try:
                raw_file = json.loads(p.read_text(encoding="utf-8"))
                raw = flatten_profile_json(raw_file)
            except Exception:
                continue

            if raw.get("instantiation") == "false":
                continue

            rel = f"custom/{p.relative_to(CUSTOM_PROFILES_DIR)}" if is_custom else str(p.relative_to(PROFILES_DIR))
            rel = rel.replace("\\", "/")
            parts = rel.split("/")
            brand = "Custom" if is_custom else (parts[2] if len(parts) > 2 else "Generic")

            item = {
                "id": rel,
                "name": raw.get("name", p.stem),
                "brand": brand,
                "is_custom": is_custom,
                "compatible_printers": raw.get("compatible_printers", []),
                "associated_filament_id": raw.get("associated_filament_id") or raw_file.get("associated_filament_id"),
                "associated_filament_name": raw.get("associated_filament_name") or raw_file.get("associated_filament_name"),
            }

            if "/machine/" in rel:
                printers.append(item)
            elif "/filament/" in rel or rel.startswith("custom/filament/"):
                filaments.append(item)
            elif "/process/" in rel or "/print/" in rel or rel.startswith("custom/process/"):
                processes.append(item)

    _PROFILES_CACHE = {
        "printers": sorted(printers, key=lambda x: (x["brand"], x["name"])),
        "filaments": sorted(filaments, key=lambda x: (x["brand"], x["name"])),
        "processes": sorted(processes, key=lambda x: (x["brand"], x["name"])),
    }
    return _PROFILES_CACHE


_ALL_JSON_BY_NAME: Optional[Dict[str, Path]] = None


def get_json_index() -> Dict[str, Path]:
    global _ALL_JSON_BY_NAME
    if _ALL_JSON_BY_NAME is not None:
        return _ALL_JSON_BY_NAME
    idx: Dict[str, Path] = {}
    root = PROFILES_DIR / "profiles" / "orcaslicer"
    if root.exists():
        for p in root.rglob("*.json"):
            idx[p.stem] = p
            try:
                d = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(d.get("name"), str) and d["name"]:
                    idx[d["name"]] = p
            except Exception:
                pass
    _ALL_JSON_BY_NAME = idx
    return idx


def resolve_inherited_profile(profile_rel_path: str) -> Dict[str, Any]:
    clean_rel = profile_rel_path.removeprefix("/opt/profiles-db/").lstrip("/")
    target_path = PROFILES_DIR / clean_rel
    if not target_path.exists():
        raise FileNotFoundError(f"Perfil no encontrado: {profile_rel_path}")

    raw_file = json.loads(target_path.read_text(encoding="utf-8"))
    data = flatten_profile_json(raw_file)

    parent_name = data.get("inherits")
    if parent_name:
        idx = get_json_index()
        parent_file = idx.get(parent_name)
        if not parent_file:
            for k, p in idx.items():
                if k.lower() == parent_name.lower():
                    parent_file = p
                    break
        if parent_file and parent_file != target_path:
            parent_rel = str(parent_file.relative_to(PROFILES_DIR)).replace("\\", "/")
            merged = resolve_inherited_profile(parent_rel)
            merged.update(data)
            data = merged

    data.pop("inherits", None)
    return data


def resolve_any_profile(profile_rel_path: str) -> Dict[str, Any]:
    if profile_rel_path.startswith("custom/"):
        custom_path = CUSTOM_PROFILES_DIR / profile_rel_path.removeprefix("custom/")
        if not custom_path.exists():
            raise FileNotFoundError(f"Perfil personalizado no encontrado: {profile_rel_path}")
        return json.loads(custom_path.read_text(encoding="utf-8"))
    return resolve_inherited_profile(profile_rel_path)

EXCLUDED_PRESET_KEYS = {
    "inherits",
    "inherits_group",
    "compatible_printers",
    "compatible_printers_condition",
    "compatible_prints",
    "compatible_prints_condition",
    "compatible_machine_expression_group",
    "compatible_process_expression_group",
    "different_settings_to_system",
    "print_compatible_printers",
    "default_filament_profile",
    "default_print_profile",
    "instantiation",
}

PROJECT_SETTINGS = "Metadata/project_settings.config"


def without_embedded_scripts(model_path: str, job_dir: Path) -> str:
    """Devuelve el modelo sin los scripts de post-proceso guardados en su proyecto.

    OrcaSlicer CLI rechaza (-19) un 3MF que los lleve, aunque estén vacíos. No se
    desactiva esa comprobación: un modelo descargado no debe traer comandos. El
    post-proceso que elige el usuario se ejecuta aparte, después de laminar.
    """
    if Path(model_path).suffix.lower() != ".3mf":
        return model_path
    try:
        with zipfile.ZipFile(model_path) as source:
            settings = json.loads(source.read(PROJECT_SETTINGS))
            if not settings.get("post_process"):
                return model_path
            settings["post_process"] = []
            cleaned = job_dir / "model.3mf"
            with zipfile.ZipFile(cleaned, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as target:
                for item in source.infolist():
                    if item.filename == PROJECT_SETTINGS:
                        target.writestr(PROJECT_SETTINGS, json.dumps(settings))
                        continue
                    with source.open(item) as reader, target.open(item.filename, "w", force_zip64=True) as writer:
                        shutil.copyfileobj(reader, writer)
            return str(cleaned)
    except (KeyError, ValueError, AttributeError, zipfile.BadZipFile):
        # Sin ajustes de proyecto, o ilegible: que decida OrcaSlicer.
        return model_path


def sanitize_orca_json(data: Dict[str, Any]) -> Dict[str, Any]:
    """Limpia valores None y claves de herencia/catálogo incompatibles con CLI."""
    cleaned: Dict[str, Any] = {}
    for k, v in data.items():
        if v is None or k in EXCLUDED_PRESET_KEYS:
            continue
        if isinstance(v, list):
            cleaned[k] = [str(item) for item in v if item is not None]
        elif isinstance(v, bool):
            cleaned[k] = "1" if v else "0"
        elif isinstance(v, (int, float)):
            cleaned[k] = str(v)
        else:
            cleaned[k] = v
    return cleaned

@app.get("/scripts")
def list_scripts():
    SCRIPTS_DIR.mkdir(parents=True, exist_ok=True)
    items = []
    for f in sorted(SCRIPTS_DIR.iterdir()):
        if f.is_file() and f.suffix in (".py", ".sh", ".pl"):
            desc = ""
            try:
                for line in f.read_text(encoding="utf-8", errors="ignore").splitlines()[:8]:
                    if "DESC:" in line:
                        desc = line.split("DESC:", 1)[1].strip()
                        break
            except Exception:
                pass
            items.append({"name": f.name, "description": desc})
    return {"scripts": items}

@app.get("/brands")
def list_brands():
    """Devuelve solo la lista de fabricantes disponibles (respuesta instantánea < 2KB)."""
    cache = build_profiles_cache()
    brands = sorted({p["brand"] for p in cache["printers"] if p["brand"] != "Custom"})
    return {"brands": brands}

@app.get("/profiles")
def list_profiles(brand: Optional[str] = Query(None), printer_name: Optional[str] = Query(None)):
    """Devuelve solo los perfiles de un fabricante (y compatibles con la impresora si se indica)."""
    cache = build_profiles_cache()
    
    # Si no se pasa marca, devolver solo el primer fabricante (ej. Bambu Lab o Anycubic) para no saturar el navegador
    if not brand:
        all_brands = sorted({p["brand"] for p in cache["printers"]})
        brand = "Bambu Lab" if "Bambu Lab" in all_brands else (all_brands[0] if all_brands else "")

    printers = [x for x in cache["printers"] if x["brand"] == brand or x["is_custom"]]
    filaments = [x for x in cache["filaments"] if x["brand"] == brand or x["brand"] == "Generic" or x["is_custom"]]
    processes = [x for x in cache["processes"] if x["brand"] == brand or x["is_custom"]]

    # Filtrado fino por modelo de impresora en el servidor
    if printer_name:
        # Extraer modelo base (ej: "Bambu Lab P1S 0.4 nozzle" -> "BBL P1S" o "P1S")
        model_tokens = [t for t in printer_name.replace("nozzle", "").split() if len(t) > 1 and t != brand]
        
        def matches_printer(item: Dict[str, Any]) -> bool:
            if item["is_custom"]:
                return True
            comp = item.get("compatible_printers", [])
            if comp:
                return printer_name in comp
            # Si compatible_printers está vacío, comprobar coincidencia en el nombre del perfil (ej. "@BBL P1S")
            if "@" in item["name"] and model_tokens:
                suffix = item["name"].split("@", 1)[1]
                return any(tok in suffix for tok in model_tokens)
            return True

        filaments = [f for f in filaments if matches_printer(f)]
        processes = [p for p in processes if matches_printer(p)]

    return {
        "brand": brand,
        "printers": printers,
        "filaments": filaments,
        "processes": processes,
    }



@app.post("/profiles/inspect")
def inspect_profiles(req: InspectProfileRequest):
    try:
        proc = resolve_any_profile(req.process_profile)
        fil = resolve_any_profile(req.filament_profile)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    keys_of_interest = [
        "layer_height", "initial_layer_print_height", "wall_loops", "top_shell_layers",
        "bottom_shell_layers", "seam_position", "alternate_extra_wall",
        "sparse_infill_density", "sparse_infill_pattern",
        "outer_wall_speed", "inner_wall_speed", "sparse_infill_speed", "travel_speed",
        "enable_support", "support_type", "support_threshold_angle", "support_on_build_plate_only",
        "support_top_z_distance", "support_interface_pattern",
        "brim_type", "brim_width",
        "nozzle_temperature", "nozzle_temperature_initial_layer",
        "hot_plate_temp", "hot_plate_temp_initial_layer", "filament_flow_ratio",
    ]

    merged = {**proc, **fil}
    extracted = {}
    for k in keys_of_interest:
        if k in merged:
            val = merged[k][0] if isinstance(merged[k], list) else merged[k]
            if val is not None and str(val) != "nil":
                extracted[k] = val
    return {"values": extracted}


@app.post("/profiles/save")
def save_custom_profile(req: SaveCustomProfileRequest):
    if req.category not in ("filament", "process"):
        raise HTTPException(status_code=400, detail="Categoría inválida")

    category_dir = (CUSTOM_PROFILES_DIR / req.category).resolve()
    category_dir.mkdir(parents=True, exist_ok=True)

    # 1. Determinar archivo destino (sobrescribir si es update en custom, o crear nuevo)
    if req.mode == "update" and req.profile_id:
        rel_path = req.profile_id.removeprefix("custom/")
        out_path = (CUSTOM_PROFILES_DIR / rel_path).resolve()
        if not str(out_path).startswith(str(category_dir)) or not out_path.is_file():
            raise HTTPException(
                status_code=403,
                detail="Solo se pueden actualizar perfiles personalizados existentes.",
            )
    else:
        safe_filename = (
            "".join(c if c.isalnum() or c in " _-@." else "_" for c in req.name).strip()
            + ".json"
        )
        out_path = (category_dir / safe_filename).resolve()

    # 2. Cargar datos base (del propio archivo si es update, o de base_profile si es create)
    try:
        if req.mode == "update" and out_path.is_file():
            base_data = json.loads(out_path.read_text(encoding="utf-8"))
        else:
            base_data = resolve_any_profile(req.base_profile)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    base_data.update(req.overrides)
    base_data["name"] = req.name

    # Guardar vínculo con filamento si viene en el payload
    if req.associated_filament_id:
        base_data["associated_filament_id"] = req.associated_filament_id
    if req.associated_filament_name:
        base_data["associated_filament_name"] = req.associated_filament_name

    out_path.write_text(json.dumps(base_data, indent=2, ensure_ascii=False), encoding="utf-8")

    # Refrescar caché para que el perfil actualizado/nuevo aparezca inmediatamente
    build_profiles_cache(force=True)

    rel_id = f"custom/{req.category}/{out_path.name}"
    return {
        "status": "saved",
        "id": rel_id,
        "name": req.name,
        "is_custom": True,
        "associated_filament_id": base_data.get("associated_filament_id"),
        "associated_filament_name": base_data.get("associated_filament_name"),
    }


@app.delete("/profiles")
def delete_custom_profile(category: str, profile_id: str):
    if category not in ("filament", "process"):
        raise HTTPException(status_code=400, detail="Categoría inválida")

    category_dir = (CUSTOM_PROFILES_DIR / category).resolve()
    rel_path = profile_id.removeprefix("custom/")
    target_path = (CUSTOM_PROFILES_DIR / rel_path).resolve()

    if not str(target_path).startswith(str(category_dir)) or not target_path.is_file():
        raise HTTPException(
            status_code=403,
            detail="Solo se pueden eliminar perfiles personalizados guardados.",
        )

    target_path.unlink()
    build_profiles_cache(force=True)

    return {"status": "deleted", "id": profile_id}


@app.post("/slice")
def slice_model(req: SliceRequest):
    if not _JOB_SLOTS.acquire(blocking=False):
        raise HTTPException(
            status_code=429,
            detail="El worker ya está laminando el máximo de trabajos simultáneos.",
            headers={"Retry-After": "5"},
        )
    job_id = str(uuid.uuid4())
    job_dir = TEMP_DIR / job_id
    with _ACTIVE_LOCK:
        _ACTIVE_JOBS.add(job_id)
    try:
        job_dir.mkdir(parents=True, exist_ok=True)
        return _run_slice(req, job_id, job_dir)
    finally:
        # Éxito o error: la carpeta de trabajo (perfiles fusionados, logs,
        # G-code intermedio) nunca debe quedarse en el contenedor.
        with _ACTIVE_LOCK:
            _ACTIVE_JOBS.discard(job_id)
        shutil.rmtree(job_dir, ignore_errors=True)
        _JOB_SLOTS.release()


def _run_slice(req: SliceRequest, job_id: str, job_dir: Path):
    try:
        printer_data = resolve_any_profile(req.printer_profile)
        filament_data = resolve_any_profile(req.filament_profile)
        process_data = resolve_any_profile(req.process_profile)
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))

    filament_keys = {
        "nozzle_temperature", "nozzle_temperature_initial_layer", "hot_plate_temp", 
        "hot_plate_temp_initial_layer", "infill_multilines", "filament_flow_ratio",
        "sparse_infill_density", "infill_wall_overlap", "top_bottom_infill_wall_overlap"
    }
    for k, v in req.overrides.items():
        if k in filament_keys:
            filament_data[k] = [str(v)]
            if k == "nozzle_temperature" and "nozzle_temperature_initial_layer" not in req.overrides:
                filament_data["nozzle_temperature_initial_layer"] = [str(v)]
            if k == "hot_plate_temp" and "hot_plate_temp_initial_layer" not in req.overrides:
                filament_data["hot_plate_temp_initial_layer"] = [str(v)]
        elif k == "infill_multilines":
            multilines = max(1, min(10, int(float(v))))
            process_data["infill_multilines"] = str(multilines)
        elif k in ("sparse_infill_density", "infill_wall_overlap", "top_bottom_infill_wall_overlap"):
            val_str = str(v).strip()
            process_data[k] = val_str if val_str.endswith("%") else f"{val_str}%"
        else:
            process_data[k] = str(v)

    # Limpiar metadatos propios de la interfaz antes de pasar el JSON a OrcaSlicer CLI
    for meta_key in ("associated_filament_id", "associated_filament_name", "is_custom"):
        process_data.pop(meta_key, None)
        filament_data.pop(meta_key, None)


    # Metadatos obligatorios para que OrcaSlicer CLI valide los perfiles fusionados
    printer_data["type"] = "machine"
    printer_data["from"] = "User"
    printer_data["name"] = printer_data.get("name", "Custom Printer")
    # Asegurar diámetro de boquilla si el perfil base no lo incluyó
    if "nozzle_diameter" not in printer_data:
        printer_data["nozzle_diameter"] = ["0.4"]

    filament_data["type"] = "filament"
    filament_data["from"] = "User"
    filament_data["name"] = filament_data.get("name", "Custom Filament")

    process_data["type"] = "process"
    process_data["from"] = "User"
    process_data["name"] = process_data.get("name", "Custom Process")

    merged_printer = job_dir / "printer.json"
    merged_filament = job_dir / "filament.json"
    merged_process = job_dir / "process.json"

    printer_data = sanitize_orca_json(printer_data)
    filament_data = sanitize_orca_json(filament_data)
    process_data = sanitize_orca_json(process_data)

    # Forzar G92 E0 siempre en los gcodes de cambio de capa para evitar error -51 con extrusión relativa
    for gcode_key in ("before_layer_change_gcode", "layer_gcode"):
        cur_gcode = str(printer_data.get(gcode_key, ""))
        if "G92 E0" not in cur_gcode:
            printer_data[gcode_key] = (cur_gcode + "\nG92 E0").strip()

    merged_printer.write_text(json.dumps(printer_data, indent=2), encoding="utf-8")
    merged_filament.write_text(json.dumps(filament_data, indent=2), encoding="utf-8")
    merged_process.write_text(json.dumps(process_data, indent=2), encoding="utf-8")

    job_out_dir = job_dir / "out"
    job_out_dir.mkdir(parents=True, exist_ok=True)

    orca_data_dir = job_dir / "datadir"
    orca_data_dir.mkdir(parents=True, exist_ok=True)
    orca_log_file = job_dir / "orca.log"

    cmd = [
        "xvfb-run", "-a", ORCA_BIN,
        "--datadir", str(orca_data_dir),
        "--logfile", str(orca_log_file),
        "--debug", "4",
        "--no-check",
        "--allow-newer-file",
        "--ensure-on-bed",
        "--arrange", "1",
        "--slice", "0",
        "--export-statistics",
        "--load-settings", f"{merged_printer};{merged_process}",
        "--load-filaments", str(merged_filament),
        "--before-layer-change-gcode", printer_data["before_layer_change_gcode"],
        "--outputdir", str(job_out_dir),
        without_embedded_scripts(req.model_path, job_dir),
    ]

    try:
        result = run_with_timeout(cmd, SLICE_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise HTTPException(
            status_code=504,
            detail=f"El laminado superó el tiempo máximo de {SLICE_TIMEOUT_S} s y se canceló.",
        )
    generated_gcodes = list(job_out_dir.glob("*.gcode"))

    if result.returncode != 0 or not generated_gcodes:
        log_content = orca_log_file.read_text(encoding="utf-8", errors="ignore")[-1500:] if orca_log_file.exists() else ""
        raise HTTPException(
            status_code=500,
            detail=f"CLI code {result.returncode} | LOG: {log_content} | STDOUT: {result.stdout}",
        )

    local_gcode = str(generated_gcodes[0])

    if req.post_process_script:
        parts = shlex.split(req.post_process_script)
        script_name = Path(parts[0]).name
        script_args = parts[1:]
        script_path = SCRIPTS_DIR / script_name
        if not script_path.exists():
            raise HTTPException(status_code=404, detail=f"Script no encontrado: {script_name}")

        before_files = set(job_out_dir.glob("*.gcode"))
        before_mtime = os.path.getmtime(local_gcode)

        runner = SCRIPT_PYTHON if script_path.suffix == ".py" else "bash"
        env = os.environ.copy()
        env["SLIC3R_PP_OUTPUT_NAME"] = local_gcode

        post_res = subprocess.run(
            [runner, str(script_path), *script_args, local_gcode],
            capture_output=True,
            text=True,
            cwd=str(job_out_dir),
            env=env,
            timeout=120,
        )
        if post_res.returncode != 0:
            raise HTTPException(
                status_code=500,
                detail=f"Error en post-proceso {script_name}: {post_res.stderr or post_res.stdout}",
            )

        # Detectar si el script creó un nuevo .gcode (ej. con -outputFilePostfix) o modificó local_gcode in-place
        after_files = set(job_out_dir.glob("*.gcode"))
        new_files = [f for f in (after_files - before_files) if f.stat().st_size > 0]
        if new_files:
            local_gcode = str(max(new_files, key=lambda f: f.stat().st_mtime))
        elif not os.path.exists(local_gcode) or os.path.getsize(local_gcode) == 0:
            raise HTTPException(
                status_code=500,
                detail=f"El script {script_name} dejó el G-code vacío. Salida: {post_res.stdout}",
            )

    # Mover el G-code resultante (ya post-procesado) a la ruta final solicitada por PrintStash
    os.makedirs(os.path.dirname(req.output_gcode_path), exist_ok=True)
    shutil.move(local_gcode, req.output_gcode_path)
    os.chmod(req.output_gcode_path, 0o644)


    # Si OrcaSlicer generó estadísticas JSON (tiempo de impresión, gramos de filamento), leerlas
    stats = {}
    stat_files = list(job_out_dir.glob("*.statistics.json"))
    if stat_files:
        try:
            stats = json.loads(stat_files[0].read_text(encoding="utf-8"))
        except Exception:
            pass

    return {
        "status": "success",
        "job_id": job_id,
        "gcode_path": req.output_gcode_path,
        "statistics": stats,
    }

