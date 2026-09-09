# Runbook: как поднять пару (agy кодер+тестер на кроне) и ревьюера

Полный рецепт по образцу пар 1–3. Годится для **пары-4, пары-5** и далее.
Обёртки уже универсальны — новая пара это в основном worktree + крон + задачи.

---

## 1. Как это устроено (модель)

- **Пара = кодер + тестер.** Каждый под **своим OS-юзером** и **своим Antigravity-аккаунтом**
  (свой лимит модели, свой eligible-аккаунт). Пара-N: `agyN-codex` (кодер) + `agyN-test` (тестер).
- **Полоса (lane).** Пара работает в ОДНОМ пакете, чтобы пары не дрались:
  `packages/core` = пара-1, `packages/config` = пара-2, `apps/api` = пара-3, `apps/admin` = codex-2.
  Новая пара — новый пакет/полоса. Две пары в один пакет НЕ ставить.
- **Хендофф через git-папки:** `agents/<lane>/coder-inbox/` → `review/` → `rework/` → `done/`.
- **Signatures-first:** кодер первым коммитом публикует сигнатуры (тела бросают «не реализовано»),
  тестер по ТЕКСТУ задания пишет тесты в `tests/**`, кодер РЕАЛИЗУЕТ тела, тестер гоняет гейт
  (`lint && typecheck && test && build`). Границы: кодер только `src/**`, тестер только `tests/**`.
- **Ревьюер (Claude)** каждые ~30 мин: независимо принимает готовые ветки (зелёный CI — НЕ
  доказательство), мержит в `main`, раздаёт следующее. Замечания — в задачу, не мержить.

Каждая пара — свой worktree (`wt-<lane>-codex`, `wt-<lane>-test`) и свой замок, потому что
кодер и тестер — РАЗНЫЕ юзеры и не могут делить один рабочий каталог.

---

## 2. Предпосылки (проверить до настройки пары-N)

1. **Antigravity CLI** в `/usr/local/bin/agy`, **залогинен под каждым юзером пары**
   (`agyN-codex`, `agyN-test`) **eligible-аккаунтом**. Проверка eligibility (КРИТИЧНО):
   ```bash
   sudo -u agyN-codex -H bash -lc 'timeout 90 agy -p "ответь: ok" --dangerously-skip-permissions' >/tmp/e.txt 2>&1
   grep -qiE "eligib|not available" /tmp/e.txt && echo "НЕ eligible — перелогинься другим аккаунтом" || echo "OK"
   ```
   Если «not available in your location» — аккаунт/регион не подходит из текущего выхода прокси
   (см. грабли §7). Перелогинься в agy этого юзера eligible-аккаунтом (нужен рабочий стол).
2. **Node 22**, `git`, репо-чекаут: `/srv/projects/Agent projects/business-platform`.
3. **Forgejo-аккаунты** `agyN-codex`/`agyN-test` с write-доступом и своими SSH-ключами
   (см. `agents/pair/SETUP-ON-SERVER.md` и память проекта про пер-аккаунтную аутентификацию).
4. Группа `krona-agents` существует (общий доступ к `.git`). Если нет: `sudo groupadd -f krona-agents`.

---

## 3. Обёртки (уже в репо — трогать не нужно)

- `agents/pair/cron/pair-coder-tick.sh`, `pair-tester-tick.sh` — универсальные для всех пар.
- **Аккаунт выводится из полосы автоматически:** `N="${LANE#pair}"; ID="agy${N}-codex"`
  (pair→agy-codex, pair2→agy2-codex, **pair4→agy4-codex**, pair5→agy5-codex).
- **Env-параметры крон-строки:**
  - `KRONA_PAIR_LANE` — полоса (pair4/pair5…);
  - `KRONA_WT` — свой worktree (обязательно, т.к. кодер и тестер — разные юзеры);
  - `KRONA_LOCK` — свой замок (`/tmp/...`);
  - `KRONA_AGY` — путь к agy (`/usr/local/bin/agy`);
  - `KRONA_AGY_TIMEOUT` — таймаут print-режима (**дефолт 25m** — не занижать, см. §7).
