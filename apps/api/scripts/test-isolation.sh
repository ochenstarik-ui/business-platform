#!/usr/bin/env bash
# Local entry for `npm run test:isolation` from apps/api.
# Prepares the same compiled @krona/core layout as the API Docker image,
# then runs dist/db/isolation-test.js.
set -euo pipefail

api_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$api_root"

# Leftover overlay from a previous kill -9 survives EXIT trap; clear before anything else.
# Explicit relative path only — never rm -rf on a possibly-empty variable.
rm -rf node_modules/@krona/core

missing=()
if [[ -z "${MIGRATION_DATABASE_URL:-}" ]]; then
  missing+=("MIGRATION_DATABASE_URL")
fi
if [[ -z "${DATABASE_URL:-}" ]]; then
  missing+=("DATABASE_URL")
fi
if ((${#missing[@]} > 0)); then
  echo "test:isolation: не заданы переменные окружения:" >&2
  for name in "${missing[@]}"; do
    echo "  - $name" >&2
  done
  echo "Нужны оба URL: MIGRATION_DATABASE_URL (владелец схемы) и DATABASE_URL (роль krona_app)." >&2
  echo "Скопируйте apps/api/.env.example в apps/api/.env, заполните значения и экспортируйте их перед запуском." >&2
  exit 1
fi

bash "$api_root/scripts/prepare-runtime.sh"

core_overlay="$api_root/node_modules/@krona/core"
cleanup() {
  rm -rf "$core_overlay"
  # remove empty @krona dir if nothing else lives there
  rmdir "$api_root/node_modules/@krona" 2>/dev/null || true
}
trap cleanup EXIT

mkdir -p "$api_root/node_modules/@krona"
rm -rf "$core_overlay"
cp -a "$api_root/.docker/core" "$core_overlay"

node "$api_root/dist/db/isolation-test.js"
