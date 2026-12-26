#!/usr/bin/env bash
# Arranca PrintStash Slice sin Docker y lo mantiene en primer plano (Ctrl+C lo detiene).
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"

[ -f "$INSTALLED" ] || die "Falta instalar: bash native/install.sh"
if is_running; then
  die "PrintStash ya está en marcha."
fi
for port in "$PRINTSTASH_PORT" "$API_PORT" "$WORKER_PORT"; do
  if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
    die "El puerto $port está ocupado. Elige otro con PRINTSTASH_PORT."
  fi
done

umask 077
mkdir -p "$RUN" "$LOGS" "$RUN/tmp" "$RUN/orca-jobs"
mkdir -p "$PRINTSTASH_DATA" 2>/dev/null && [ -w "$PRINTSTASH_DATA" ] ||
  die "No se puede usar $PRINTSTASH_DATA. Repite la instalación para crear la carpeta de datos."
# Los servicios heredan el bloqueo: si a la sesión anterior la mataron, se espera
# a que su API cierre la base de datos antes de abrirla otra vez.
exec 9>"$RUN/lock"
flock -w 60 9 || die "La sesión anterior sigue cerrándose. Espera un momento y vuelve a intentarlo."
echo $$ > "$RUN/pid"

children=()
cleanup() {
  trap - EXIT
  trap '' HUP INT TERM
  [ ${#children[@]} -eq 0 ] || kill -TERM "${children[@]}" 2>/dev/null || true
  wait || true
  rm -f "$RUN/pid"
}
trap cleanup EXIT
trap 'exit 0' HUP INT TERM

# Cada servicio muere con este script aunque lo maten sin avisar (Pinokio usa SIGKILL).
service() {
  local name=$1
  shift
  setpriv --pdeathsig TERM "$@" >"$LOGS/$name.log" 2>&1 &
  children+=($!)
}

wait_for() {
  local name=$1 url=$2 attempt
  for attempt in $(seq 240); do
    curl -fsS -o /dev/null --noproxy '*' "$url" 2>/dev/null && return
    kill -0 "${children[-1]}" 2>/dev/null || break
    sleep 0.5
  done
  tail -n 30 "$LOGS/$name.log" >&2
  die "$name no ha arrancado. Registro completo: $LOGS/$name.log"
}

export PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
python=$APP/backend/.venv/bin/python

# --- Laminado: main.py solo prepara los perfiles y llama al ejecutable de OrcaSlicer.
cd "$APP/orca-worker"
service orcaslicer env \
  TMPDIR="$RUN/tmp" \
  ORCA_LOCAL_ONLY=1 \
  APPIMAGE_EXTRACT_AND_RUN=1 \
  ORCA_BIN="${ORCA_BIN:-$(cat "$INSTALLED")}" \
  ORCA_PROFILES_DIR="$TOOLS/profiles-db" \
  ORCA_CUSTOM_PROFILES_DIR="$PRINTSTASH_DATA/custom_profiles" \
  ORCA_SCRIPTS_DIR="${ORCA_SCRIPTS_DIR:-$APP/orca-worker/post_scripts}" \
  ORCA_SCRIPT_PYTHON="$TOOLS/python3.12" \
  ORCA_TEMP_DIR="$RUN/orca-jobs" \
  "$python" -m uvicorn main:app --host 127.0.0.1 --port "$WORKER_PORT" --no-access-log
wait_for orcaslicer "http://127.0.0.1:$WORKER_PORT/scripts"

# --- API. Los límites son los de docker-compose.yml.
export DATA_DIR=$PRINTSTASH_DATA VAULT_DATA_ROOT=$PRINTSTASH_DATA
export ORCA_WORKER_URL=http://127.0.0.1:$WORKER_PORT
export VAULT_SETUP_MODE=${VAULT_SETUP_MODE:-trusted_network}
export VAULT_ANALYTICS_URL=${VAULT_ANALYTICS_URL-duckdb:///analytics/prints.duckdb}
export VAULT_MAX_UPLOAD_MB=${VAULT_MAX_UPLOAD_MB:-4096}
export VAULT_MESH_MAX_LOAD_MB=${VAULT_MESH_MAX_LOAD_MB:-4096}
export VAULT_MAX_ARCHIVE_UNCOMPRESSED_MB=${VAULT_MAX_ARCHIVE_UNCOMPRESSED_MB:-10240}
export VAULT_CAMERA_GATEWAY_URL=${VAULT_CAMERA_GATEWAY_URL-}
cd "$APP/backend"
"$python" -m app.db.migrate >"$LOGS/migrate.log" 2>&1 || {
  tail -n 30 "$LOGS/migrate.log" >&2
  die "No se pudo preparar la base de datos. Registro completo: $LOGS/migrate.log"
}
service api "$python" -m uvicorn app.main:app --host 127.0.0.1 --port "$API_PORT" --no-access-log --proxy-headers
wait_for api "http://127.0.0.1:$API_PORT/api/v1/health"

# --- Web: la configuración de nginx de la imagen, con las rutas de esta instalación.
sed -e "s|http://api:8000|http://127.0.0.1:$API_PORT|" \
  -e "s|listen 3000;|listen $PRINTSTASH_BIND:$PRINTSTASH_PORT;|" \
  -e "s|/usr/share/nginx/html|$APP/frontend/dist|" \
  -e "s|/etc/nginx/security-headers.conf|$APP/frontend/security-headers.conf|" \
  -e "s|\${NGINX_CLIENT_MAX_BODY_SIZE}|$((VAULT_MAX_UPLOAD_MB + 16))m|" \
  "$APP/frontend/nginx.conf" >"$RUN/nginx-server.conf"
sed -e "s|/tmp/printstash-|$RUN/|" "$APP/backend/unified/nginx.conf" >"$RUN/nginx.conf"
service nginx nginx -e stderr -c "$RUN/nginx.conf" -g 'daemon off;'
web_host=$PRINTSTASH_BIND
[ "$web_host" != 0.0.0.0 ] || web_host=127.0.0.1
wait_for nginx "http://$web_host:$PRINTSTASH_PORT/api/v1/health"

printf '\nPRINTSTASH-READY http://localhost:%s\n' "$PRINTSTASH_PORT"
echo "Datos: $PRINTSTASH_DATA   Registros: $LOGS"

# Si cae uno, se detienen todos: a medias, la aplicación engaña.
wait -n "${children[@]}" || true
die "Un servicio se ha detenido. Revisa los registros en $LOGS"
