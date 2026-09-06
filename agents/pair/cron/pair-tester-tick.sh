#!/usr/bin/env bash
# Обёртка крона тестировщика. Крон КАЖДЫЕ 5 МИНУТ.
# Полоса — KRONA_PAIR_LANE (по умолчанию "pair"). Триггер — НОВЫЙ коммит кодера
# в ветке <LANE>/*; один SHA дважды не тестируется. flock не наслаивает.
set -euo pipefail

[ -f "$HOME/.krona-pair.env" ] && . "$HOME/.krona-pair.env"
REPO="${KRONA_PAIR_REPO:?нужен KRONA_PAIR_REPO (в ~/.krona-pair.env)}"
RUN_AGENT="${KRONA_PAIR_RUN_AGENT:?нужен KRONA_PAIR_RUN_AGENT (в ~/.krona-pair.env)}"
LANE="${KRONA_PAIR_LANE:-pair}"
export KRONA_PAIR_LANE="$LANE"

exec 9>"/tmp/krona-${LANE}-tester.lock"
flock -n 9 || { echo "$(date -Is) [$LANE] уже идёт — пропуск"; exit 0; }

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NODE_MAJOR="$(node -v 2>/dev/null)"; NODE_MAJOR="${NODE_MAJOR#v}"; NODE_MAJOR="${NODE_MAJOR%%.*}"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "$(date -Is) FATAL: Node ${NODE_MAJOR:-none} слишком старый (нужен >=22)." >&2
  exit 1
fi

cd "$REPO"
git fetch -q origin --prune && git switch -q main && git pull -q --ff-only || exit 0

have() { compgen -G "$1"/*.md >/dev/null 2>&1; }
STAMP="$HOME/.krona-${LANE}-tester-sha"

if have "agents/$LANE/review" || have "agents/$LANE/coder-inbox"; then
  BRANCH="$(git for-each-ref --sort=-committerdate --format='%(refname:short)' "refs/remotes/origin/$LANE/*" 2>/dev/null | head -1)"
  if [ -z "$BRANCH" ]; then
    exit 0   # кодер ещё не запушил сигнатуры
  fi
  CURRENT_SHA="$(git rev-parse "$BRANCH")"
  LAST_SHA="$(cat "$STAMP" 2>/dev/null || echo '')"
  if [ "$CURRENT_SHA" = "$LAST_SHA" ]; then
    exit 0   # эту версию уже отработали
  fi
  echo "$(date -Is) [$LANE] новый SHA $CURRENT_SHA в $BRANCH — запуск тестера"
  $RUN_AGENT || true
  git fetch -q origin --prune 2>/dev/null || true
  echo "$(git rev-parse "$BRANCH" 2>/dev/null || echo "$CURRENT_SHA")" > "$STAMP"
fi
exit 0
