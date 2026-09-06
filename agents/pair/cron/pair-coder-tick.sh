#!/usr/bin/env bash
# Обёртка крона кодера (agy-codex). Ставить на крон КАЖДЫЕ 5 МИНУТ.
# Ритм 30/5: пока идёт петля (rework) — реагирует каждые 5 мин; вхолостую
# (ждём новую задачу) — будит оркестратор не чаще раза в 30 мин.
set -euo pipefail

# --- настрой под свою машину ---
REPO="/path/to/business-platform"
# Headless-запуск твоего Antigravity-агента с подсказкой роли кодера
# (режим оркестратора: черновик Flash high -> доработка Gemini Pro high):
RUN_AGENT='antigravity run --headless --prompt-file '"$REPO"'/agents/pair/cron/coder-prompt.txt'
# --------------------------------

IDLE_SECONDS=1800   # 30 минут холостого опроса входящих
STAMP="$HOME/.krona-pair-coder-stamp"

cd "$REPO"
git fetch -q origin && git switch -q main && git pull -q --ff-only || exit 0

have() { compgen -G "$1"/*.md >/dev/null 2>&1; }

if have agents/pair/rework; then
  # активная петля: напарник вернул доработку — реагируем сразу (5 мин)
  exec $RUN_AGENT
elif have agents/pair/coder-inbox; then
  # новая задача: холостой ритм 30 минут
  now=$(date +%s); last=$(cat "$STAMP" 2>/dev/null || echo 0)
  if [ $(( now - last )) -ge "$IDLE_SECONDS" ]; then
    echo "$now" > "$STAMP"
    exec $RUN_AGENT
  fi
  # ещё внутри 30-минутного окна — ждём следующий тик
fi
# пусто — тихо выходим, модель не будим
exit 0
