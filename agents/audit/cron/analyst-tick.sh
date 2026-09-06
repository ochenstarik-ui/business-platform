#!/usr/bin/env bash
# Обёртка крона аналитика (agy-analitiks и т.п.). Крон КАЖДЫЕ 5 МИНУТ.
# Модель будится ТОЛЬКО на новый merge в main, ЗАТРАГИВАЮЩИЙ КОД.
# flock не наслаивает запуски; метка SHA не даёт аудитить одно дважды.
set -euo pipefail

exec 9>/tmp/krona-analyst.lock
flock -n 9 || { echo "$(date -Is) уже идёт — пропуск"; exit 0; }

# машинный конфиг (НЕ в git): KRONA_PAIR_REPO, KRONA_PAIR_RUN_AGENT
[ -f "$HOME/.krona-pair.env" ] && . "$HOME/.krona-pair.env"
REPO="${KRONA_PAIR_REPO:?нужен KRONA_PAIR_REPO (в ~/.krona-pair.env)}"
RUN_AGENT="${KRONA_PAIR_RUN_AGENT:?нужен KRONA_PAIR_RUN_AGENT (в ~/.krona-pair.env)}"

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
git fetch -q origin --prune && git switch -q main && git pull -q --ff-only || exit 0

STAMP="$HOME/.krona-analyst-sha"
CURRENT="$(git rev-parse origin/main)"
LAST="$(cat "$STAMP" 2>/dev/null || echo '')"
if [ "$CURRENT" = "$LAST" ]; then
  exit 0   # этот main уже аудитили
fi
# база диапазона: последний отработанный SHA, иначе предыдущий коммит
BASE="${LAST:-$(git rev-parse origin/main~1 2>/dev/null || echo "$CURRENT")}"

# затронут ли КОД в диапазоне? если нет — пропуск без модели
if ! git diff --name-only "$BASE" "$CURRENT" | grep -Eq '^(apps/|packages/|api/openapi\.yaml|scripts/)'; then
  echo "$(date -Is) merge без кода ($BASE..$CURRENT) — пропуск"
  echo "$CURRENT" > "$STAMP"
  exit 0
fi

export KRONA_AUDIT_FROM="$BASE" KRONA_AUDIT_TO="$CURRENT"
echo "$(date -Is) новый код-merge $BASE..$CURRENT — запуск аналитика"
$RUN_AGENT || true
echo "$CURRENT" > "$STAMP"
exit 0
