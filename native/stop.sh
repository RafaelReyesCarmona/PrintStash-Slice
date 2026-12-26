#!/usr/bin/env bash
# Detiene PrintStash Slice y espera a que termine de cerrar la base de datos.
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"

is_running || { rm -f "$RUN/pid"; echo "PrintStash no está en marcha."; exit 0; }
pid=$(cat "$RUN/pid")
kill -TERM "$pid"
for _ in $(seq 120); do
  kill -0 "$pid" 2>/dev/null || { echo "PrintStash detenido."; exit 0; }
  sleep 0.5
done
die "PrintStash no se ha detenido en 60 segundos (proceso $pid)."
