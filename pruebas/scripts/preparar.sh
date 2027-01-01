#!/usr/bin/env bash
# Prepara el laboratorio en una carpeta de trabajo: Postgres local, dependencias y navegador.
# Uso: bash preparar.sh CARPETA_DE_TRABAJO     Apagar al final: bash preparar.sh CARPETA_DE_TRABAJO apagar
set -euo pipefail
ORIGEN="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$1"; LAB="$(cd "$1" && pwd)"; DATOS="$LAB/pg"; PUERTO_PG=5455
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
if [ -z "$BIN" ]; then
  echo "Instalando Postgres…"
  (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql) >"$LAB/apt.log" 2>&1 || { echo "No pude instalar Postgres. Mira $LAB/apt.log"; exit 1; }
  BIN="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"
fi
# Postgres no corre como root.
como() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
if [ "${2:-}" = apagar ]; then como "'$BIN/pg_ctl' -D '$DATOS' stop -m fast"; exit 0; fi

cp -r "$ORIGEN/scripts" "$ORIGEN/apps" "$ORIGEN/package.json" "$LAB/"
(cd "$LAB" && npm install --no-audit --no-fund --silent)
if [ ! -f "$DATOS/PG_VERSION" ]; then
  mkdir -p "$DATOS"; [ "$(id -u)" = 0 ] && chown postgres "$DATOS"
  como "'$BIN/initdb' -D '$DATOS' -U postgres -A trust >/dev/null"
fi
como "'$BIN/pg_ctl' -D '$DATOS' status >/dev/null 2>&1 || '$BIN/pg_ctl' -D '$DATOS' -o '-p $PUERTO_PG -c listen_addresses=127.0.0.1 -k /tmp' -l '$DATOS/log' -w start >/dev/null"
CHROME="$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)"
[ -n "$CHROME" ] || (cd "$LAB" && npx playwright install chromium)
printf 'export PGHOST=127.0.0.1 PGPORT=%s PGUSER=postgres CHROME="%s" CAPTURAS="%s/capturas"\n' "$PUERTO_PG" "$CHROME" "$LAB" > "$LAB/entorno.sh"
echo "Listo. Ahora: source $LAB/entorno.sh"
