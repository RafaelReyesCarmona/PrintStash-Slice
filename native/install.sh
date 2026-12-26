#!/usr/bin/env bash
# Instala PrintStash Slice sin Docker en Linux o WSL2 (Ubuntu 24.04 o posterior).
# Se puede repetir: actualiza el código y reutiliza lo ya descargado.
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

UV_VERSION=0.13.9
NODE_CHANNEL=latest-v24.x
ORCA_URL=https://github.com/RafaelReyesCarmona/OrcaSlicer_Post-processing_view/releases/download/V2.6.0-dev_PostScript_View/OrcaSlicer_Linux_AppImage_Ubuntu2404_V2.6.0-dev.AppImage
ORCA_SHA256=7ec469c4e728bf42f3cf305e0509608fb1c00a8fccb070d0089c6bee01491181
PROFILES_URL=https://github.com/SimplyPrint/slicer-profiles-db

APT_PACKAGES=(
  ca-certificates curl git rsync xz-utils
  # El motor de OrcaSlicer, sin pantalla.
  xvfb xauth libgtk-3-0t64 libgl1 libglx-mesa0 libegl1 libglu1-mesa
  libwebkit2gtk-4.1-0 libosmesa6 libnss3 libxss1 libasound2t64 libgomp1
  # El servidor web; bsdtar abre los RAR.
  nginx-light libarchive-tools
)

