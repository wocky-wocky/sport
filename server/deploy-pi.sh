#!/usr/bin/env bash
# Зібрати версію зі спільною базою й оновити її на Pi. Базу (/data/sport/db) не чіпає.
#   server/deploy-pi.sh <користувач@адреса>          оновити застосунок
#   server/deploy-pi.sh <користувач@адреса> --setup  перша установка: служба і HTTPS-адреса у Tailscale (порт 8444)
set -euo pipefail
cd "$(dirname "$0")/.."; HOST="$1"; OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
VITE_SYNC=1 VITE_LEGACY_3D=0 npm run build -- --outDir "$OUT/dist" --emptyOutDir >/dev/null
cp server/sport_server.py server/sport.service "$OUT/"
if [ "${2:-}" = "--setup" ]; then
  ssh "$HOST" 'set -e; [ ! -e /data/sport ] || { echo "/data/sport уже існує — зупиняюсь"; exit 1; }
    ! ss -ltnH | grep -qE ":(3225|8444) " || { echo "порт 3225 або 8444 зайнятий"; exit 1; }
    sudo install -d -o wocky -g wocky -m 750 /data/sport /data/sport/app /data/sport/db'
fi
tar -C "$OUT" -cz . | ssh "$HOST" 'set -e; cd /data/sport; rm -rf app.new; mkdir app.new; tar -xz -C app.new; rm -rf app.old; mv app app.old; mv app.new app'
if [ "${2:-}" = "--setup" ]; then
  ssh "$HOST" 'set -e; sudo install -m 644 /data/sport/app/sport.service /etc/systemd/system/sport.service; sudo systemctl daemon-reload; sudo systemctl enable --now sport
    sudo tailscale serve --bg --https=8444 http://127.0.0.1:3225'
else ssh "$HOST" 'sudo systemctl restart sport'; fi
ssh "$HOST" 'sleep 2; systemctl is-active sport; curl -s -o /dev/null -w "app %{http_code}\n" http://127.0.0.1:3225/; curl -s http://127.0.0.1:3225/api/state | head -c 60; echo; ls -la /data/sport/db'