- Промпты кодера/тестера — `agents/pair/cron/coder-prompt.txt` / `tester-prompt.txt`
  (читаются из `origin/main`, поэтому правки промпта применяются без обновления скрипта).
- **Важно:** сам скрипт-обёртка исполняется С ДИСКА из главного чекаута. Если правишь
  `*-tick.sh`, на сервере надо подтянуть чекаут: `git checkout origin/main -- agents/pair/cron/*.sh`.

---

## 4. Настройка новой пары (пример: ПАРА-4 = agy4-codex/agy4-test)

Всё под `ochenstarik` (владелец `.git`), с sudo. Замени `4`/`agy4-*`/`pair4` на своё для пары-5.

### Блок 1 — worktree'ы + доступ
```bash
REPO="/srv/projects/Agent projects/business-platform"
for w in wt-pair4-codex wt-pair4-test; do git -C "$REPO" worktree add --detach /srv/projects/$w origin/main; done
for u in agy4-codex agy4-test; do sudo usermod -aG krona-agents $u; done
sudo chgrp -R krona-agents "$REPO/.git" /srv/projects/wt-pair4-codex /srv/projects/wt-pair4-test
sudo chmod -R g+rwX          "$REPO/.git" /srv/projects/wt-pair4-codex /srv/projects/wt-pair4-test
sudo find "$REPO/.git" -type d -exec chmod g+s {} +
for uw in "agy4-codex:wt-pair4-codex" "agy4-test:wt-pair4-test"; do u=${uw%%:*}; w=${uw##*:}; sudo -u $u git config --global --add safe.directory "$REPO"; sudo -u $u git config --global --add safe.directory /srv/projects/$w; done
# проверка записи:
for uw in "agy4-codex:wt-pair4-codex" "agy4-test:wt-pair4-test"; do u=${uw%%:*}; w=${uw##*:}; sudo -u $u bash -lc "cd /srv/projects/$w && git fetch -q origin && touch .t && rm .t && echo '$u OK'" || echo "$u FAIL"; done
```

### Блок 2 — per-user кроны (каждый под своим юзером)
```bash
W="/srv/projects/Agent projects/business-platform/agents/pair/cron"
( sudo -u agy4-codex crontab -l 2>/dev/null; echo "*/5 * * * * KRONA_PAIR_LANE=pair4 KRONA_AGY=/usr/local/bin/agy KRONA_WT=/srv/projects/wt-pair4-codex KRONA_LOCK=/tmp/krona-pair4-codex.lock \"$W/pair-coder-tick.sh\" >> ~/krona-pair4-coder.log 2>&1" ) | sudo -u agy4-codex crontab -
( sudo -u agy4-test  crontab -l 2>/dev/null; echo "*/5 * * * * KRONA_PAIR_LANE=pair4 KRONA_AGY=/usr/local/bin/agy KRONA_WT=/srv/projects/wt-pair4-test  KRONA_LOCK=/tmp/krona-pair4-test.lock  \"$W/pair-tester-tick.sh\" >> ~/krona-pair4-tester.log 2>&1" ) | sudo -u agy4-test crontab -
# проверка:
for u in agy4-codex agy4-test; do echo "-- $u:"; sudo -u $u crontab -l | tail -1; done
```

### Блок 3 — структура папок пары в git (один раз, коммитит ревьюер)
`agents/pair4/{coder-inbox,review,rework,done,backlog}/.gitkeep` — создать и влить в main.

Пара поедет на ближайшем 5-мин тике.

---

## 5. Раздача задач паре

- Файл в `agents/pair4/coder-inbox/<ID>.md`, **ровно ОДНА задача за раз**.
- Обязательно указать: полосу `pair4`, ветку `pair4/<name>`, пакет, новый файл, сигнатуру,
  требования (что проверяет тестер), границы.
- Шаблон см. в любой `agents/pair*/coder-inbox/*.md` (напр. PILOT-4, API-5).
- **Пометки, снижающие брак** (обязательно писать в задаче):
  - «Реализуй ПОЛНОСТЬЮ, не заглушку; до зелёного `npm test` до переноса в review».
  - «Импорты из `@krona/core` (пакетно), НЕ из `../../core/dist/*`».
  - «Деньги/количества — только целые минорные единицы на bigint; никаких Number/parseFloat/toFixed».
