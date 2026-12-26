# Rutas y ajustes que comparten install.sh, start.sh y stop.sh.
set -euo pipefail

# Dentro del disco de Linux: en WSL2, /mnt/c es lento y no conserva permisos ni
# enlaces, que la biblioteca necesita para no duplicar ni perder archivos.
PRINTSTASH_HOME=${PRINTSTASH_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/printstash-slice}
PRINTSTASH_DATA=${PRINTSTASH_DATA:-$PRINTSTASH_HOME/data}
PRINTSTASH_PORT=${PRINTSTASH_PORT:-3030}
PRINTSTASH_BIND=${PRINTSTASH_BIND:-127.0.0.1}
API_PORT=${PRINTSTASH_API_PORT:-$((PRINTSTASH_PORT + 1))}
WORKER_PORT=${PRINTSTASH_WORKER_PORT:-$((PRINTSTASH_PORT + 2))}

APP=$PRINTSTASH_HOME/app
TOOLS=$PRINTSTASH_HOME/tools
RUN=$PRINTSTASH_HOME/run
LOGS=$PRINTSTASH_HOME/logs
INSTALLED=$PRINTSTASH_HOME/.installed
# Tu propio StepWeave en Python; si existe, sustituye al módulo compilado del repositorio.
STEPWEAVE_SOURCE=$PRINTSTASH_HOME/stepweave_bricklayers.py
# El ejecutable de OrcaSlicer: el descargado, o uno propio (ORCA_BIN=/ruta/al/ejecutable).
ORCA_BUNDLED=$TOOLS/orcaslicer/AppRun

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nPRINTSTASH-FALLO: %s\n' "$*" >&2; exit 1; }

# Como root, nginx cambia de usuario y no puede leer esta carpeta.
[ "$(id -u)" != 0 ] || die "Ejecútalo con tu usuario normal, sin sudo (la contraseña se pide cuando hace falta)."

# Tras un corte, otro programa puede haber heredado el número guardado.
is_running() {
  [ -f "$RUN/pid" ] && grep -qa 'start\.sh' "/proc/$(cat "$RUN/pid")/cmdline" 2>/dev/null
}
