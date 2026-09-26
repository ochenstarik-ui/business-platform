#!/usr/bin/env bash
# Запуск роли полосы на свободном аккаунте.
#
# Зачем: аккаунт модели выгорает за двое-трое суток, а полоса должна работать дальше. Скрипт
# сам находит аккаунт, у которого лимит ещё цел, запускает от него обычный тик роли и, если
# лимит исчерпан, запоминает срок сброса и переходит к следующему.
#
# Учётных данных скрипт не читает и не копирует: программа сама берёт токен того системного
# пользователя, от чьего имени её запустили. Запись в хранилище идёт общим ключом развёртывания.
#
#   lane-run.sh <полоса> <роль>
#     полоса — pair, pair2, pair3, pair6
#     роль   — codex (кодер) или test (тестировщик)
set -euo pipefail

LANE="${1:-}"; ROLE="${2:-}"
case "$LANE" in pair|pair2|pair3|pair6) ;; *) echo "полоса: pair|pair2|pair3|pair6" >&2; exit 2 ;; esac
case "$ROLE" in codex|test) ;; *) echo "роль: codex|test" >&2; exit 2 ;; esac

REPO_MAIN="${KRONA_REPO_MAIN:-/srv/projects/Agent projects/business-platform}"
WT="${KRONA_WT:-/srv/projects/wt-${LANE}-${ROLE}}"
KEY="${KRONA_DEPLOY_KEY:-/srv/projects/krona-agents.key}"
STATE="${KRONA_ACCOUNT_STATE:-/srv/projects/krona-accounts.tsv}"
TIMEOUT="${KRONA_AGY_TIMEOUT:-40m}"

# Аккаунты, которые можно занимать. null закреплён за владельцем — его здесь нет и быть не должно.
# victor, family, semya переданы третьей сессии (secretary-ai) и закреплены за ней —
# здесь их быть не должно, иначе две сессии возьмут один аккаунт.
# seven, eight, a010 отданы той же сессии 2026-09-26 под вторую пару Секретаря — тоже не брать.
POOL="${KRONA_ACCOUNT_POOL:-one two tree four five six sushigedza asushigedza}"

# Каталог замков занятости аккаунтов. Замок держится ровно столько, сколько идёт прогон.
LOCKDIR="${KRONA_ACCOUNT_LOCKDIR:-/srv/projects/krona-acct-locks}"
mkdir -p "$LOCKDIR"

TICK="$REPO_MAIN/agents/pair/cron/pair-$([ "$ROLE" = codex ] && echo coder || echo tester)-tick.sh"
[ -x "$TICK" ] || [ -f "$TICK" ] || { echo "нет скрипта тика: $TICK" >&2; exit 1; }
[ -d "$WT" ] || { echo "нет рабочего каталога: $WT" >&2; exit 1; }
[ -r "$KEY" ] || { echo "нет ключа записи: $KEY" >&2; exit 1; }

touch "$STATE"
now=$(date +%s)

# Аккаунт считается занятым до срока сброса; строка «пользователь<таб>срок» в файле состояния.
spent_until() { awk -v u="$1" -F'\t' '$1 == u { print $2 }' "$STATE" | tail -1; }
mark_spent() {
  local user="$1" until="$2"
  grep -v -P "^${user}\t" "$STATE" > "$STATE.tmp" 2>/dev/null || true
  printf '%s\t%s\n' "$user" "$until" >> "$STATE.tmp"
  mv "$STATE.tmp" "$STATE"
}

