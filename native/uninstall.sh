#!/usr/bin/env bash
# Quita PrintStash Slice y sus herramientas. Conserva los datos y tu StepWeave.
source "$(dirname "${BASH_SOURCE[0]}")/config.sh"

! is_running || die "PrintStash está en marcha. Detenlo antes con: bash native/stop.sh"
rm -rf "$INSTALLED" "$APP" "$TOOLS" "$RUN" "$LOGS" "$PRINTSTASH_HOME/cache"
echo "PrintStash desinstalado. Tus datos siguen en $PRINTSTASH_DATA"