- Проверить отсутствие дубля через `git grep` перед раздачей.

---

## 6. Роль Claude-ревьюера (промпт для крона другого Claude)

Другой Claude может вести приёмку по этому промпту (крон каждые ~30 мин):

> Плановая авто-приёмка. 1) `git fetch origin`. 2) Смотри ветки `pairN/*` — где последний
> коммит сделал ТЕСТЕР, ветка готова. 3) Независимая приёмка: границы файлов (кодер не трогал
> tests/**, тестер — src/**), НЕТ заглушек (`grep "не реализовано"` = 0), импорты из `@krona/core`
> (не `../dist`), деньги на bigint (нет Number/parseFloat/toFixed), нет секретов, мутационная
> проверка. 4) Создай PR, дождись ЗЕЛЁНОГО CI, влей только если CI зелёный И приёмка чистая
> (delete_branch_after_merge). Замечания — не мержить, вынести в задачу как «Замечание приёмки».
> 5) Держать main зелёным — приоритет. НЕ форс-мержить красный CI. 6) Простаивающим парам —
> следующую задачу, непересекающиеся полосы, ровно одна в inbox. 7) Перед `check-docs --write-stats`
> убрать `dist/` (иначе счёт .md разойдётся с CI). Атрибуция на коммитах/PR.

Токен Forgejo и доступ к репо — как у основного ревьюера.

---

## 7. Грабли (мы на них наступили — не повторяй)

1. **print-timeout = заглушки.** `agy -p` по умолчанию режется на **5 минут**. Кодер публикует
   сигнатуры (быстро), потом Gemini Pro реализует — и не успевает → в ветке заглушка, каждый тик
   по кругу. ФИКС: `--print-timeout 25m` в обёртке (env `KRONA_AGY_TIMEOUT`). Уже в обёртках.
2. **Eligibility по локации.** Antigravity отвергает аккаунт, если выход прокси в «неподходящей»
   стране: `Eligibility check failed: not available in your location`. Пары под аккаунтом
   `ochenstarik` падали, а под собственными eligible-аккаунтами (agy3/agy4) — работали. Вывод:
   **каждая пара под своим юзером и своим eligible-аккаунтом**, НЕ под общим ochenstarik.
3. **Каждой паре — свой worktree и свой замок** (кодер и тестер разные юзеры, общий каталог/замок
   по правам не сработает).
4. **`dist/` ломает check:docs.** `scripts/check-docs.mjs` считает ВСЕ `.md` (не уважает .gitignore
   и не пропускает `dist/`). После `npm run build` появляется `apps/admin/dist/ASSETS.md` и счёт
   расходится с CI → красный Docs. Чистить `find . -type d -name dist -not -path '*/node_modules/*' -exec rm -rf {} +`
   перед `check:docs --write-stats`.
5. **НЕ форс-мержить красный CI.** Даже если локально зелено — расхождение local↔CI реально (см. §4).
6. **git-идентичность per-account** — у каждого агента свой SSH-ключ/alias (`krona-<agent>`) или
   дефолтный блок `~/.ssh/config` на свой ключ (см. память `agy-fleet-git-and-proxy`).
7. **Импорт из `../../core/dist/*`** ломает typecheck (`TS2307`). Всегда пакетно: `@krona/core`.

---

## 8. Как понять, что пара поехала

- Лог: `/home/agyN-codex/krona-pairN-coder.log` — строки каждые 5 мин, `[pairN] кодер (agyN-codex): есть работа`
  и запуск agy **без** `Eligibility check failed` / `Permission denied` / `command not found`.
- Через несколько минут в Forgejo появляется ветка `pairN/<task>` (сначала сигнатуры кодера,
  потом реализация, затем коммит тестера = готово к приёмке).
- Если ветки нет за ~10 мин, а лог пуст/нет файла — крон не стартует (проверь `crontab -l` юзера,
  что cron `enabled`). Если в логе ошибка — лечи по §7.

---

*Связанные: `agents/pair/SETUP-ON-SERVER.md` (базовая установка), `agents/pair/PAIR-LOOP.md`
(протокол пары), `agents/PAIRED-TESTING.md` (мутационная дисциплина).*
