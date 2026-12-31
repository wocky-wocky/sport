#!/usr/bin/env bash
# Тестова збірка з демонстраціями MHR F.4: кандидати, без Quaternius, окрема база даних, демо-профіль.
# Запуск: tools/build-mhr.sh [тека]   (за замовчуванням ~/sport-builds/mhr);  показ: npx vite preview --outDir <тека> --host --port 3223 --strictPort
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-$HOME/sport-builds/mhr}"
VITE_MHR_TEST=1 npm run build -- --outDir "$OUT" --emptyOutDir
node tools/mhr-demo-profile.ts "$OUT/mhr-demo-profile.json"
du -sh "$OUT"
