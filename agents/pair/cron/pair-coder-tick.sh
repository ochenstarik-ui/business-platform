#!/usr/bin/env bash
# Кодер пары. Крон */5, юзер ochenstarik, общий .git.
# Пара (кодер+тестер) работает в СВОЁМ git-worktree wt-<lane> под ОБЩИМ замком
# /tmp/krona-<lane>.lock — они передают эстафету по очереди, поэтому конфликта
# веток в одном рабочем дереве нет. Другие пары/аналитик — в своих worktree.
set -euo pipefail

LANE="${KRONA_PAIR_LANE:-pair}"; export KRONA_PAIR_LANE="$LANE"
REPO_MAIN="${KRONA_REPO_MAIN:-/srv/projects/Agent projects/business-platform}"
# Свой worktree можно задать явно (KRONA_WT) — нужно, когда роли пары идут под
# РАЗНЫМИ OS-юзерами и не могут делить один рабочий каталог/замок.
WT="${KRONA_WT:-${KRONA_WT_BASE:-/srv/projects}/wt-$LANE}"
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
# Аккаунт кодера выводится из полосы: pair->agy-codex, pair2->agy2-codex, pair3->agy3-codex, ...
N="${LANE#pair}"; ID="agy${N}-codex"
export GIT_AUTHOR_NAME="$ID" GIT_AUTHOR_EMAIL="$ID@krona.local"
export GIT_COMMITTER_NAME="$ID" GIT_COMMITTER_EMAIL="$ID@krona.local"

exec 9>"${KRONA_LOCK:-/tmp/krona-${LANE}.lock}"
flock -n 9 || { echo "$(date -Is) [$LANE] пара занята — пропуск"; exit 0; }

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1 && { nvm use 22 >/dev/null 2>&1 || nvm use default >/dev/null 2>&1; }
NM="$(node -v 2>/dev/null)"; NM="${NM#v}"; NM="${NM%%.*}"
[ "${NM:-0}" -lt 20 ] && { echo "$(date -Is) FATAL: Node ${NM:-none} <22" >&2; exit 1; }

[ -d "$WT" ] || git -C "$REPO_MAIN" worktree add "$WT" main >/dev/null 2>&1 || true
cd "$WT" || { echo "$(date -Is) нет worktree $WT" >&2; exit 1; }
git fetch -q origin || exit 0

# Работа приходит двумя путями и лежит в РАЗНЫХ местах. Новая задача — в
# agents/<полоса>/coder-inbox на origin/main: её кладёт туда ревьюер слиянием.
# Возврат от тестировщика — в agents/<полоса>/rework НА ВЕТКЕ полосы; на main
# он не попадает никогда, потому что ветку с непройденным гейтом не вливают.
# Пока оба условия читались с main, полоса с полной папкой возврата тихо спала:
# тик отрабатывал, выходил с нулём и выглядел живым, а ветка не двигалась.
has_md_at() { git ls-tree -r --name-only "$1" -- "$2" 2>/dev/null | grep -q '\.md$'; }
BR="$(git for-each-ref --sort=-committerdate --format='%(refname:short)' "refs/remotes/origin/$LANE/*" 2>/dev/null | head -1)"
if has_md_at origin/main "agents/$LANE/coder-inbox" \
  || { [ -n "$BR" ] && has_md_at "$BR" "agents/$LANE/rework"; }; then
  P="$(git show "origin/main:agents/pair/cron/coder-prompt.txt")"; P="${P//\$KRONA_PAIR_LANE/$LANE}"
  echo "$(date -Is) [$LANE] кодер ($ID): есть работа"
  "$AGY" -p "$P" --print-timeout "${KRONA_AGY_TIMEOUT:-45m}" --dangerously-skip-permissions
fi
exit 0
