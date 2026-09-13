#!/usr/bin/env bash
# Обёртка крона аналитика панели. Крон */5 или */30.
# Личность аналитика — KRONA_ANALYST_ID (agy-analitiks по умолчанию; grok,
# codex-1 и т.д.). Свой worktree, свой замок, своя метка SHA, своё авторство.
# Модель будится ТОЛЬКО на новый код-мерж в main (docs/task-мержи пропускаются).
set -euo pipefail

ANALYST_ID="${KRONA_ANALYST_ID:-agy-analitiks}"; export KRONA_ANALYST_ID="$ANALYST_ID"
REPO_MAIN="${KRONA_REPO_MAIN:-/srv/projects/Agent projects/business-platform}"
WT="${KRONA_WT_BASE:-/srv/projects}/wt-analyst-$ANALYST_ID"
AGY="${KRONA_AGY:-/home/ochenstarik/.local/bin/agy}"

# Выход модели наружу только через прокси: напрямую Google отвечает
# FAILED_PRECONDITION (400) "User location is not supported for the API use".
# Пустой KRONA_PROXY отключает проброс (для окружений, где прокси не нужен).
KRONA_PROXY="${KRONA_PROXY-http://127.0.0.1:10818}"
if [ -n "$KRONA_PROXY" ]; then
  no_proxy="${KRONA_NO_PROXY:-localhost,127.0.0.1,::1,192.168.1.0/24}"
  export http_proxy="$KRONA_PROXY" https_proxy="$KRONA_PROXY"
  export HTTP_PROXY="$KRONA_PROXY" HTTPS_PROXY="$KRONA_PROXY"
  export no_proxy NO_PROXY="$no_proxy"
fi
STAMP="$HOME/.krona-analyst-$ANALYST_ID-sha"
export GIT_AUTHOR_NAME="$ANALYST_ID" GIT_AUTHOR_EMAIL="$ANALYST_ID@krona.local"
export GIT_COMMITTER_NAME="$ANALYST_ID" GIT_COMMITTER_EMAIL="$ANALYST_ID@krona.local"

exec 9>"/tmp/krona-analyst-$ANALYST_ID.lock"
flock -n 9 || { echo "$(date -Is) [$ANALYST_ID] занят — пропуск"; exit 0; }

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NM="$(node -v 2>/dev/null)"; NM="${NM#v}"; NM="${NM%%.*}"
[ "${NM:-0}" -lt 20 ] && { echo "$(date -Is) FATAL: Node ${NM:-none} <22" >&2; exit 1; }

[ -d "$WT" ] || git -C "$REPO_MAIN" worktree add "$WT" main >/dev/null 2>&1 || true
cd "$WT" || { echo "$(date -Is) нет worktree $WT" >&2; exit 1; }
git fetch -q origin --prune || exit 0

CUR="$(git rev-parse origin/main)"; LAST="$(cat "$STAMP" 2>/dev/null || echo '')"
[ "$CUR" = "$LAST" ] && exit 0
BASE="${LAST:-$(git rev-parse origin/main~1 2>/dev/null || echo "$CUR")}"
if ! git diff --name-only "$BASE" "$CUR" | grep -Eq '^(apps/|packages/|api/openapi\.yaml|scripts/)'; then
  echo "$(date -Is) [$ANALYST_ID] merge без кода ($BASE..$CUR) — пропуск"; echo "$CUR" > "$STAMP"; exit 0
fi
export KRONA_AUDIT_FROM="$BASE" KRONA_AUDIT_TO="$CUR"
P="$(git show origin/main:agents/audit/cron/analyst-prompt.txt)"
echo "$(date -Is) [$ANALYST_ID] код-merge $BASE..$CUR"
if "$AGY" -p "$P" --print-timeout "${KRONA_AGY_TIMEOUT:-25m}" --dangerously-skip-permissions; then
  echo "$CUR" > "$STAMP"
else
  echo "$(date -Is) [$ANALYST_ID] agy упал — метку не двигаю, повтор на след. тике" >&2
fi
exit 0
