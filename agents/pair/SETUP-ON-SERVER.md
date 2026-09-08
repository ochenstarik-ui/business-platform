# Установка петли пары и аналитика на сервере (реальное окружение)

Сервер `192.168.1.81`, всё под юзером **`ochenstarik`**, один общий чекаут:
`"/srv/projects/Agent projects/business-platform"` (путь с пробелом!). Запуск
агентов — `/home/ochenstarik/.local/bin/agy -p "<промпт>" --dangerously-skip-permissions`
(как в кроне antigravity-3). Node 22 уже стоит.

**Ключевое:** много агентов в ОДНОМ рабочем дереве дерутся в git. Поэтому у
пары и аналитика — **свои git-worktree** (общий `.git`, отдельные рабочие
папки). Кодер и тестер одной пары делят ОДИН worktree и ОДИН замок
(`/tmp/krona-<lane>.lock`) — они работают по очереди, конфликта веток нет.

## 1. Обновить репозиторий и создать worktree (один раз)
```bash
REPO="/srv/projects/Agent projects/business-platform"
cd "$REPO" && git fetch origin && git switch main && git pull --ff-only
git -C "$REPO" worktree add /srv/projects/wt-pair    main   # пара-1
git -C "$REPO" worktree add /srv/projects/wt-analyst main   # аналитик
git worktree list    # проверить
```
(Обёртки создадут worktree и сами при первом запуске, но лучше явно.)

## 2. Проверить окружение
```bash
node -v                         # v22.x
which agy || ls -l /home/ochenstarik/.local/bin/agy   # лаунчер на месте
systemctl is-enabled cron       # enabled (переживёт ребут)
```
Если `agy` в другом месте — задать в кроне `KRONA_AGY=/путь/к/agy`.

## 3. Крон (crontab -e под ochenstarik) — каждые 5 минут
Пути с пробелом обязательно в кавычках.
```
*/5 * * * * "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-coder-tick.sh"  >> ~/krona-pair-coder.log  2>&1
*/5 * * * * "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-tester-tick.sh" >> ~/krona-pair-tester.log 2>&1
*/5 * * * * "/srv/projects/Agent projects/business-platform/agents/audit/cron/analyst-tick.sh"    >> ~/krona-analyst.log     2>&1
```
Вторая пара (позже, своя полоса и свой worktree):
```
# сначала: git -C "$REPO" worktree add /srv/projects/wt-pair2 main
*/5 * * * * KRONA_PAIR_LANE=pair2 "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-coder-tick.sh"  >> ~/krona-pair2-coder.log  2>&1
*/5 * * * * KRONA_PAIR_LANE=pair2 "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-tester-tick.sh" >> ~/krona-pair2-tester.log 2>&1
```