check_system() {
  [ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || die "Hace falta Linux o WSL2 en un equipo x86-64."
  command -v apt-get >/dev/null || die "El instalador solo admite Ubuntu 24.04 (o posterior) y derivadas."
  local glibc
  glibc=$(getconf GNU_LIBC_VERSION | cut -d' ' -f2)
  [ "$(printf '%s\n' 2.39 "$glibc" | sort -V | head -1)" = 2.39 ] ||
    die "OrcaSlicer necesita Ubuntu 24.04 o posterior (glibc 2.39; aquí hay $glibc)."
  local folder
  for folder in "$PRINTSTASH_HOME" "$PRINTSTASH_DATA"; do
    case "$folder" in
      /mnt/[a-z]/*) die "$folder está en el disco de Windows. Usa una carpeta de Linux." ;;
      /*) ;;
      *) die "La ruta debe ser absoluta: $folder" ;;
    esac
  done
  if is_running; then
    die "PrintStash está en marcha. Detenlo antes con: bash native/stop.sh"
  fi
}

# En WSL, Windows ya da acceso a root sin contraseña al dueño de la distribución.
as_root() {
  if [ -n "${WSL_DISTRO_NAME:-}" ] && wsl.exe -d "$WSL_DISTRO_NAME" -u root --exec true </dev/null &>/dev/null; then
    wsl.exe -d "$WSL_DISTRO_NAME" -u root --exec "$@"
  else
    sudo "$@"
  fi
}

install_packages() {
  local missing=() package
  for package in "${APT_PACKAGES[@]}"; do
    [ "$(dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null)" = installed ] || missing+=("$package")
  done
  [ ${#missing[@]} -eq 0 ] && return
  say "Paquetes del sistema que faltan: ${missing[*]}"
  # nginx-light activa su propio servicio en el puerto 80 si es él quien lo instala.
  local nginx_is_new=0
  [[ " ${missing[*]} " == *" nginx-light "* ]] && ! command -v nginx >/dev/null && nginx_is_new=1
  as_root apt-get update
  as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${missing[@]}"
  if [ "$nginx_is_new" = 1 ] && [ -d /run/systemd/system ]; then
    as_root systemctl disable --now nginx
  fi
}

# Fuera de la carpeta personal (p. ej. /data) solo root puede crear la de datos.
prepare_data() {
  mkdir -p "$PRINTSTASH_DATA" 2>/dev/null || true
  [ ! -w "$PRINTSTASH_DATA" ] || return 0
  # Una carpeta con contenido de otro usuario no es nuestra: no se cambia de dueño.
  [ ! -e "$PRINTSTASH_DATA" ] || die "No puedes escribir en $PRINTSTASH_DATA."
  say "Carpeta de datos: $PRINTSTASH_DATA"
  as_root install -d -m 700 -o "$(id -u)" -g "$(id -g)" "$PRINTSTASH_DATA"
}

# download URL DESTINO SHA256
download() {
  curl -fL --retry 3 --progress-bar -o "$2.part" "$1"
  echo "$3  $2.part" | sha256sum --check --quiet || die "La descarga no coincide con lo esperado: $1"
  mv "$2.part" "$2"
}

install_uv() {
  [ -x "$TOOLS/uv-$UV_VERSION/uv" ] && return
  say "uv $UV_VERSION"
  local base=https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz
  local sum
  sum=$(curl -fsSL "$base.sha256" | cut -d' ' -f1)
  download "$base" "$TOOLS/uv.tar.gz" "$sum"
  mkdir -p "$TOOLS/uv-$UV_VERSION"
  tar -xzf "$TOOLS/uv.tar.gz" -C "$TOOLS/uv-$UV_VERSION" --strip-components=1
  rm "$TOOLS/uv.tar.gz"
}

install_node() {
  [ -x "$TOOLS/node/bin/node" ] && return
  say "Node.js 24"
  local base=https://nodejs.org/dist/$NODE_CHANNEL sum name
  read -r sum name < <(curl -fsSL "$base/SHASUMS256.txt" | grep 'linux-x64.tar.xz$')
  download "$base/$name" "$TOOLS/node.tar.xz" "$sum"
  rm -rf "$TOOLS/node.new" && mkdir "$TOOLS/node.new"
  tar -xJf "$TOOLS/node.tar.xz" -C "$TOOLS/node.new" --strip-components=1
  mv "$TOOLS/node.new" "$TOOLS/node"
  rm "$TOOLS/node.tar.xz"
}

install_orca() {
  if [ -n "${ORCA_BIN:-}" ]; then
    [ -x "$ORCA_BIN" ] || die "ORCA_BIN no es un ejecutable: $ORCA_BIN"
    say "Se usará tu OrcaSlicer: $ORCA_BIN"
    return
  fi
  [ "$(cat "$TOOLS/orcaslicer/.sha256" 2>/dev/null)" = "$ORCA_SHA256" ] && return
  say "OrcaSlicer (205 MB)"
  download "$ORCA_URL" "$TOOLS/orca.AppImage" "$ORCA_SHA256"
  chmod +x "$TOOLS/orca.AppImage"
  # Extraída no necesita FUSE, que WSL2 no trae de serie.
  rm -rf "$TOOLS/squashfs-root" "$TOOLS/orcaslicer"
  (cd "$TOOLS" && ./orca.AppImage --appimage-extract >/dev/null)
  mv "$TOOLS/squashfs-root" "$TOOLS/orcaslicer"
  echo "$ORCA_SHA256" > "$TOOLS/orcaslicer/.sha256"
  rm "$TOOLS/orca.AppImage"
}

install_profiles() {
  say "Perfiles de impresora, filamento y proceso"
  if [ -d "$TOOLS/profiles-db/.git" ]; then
    git -C "$TOOLS/profiles-db" pull --ff-only --depth 1 ||
      echo "No se pudieron actualizar los perfiles; se conservan los que había."
    return
  fi
  # Solo los de OrcaSlicer: el repositorio completo ocupa 1,5 GB.
  rm -rf "$TOOLS/profiles-db.new"
  git clone --depth 1 --filter=blob:none --sparse "$PROFILES_URL" "$TOOLS/profiles-db.new"
  git -C "$TOOLS/profiles-db.new" sparse-checkout set profiles/orcaslicer
  mv "$TOOLS/profiles-db.new" "$TOOLS/profiles-db"
}

copy_source() {
  say "Código de PrintStash Slice"
  local part
  for part in backend frontend orca-worker; do
    rsync -a --delete --chmod=D755,F644 \
      --exclude .venv --exclude node_modules --exclude dist --exclude _data --exclude __pycache__ --exclude /tests \
      "$REPO/$part/" "$APP/$part/"
  done
}

build_backend() {
  say "Backend (Python 3.14)"
  export UV_CACHE_DIR=$PRINTSTASH_HOME/cache/uv UV_PYTHON_INSTALL_DIR=$TOOLS/python
  local uv=$TOOLS/uv-$UV_VERSION/uv
  (cd "$APP/backend" && "$uv" sync --frozen --no-dev --python 3.14 --extra analytics --extra full)
  local scripts=$APP/orca-worker/post_scripts
  if [ -f "$STEPWEAVE_SOURCE" ]; then
    say "Se usará tu StepWeave: $STEPWEAVE_SOURCE"
    # Python daría preferencia al módulo compilado si estuvieran los dos.
    rm -f "$scripts"/stepweave_bricklayers.*.so
    cp "$STEPWEAVE_SOURCE" "$scripts/"
  fi
  # El módulo compilado solo sirve para CPython 3.12.
  local python312
  python312=$(command -v python3.12) || { "$uv" python install 3.12 && python312=$("$uv" python find 3.12); }
  ln -sfn "$python312" "$TOOLS/python3.12"
  (cd "$scripts" && "$TOOLS/python3.12" -B -c "import stepweave_bricklayers as s; s.main") ||
    die "StepWeave no funciona con $python312."
}

build_frontend() {
  say "Interfaz web"
  export COREPACK_HOME=$PRINTSTASH_HOME/cache/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  (cd "$APP/frontend" && PATH=$TOOLS/node/bin:$PATH && export CI=1 &&
    corepack enable pnpm && # los scripts de package.json llaman a pnpm
    pnpm install --frozen-lockfile --prod=false --store-dir "$PRINTSTASH_HOME/cache/pnpm" &&
    pnpm run build)
}

check_system
# Una instalación interrumpida no debe parecer completa.
rm -f "$INSTALLED"
mkdir -p "$APP" "$TOOLS"
install_packages
prepare_data
install_uv
install_node
install_orca
install_profiles
copy_source
build_backend
build_frontend
echo "${ORCA_BIN:-$ORCA_BUNDLED}" > "$INSTALLED"

say "Instalado en $PRINTSTASH_HOME"
echo "Para arrancar: bash native/start.sh"
