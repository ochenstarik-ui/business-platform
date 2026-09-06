#!/usr/bin/env bash
# Обёртка крона тестировщика (agy-test). Крон КАЖДЫЕ 5 МИНУТ.
# Триггер — НОВЫЙ коммит кодера в ветке pair/*, а не сам факт задания.
# Один и тот же SHA дважды не тестируется (дедуп по метке). flock не
# наслаивает запуски.
set -euo pipefail

exec 9>/tmp/krona-pair-tester.lock
flock -n 9 || { echo "$(date -Is) уже идёт — пропуск"; exit 0; }

[ -f "$HOME/.krona-pair.env" ] && . "$HOME/.krona-pair.env"
REPO="${KRONA_PAIR_REPO:?нужен KRONA_PAIR_REPO (положи в ~/.krona-pair.env)}"
RUN_AGENT="${KRONA_PAIR_RUN_AGENT:?нужен KRONA_PAIR_RUN_AGENT (положи в ~/.krona-pair.env)}"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NODE_MAJOR="$(node -v 2>/dev/null)"; NODE_MAJOR="${NODE_MAJOR#v}"; NODE_MAJOR="${NODE_MAJOR%%.*}"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "$(date -Is) FATAL: Node ${NODE_MAJOR:-none} слишком старый (нужен >=22). Поставь Node 22 для этой учётки." >&2
  exit 1
fi

cd "$REPO"
git fetch -q origin --prune && git switch -q main && git pull -q --ff-only || exit 0

have() { compgen -G "$1"/*.md >/dev/null 2>&1; }
STAMP="$HOME/.krona-pair-tester-sha"

# есть что проверять: отчёт кодера в review/ либо задача в coder-inbox/
if have agents/pair/review || have agents/pair/coder-inbox; then
  # ветка задачи с самым свежим коммитом
  BRANCH="$(git for-each-ref --sort=-committerdate --format='%(refname:short)' 'refs/remotes/origin/pair/*' 2>/dev/null | head -1)"
  if [ -z "$BRANCH" ]; then
    # кодер ещё не запушил сигнатуры — тестировать нечего, модель не будим
    exit 0
  fi
  CURRENT_SHA="$(git rev-parse "$BRANCH")"
  LAST_SHA="$(cat "$STAMP" 2>/dev/null || echo '')"
  if [ "$CURRENT_SHA" = "$LAST_SHA" ]; then
    # эту версию уже отработали — не будим модель
    exit 0
  fi
  echo "$(date -Is) новый SHA $CURRENT_SHA в $BRANCH — запуск тестера"
  $RUN_AGENT || true
  # запомнить состояние ПОСЛЕ работы (включая собственный push тестов),
  # чтобы не перезапуститься на свой же коммит
  git fetch -q origin --prune 2>/dev/null || true
  echo "$(git rev-parse "$BRANCH" 2>/dev/null || echo "$CURRENT_SHA")" > "$STAMP"
fi
exit 0