### Пара под РАЗДЕЛЬНЫМИ OS-юзерами (pair3 и далее)
Пары 1/2 крутятся под `ochenstarik` (оба роли в общем worktree под общим замком).
Пара-3 сделана иначе: **кодер под юзером `agy3-codex`, тестер под `agy3-test`** —
чтобы каждый использовал СВОЙ лимит модели (agy-логин своего юзера) и СВОЙ
ssh-ключ (пуш под своим именем). Разные юзеры не могут делить один worktree/замок,
поэтому у каждого — свой worktree и свой замок (override'ы `KRONA_WT`/`KRONA_LOCK`).
Обёртка сама выводит аккаунт из полосы: `pair3`→`agy3-codex`/`agy3-test`.

Подготовка worktree (под `ochenstarik`, владельцем `.git`), затем отдать доступ
рабочим юзерам через общую группу:
```bash
REPO="/srv/projects/Agent projects/business-platform"
git -C "$REPO" worktree add /srv/projects/wt-pair3-codex main
git -C "$REPO" worktree add /srv/projects/wt-pair3-test  main
# доступ на запись рабочим юзерам (группа + write на worktree и на служебные
# записи .git/worktrees/*): вариант — общая группа krona-agents
sudo groupadd -f krona-agents
sudo usermod -aG krona-agents agy3-codex; sudo usermod -aG krona-agents agy3-test
sudo chgrp -R krona-agents /srv/projects/wt-pair3-codex /srv/projects/wt-pair3-test "$REPO/.git/worktrees"
sudo chmod -R g+rwX          /srv/projects/wt-pair3-codex /srv/projects/wt-pair3-test "$REPO/.git/worktrees"
# сам объектный store .git тоже должен быть читаем группой (чтение объектов)
sudo chgrp -R krona-agents "$REPO/.git"; sudo chmod -R g+rX "$REPO/.git"
```
Крон КОДЕРА — под `agy3-codex` (`sudo -u agy3-codex crontab -e`):
```
*/5 * * * * KRONA_PAIR_LANE=pair3 KRONA_WT=/srv/projects/wt-pair3-codex KRONA_LOCK=/tmp/krona-pair3-codex.lock "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-coder-tick.sh" >> ~/krona-pair3-coder.log 2>&1
```
Крон ТЕСТЕРА — под `agy3-test` (`sudo -u agy3-test crontab -e`):
```
*/5 * * * * KRONA_PAIR_LANE=pair3 KRONA_WT=/srv/projects/wt-pair3-test KRONA_LOCK=/tmp/krona-pair3-test.lock "/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-tester-tick.sh" >> ~/krona-pair3-tester.log 2>&1
```
Если `agy` не в PATH у этих юзеров — добавь в строку `KRONA_AGY=/путь/к/agy`.
Проверка перед кроном (под каждым юзером): сухой прогон обёртки; в логе не должно
быть `Permission denied` на worktree/`.git` и `command not found` на `node`/`agy`.

## 4. Авторство и доступ git
- Обёртка сама ставит `GIT_AUTHOR_*`/`GIT_COMMITTER_*` по роли (кодер →
  `agy-codex`, тестер → `agy-test`, аналитик → `agy-analitiks`; pair2 →
  `agy-codex2`/`agy-test2`). Отдельно настраивать не нужно.
- Push идёт по SSH через `origin`. Владелец `ochenstarik` имеет доступ, так что
  дефолтного ключа достаточно. Если хочешь пушить именно ключом агента —
  добавь в крон-строку `GIT_SSH_COMMAND="ssh -i ~/.ssh/<ключ-агента> -o IdentitiesOnly=yes"`.
- **Секреты (ключи модели/токены) в git не класть.** Авторизация Antigravity к
  моделям — в штатном окружении `agy`, не в репозитории.

## 5. Сухой прогон
```bash
"/srv/projects/Agent projects/business-platform/agents/pair/cron/pair-coder-tick.sh"; echo "exit=$?"
```
Ожидание: в `agents/pair/coder-inbox/` лежит `PILOT-1-money-split.md` — кодер
должен взять её в работу в worktree `wt-pair`. При Node<20 обёртка напишет
`FATAL`. Ошибок `command not found` на `node`/`agy` быть не должно.

## 6. Переживание перезагрузки
Записи `crontab` персистентны, `cron` уже `enabled` — после ребута агенты
возобновятся на ближайшем тике. `@reboot` не нужен. Worktree сохраняются.
Интерактивные PuTTY-сессии перезагрузку/закрытие окна не переживают, крон —
переживает; в этом и смысл.

## 7. Отчёт (верни владельцу)
- `git worktree list`; `crontab -l` (без секретов); `node -v`; путь `agy`;
- результат сухого прогона; подтверждение, что тики идут после закрытия окон.

## Границы
- Никаких токенов/ключей в git, обёртки, crontab, логи.
- Существующие крон-строки antigravity-3/qwen и системные конфиги не трогать
  (только добавить свои). Перед правкой системного файла — бэкап.
- Агенты в `main` напрямую не мержат: пушат ветку, приёмку/вливание делает
  ревьюер (claude).
