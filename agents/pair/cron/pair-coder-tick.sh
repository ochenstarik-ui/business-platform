#!/usr/bin/env bash
# Обёртка крона кодера (agy-codex). Крон КАЖДЫЕ 5 МИНУТ.
# Модель будится ТОЛЬКО когда в coder-inbox/ или rework/ реально есть файл.
# flock не даёт наслоить второй запуск поверх ещё идущего (агент может
# работать дольше 5 минут).
set -euo pipefail

# --- не наслаивать запуски ---
exec 9>/tmp/krona-pair-coder.lock
flock -n 9 || { echo "$(date -Is) уже идёт — пропуск"; exit 0; }

# --- машинный конфиг (НЕ в git): KRONA_PAIR_REPO, KRONA_PAIR_RUN_AGENT ---
[ -f "$HOME/.krona-pair.env" ] && . "$HOME/.krona-pair.env"
REPO="${KRONA_PAIR_REPO:?нужен KRONA_PAIR_REPO (положи в ~/.krona-pair.env)}"
RUN_AGENT="${KRONA_PAIR_RUN_AGENT:?нужен KRONA_PAIR_RUN_AGENT (положи в ~/.krona-pair.env)}"

# --- Node 22 (крон стартует с голым окружением) ---
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NODE_MAJOR="$(node -v 2>/dev/null)"; NODE_MAJOR="${NODE_MAJOR#v}"; NODE_MAJOR="${NODE_MAJOR%%.*}"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "$(date -Is) FATAL: Node ${NODE_MAJOR:-none} слишком старый (нужен >=22). Поставь Node 22 для этой учётки." >&2
  exit 1
fi

cd "$REPO"
git fetch -q origin && git switch -q main && git pull -q --ff-only || exit 0

have() { compgen -G "$1"/*.md >/dev/null 2>&1; }

# работа есть только если в моих папках лежит задача или доработка
if have agents/pair/rework || have agents/pair/coder-inbox; then
  echo "$(date -Is) есть работа — запуск кодера"
  $RUN_AGENT
fi
exit 0
