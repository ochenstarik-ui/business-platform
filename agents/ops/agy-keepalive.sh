#!/usr/bin/env bash
# Keep-alive общего OAuth-токена agy (OS-юзер ochenstarik).
# Токен живёт ~1-2ч; крон не может обновить его через браузер. Этот скрипт раз
# в ~30 минут делает лёгкий вызов agy, чтобы токен продлевался по refresh-
# механизму и крон-агенты (аналитик, пары) не теряли авторизацию.
# Работает ТОЛЬКО если agy умеет обновлять токен неинтерактивно (refresh-token).
set -uo pipefail

AGY="${KRONA_AGY:-/home/ochenstarik/.local/bin/agy}"
LOG="$HOME/krona-agy-keepalive.log"

# не наслаивать
exec 9>/tmp/krona-agy-keepalive.lock
flock -n 9 || exit 0

# Node не нужен — только сам agy. Лёгкий запрос: одно слово.
if "$AGY" -p "ответь одним словом: ok" --dangerously-skip-permissions >>"$LOG" 2>&1; then
  echo "$(date -Is) keepalive OK (токен продлён)" >> "$LOG"
else
  echo "$(date -Is) keepalive FAIL — agy не смог авторизоваться/обновиться (нужен ручной ре-логин или API-ключ)" >> "$LOG"
fi
exit 0
