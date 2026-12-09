#!/bin/sh
# Führt ein E2E-Skript gegen einen eingefrorenen Snapshot des Quellcodes aus, damit Änderungen im Arbeitsverzeichnis
# (Hot-Reload) laufende Browser-Tests nicht stören.  Nutzung: scripts/e2e-snap.sh e2e/zone.mjs 4 [--full]
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
SNAP=${SNAP_DIR:-/tmp/kq-snap}
PORT=${SNAP_PORT:-5180}
rm -rf "$SNAP"; mkdir -p "$SNAP"
( cd "$ROOT" && tar --exclude=node_modules --exclude=.git --exclude=dist -cf - . ) | ( cd "$SNAP" && tar xf - )
ln -s "$ROOT/node_modules" "$SNAP/node_modules"
cd "$SNAP"
npx vite --port "$PORT" --host 127.0.0.1 --strictPort >/tmp/kq-snap.log 2>&1 &
VPID=$!
trap 'kill $VPID 2>/dev/null || true' EXIT
for i in $(seq 1 40); do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.5; done
BASE="http://127.0.0.1:$PORT/" node "$@"
