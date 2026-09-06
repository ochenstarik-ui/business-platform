#!/usr/bin/env bash
# Аналитик. Крон */5. Свой worktree wt-analyst, свой замок. Модель — только на
# код-мерж в main (docs/task-мержи пропускаются).
set -euo pipefail

REPO_MAIN="${KRONA_REPO_MAIN:-/srv/projects/Agent projects/business-platform}"
WT="${KRONA_WT_BASE:-/srv/projects}/wt-analyst"
AGY="${KRONA_AGY:-/home/ochenstarik/.local/bin/agy}"
STAMP="$HOME/.krona-analyst-sha"
export GIT_AUTHOR_NAME="agy-analitiks" GIT_AUTHOR_EMAIL="agy-analitiks@krona.local"
export GIT_COMMITTER_NAME="agy-analitiks" GIT_COMMITTER_EMAIL="agy-analitiks@krona.local"

exec 9>/tmp/krona-analyst.lock
flock -n 9 || { echo "$(date -Is) [analyst] занят — пропуск"; exit 0; }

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
  echo "$(date -Is) [analyst] merge без кода ($BASE..$CUR) — пропуск"; echo "$CUR" > "$STAMP"; exit 0
fi
export KRONA_AUDIT_FROM="$BASE" KRONA_AUDIT_TO="$CUR"
P="$(git show origin/main:agents/audit/cron/analyst-prompt.txt)"
echo "$(date -Is) [analyst] код-merge $BASE..$CUR"
"$AGY" -p "$P" --dangerously-skip-permissions || true
echo "$CUR" > "$STAMP"
exit 0
