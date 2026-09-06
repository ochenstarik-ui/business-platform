#!/usr/bin/env bash
# Обёртка крона кодера. Крон КАЖДЫЕ 5 МИНУТ.
# Полоса задаётся KRONA_PAIR_LANE (по умолчанию "pair"; вторая пара — "pair2").
# Модель будится только при реальной работе; flock не наслаивает запуски.
set -euo pipefail

# машинный конфиг (НЕ в git): KRONA_PAIR_REPO, KRONA_PAIR_RUN_AGENT, [KRONA_PAIR_LANE]
[ -f "$HOME/.krona-pair.env" ] && . "$HOME/.krona-pair.env"
REPO="${KRONA_PAIR_REPO:?нужен KRONA_PAIR_REPO (в ~/.krona-pair.env)}"
RUN_AGENT="${KRONA_PAIR_RUN_AGENT:?нужен KRONA_PAIR_RUN_AGENT (в ~/.krona-pair.env)}"
LANE="${KRONA_PAIR_LANE:-pair}"
export KRONA_PAIR_LANE="$LANE"

# не наслаивать запуски (замок свой на полосу)
exec 9>"/tmp/krona-${LANE}-coder.lock"
flock -n 9 || { echo "$(date -Is) [$LANE] уже идёт — пропуск"; exit 0; }

# Node 22 (крон стартует с голым окружением)
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NODE_MAJOR="$(node -v 2>/dev/null)"; NODE_MAJOR="${NODE_MAJOR#v}"; NODE_MAJOR="${NODE_MAJOR%%.*}"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "$(date -Is) FATAL: Node ${NODE_MAJOR:-none} слишком старый (нужен >=22)." >&2
  exit 1
fi

cd "$REPO"
git fetch -q origin && git switch -q main && git pull -q --ff-only || exit 0

have() { compgen -G "$1"/*.md >/dev/null 2>&1; }

if have "agents/$LANE/rework" || have "agents/$LANE/coder-inbox"; then
  echo "$(date -Is) [$LANE] есть работа — запуск кодера"
  $RUN_AGENT
fi
exit 0