for user in $POOL; do
  id -u "$user" >/dev/null 2>&1 || continue

  # Аккаунт занимаем на время прогона. Без этого две полосы, запущенные подряд,
  # берут один и тот же свободный аккаунт: у него ОДИН домашний каталог, и ссылка
  # ~/business-platform, которую ставит роль, перебивается второй полосой. Каталоги
  # прогонов при этом разные, а вот всё, что агент ищет через домашний путь, уводит
  # в чужую полосу. 2026-09-20 так столкнулись полоса 1 и полоса 3 на аккаунте four.
  exec 8>"$LOCKDIR/$user.lock"
  if ! flock -n 8; then
    echo "$(date -Is) [$LANE/$ROLE] аккаунт $user занят другой полосой, беру следующий"
    exec 8>&-
    continue
  fi

  until_ts="$(spent_until "$user")"
  if [ -n "$until_ts" ] && [ "$until_ts" -gt "$now" ] 2>/dev/null; then
    continue
  fi

  echo "$(date -Is) [$LANE/$ROLE] пробую аккаунт $user"

  # Роль работает в каталоге СВОЕЙ полосы: ссылка в домашнем каталоге ведёт туда же, куда
  # KRONA_WT. Без этого все полосы сходятся в общем дереве и портят друг другу ветки.
  sudo -n -u "$user" ln -sfn "$WT" "/home/$user/business-platform"

  # Чистую копию возвращаем на main перед началом. Иначе роль видит бумаги задач в том виде,
  # в каком их оставила прошлая работа, и берётся за уже закрытое: так полоса 3 переделала
  # замечание, закрытое несколько часов назад. Грязную копию не трогаем — там незаконченное.
  if [ -z "$(cd "$WT" && git status --porcelain 2>/dev/null)" ]; then
    (
      cd "$WT" || exit 0
      GIT_SSH_COMMAND="ssh -p 2222 -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new" \
        git fetch -q origin 2>/dev/null || exit 0
      git checkout -q -B main origin/main 2>/dev/null || true
    )
    echo "$(date -Is) [$LANE/$ROLE] рабочая копия возвращена на main"
  else
    echo "$(date -Is) [$LANE/$ROLE] в рабочей копии есть незаконченное — оставляю как есть" >&2
  fi

  out="$(sudo -n -u "$user" bash -lc "
    export KRONA_PAIR_LANE='$LANE' KRONA_AGY=/usr/local/bin/agy KRONA_WT='$WT' \
           KRONA_LOCK=/tmp/krona-rot-$LANE-$ROLE-\$(id -un).lock KRONA_AGY_TIMEOUT='$TIMEOUT' \
           GIT_SSH_COMMAND='ssh -p 2222 -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new'
    bash '$TICK' 2>&1 | tail -40
  " || true)"

  echo "$out"

  # «Individual quota reached … Resets in 85h29m30s» — аккаунт выгорел до названного срока.
  if printf '%s' "$out" | grep -q 'Individual quota reached'; then
    # grep без совпадения возвращает единицу, а под set -e это убивает весь скрипт.
    # Срок вида «20m11s» не содержит часов — и на нём обёртка молча умирала, не пометив
    # аккаунт и не перейдя к следующему. Поэтому каждый разбор прикрыт своим || true.
    reset="$(printf '%s' "$out" | grep -o 'Resets in [0-9hms]*' | tail -1 | sed 's/Resets in //' || true)"
    h="$(printf '%s' "$reset" | grep -o '[0-9]*h' | tr -d h || true)"; h="${h:-0}"
    m="$(printf '%s' "$reset" | grep -o '[0-9]*m' | tr -d m || true)"; m="${m:-0}"
    if [ "$h" = 0 ] && [ "$m" = 0 ]; then
      # Срока не разобрали — откладываем на час и говорим об этом вслух, а не молчим.
      echo "$(date -Is) [$LANE/$ROLE] срок сброса не разобран из «$reset», откладываю $user на час" >&2
      m=60
    fi
    until_ts=$(( now + h * 3600 + m * 60 ))
    mark_spent "$user" "$until_ts"
    echo "$(date -Is) [$LANE/$ROLE] аккаунт $user выгорел до $(date -d "@$until_ts" -Is 2>/dev/null || echo "$until_ts"), беру следующий"
    continue
  fi

  # «authentication required» — под этим пользователем не выполнен вход в программу. Такой
  # аккаунт не станет годным сам по себе, поэтому откладываем его надолго и идём дальше.
  # Без этой ветки скрипт считал отказ входа успешной работой и останавливался на первом же
  # аккаунте, где вход не сделан.
  if printf '%s' "$out" | grep -qi 'authentication required\|authentication failed'; then
    mark_spent "$user" $(( now + 7 * 24 * 3600 ))
    echo "$(date -Is) [$LANE/$ROLE] у аккаунта $user нет входа в программу, беру следующий" >&2
    continue
  fi

  echo "$(date -Is) [$LANE/$ROLE] отработал аккаунт $user"
  exit 0
done

echo "$(date -Is) [$LANE/$ROLE] свободных аккаунтов нет — все выгорели" >&2
exit 3
