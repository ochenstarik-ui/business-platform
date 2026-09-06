# Установка петли пары на сервере (задание агенту с доступом к серверу)

Поднять cron-петлю кодера и тестировщика на сервере `192.168.1.81`, чтобы после
закрытия окон PuTTY всё крутилось само. Секретов в git не класть.

## Дано
- Учётки: `agy-codex` (кодер), `agy-test` (тестировщик). Обе на этом сервере.
- Node 22 уже поставлен для обеих (через nvm).
- Репозиторий склонирован у каждой: `~/business-platform` (проверь фактический путь).
- Обёртки уже в репозитории:
  `agents/pair/cron/pair-coder-tick.sh`, `agents/pair/cron/pair-tester-tick.sh`.
  Они сами грузят Node 22 и читают машинный конфиг `~/.krona-pair.env`.
- Крон на сервере есть и активен (`/usr/bin/crontab`, служба `cron`).

Всё ниже сделать **для каждой из двух учёток**, работая под самой учёткой
(`su - agy-codex` / `su - agy-test`) либо через `sudo -u` / `crontab -u`.

## 1. Проверить окружение под учёткой
- `node -v` = `v22.x` (nvm подхватился). Если нет — почини default: `nvm alias default 22`.
- `ls ~/business-platform && (cd ~/business-platform && git pull --ff-only)` — репозиторий на месте, тянется.

## 2. Определить ТОЧНУЮ headless-команду Antigravity
Обёртка запускает агента переменной `RUN_AGENT`. Нужна **реальная**
неинтерактивная команда твоего Antigravity CLI — узнай её (`antigravity --help`,
документация). Плейсхолдер из прошлых версий (`antigravity run --headless
--prompt-file ...`) — это **догадка, не факт**. Команда должна:
- запустить агента **разово, без интерактива**;
- скормить ему файл-подсказку роли:
  - кодер → `$KRONA_PAIR_REPO/agents/pair/cron/coder-prompt.txt`
  - тестер → `$KRONA_PAIR_REPO/agents/pair/cron/tester-prompt.txt`
- отработать и завершиться (не висеть в интерактиве).

## 3. Создать `~/.krona-pair.env` (НЕ в git), `chmod 600`
Под кодером:
```
KRONA_PAIR_REPO=/home/agy-codex/business-platform
KRONA_PAIR_RUN_AGENT='<реальная headless-команда Antigravity со скормленным coder-prompt.txt>'
```
Под тестером — аналогично, свой путь и `tester-prompt.txt`.
Затем `chmod 600 ~/.krona-pair.env`.

## 4. Поставить крон каждые 5 минут
`crontab -e` под учёткой:
- кодер:
  ```
  */5 * * * * /home/agy-codex/business-platform/agents/pair/cron/pair-coder-tick.sh >> ~/krona-pair-coder.log 2>&1
  ```
- тестер:
  ```
  */5 * * * * /home/agy-test/business-platform/agents/pair/cron/pair-tester-tick.sh >> ~/krona-pair-tester.log 2>&1
  ```
- аналитик (agy-analitiks):
  ```
  */5 * * * * /home/agy-analitiks/business-platform/agents/audit/cron/analyst-tick.sh >> ~/krona-analyst.log 2>&1
  ```
  (просыпается только на код-мерж в main; протокол agents/audit/POST-MERGE-AUDIT.md)
Проверь: `crontab -l` показывает строку; `systemctl is-active cron` = active.

## 5. Сухой прогон (до кроновского тика)
Запусти обёртку вручную один раз под учёткой:
```
/home/agy-codex/business-platform/agents/pair/cron/pair-coder-tick.sh; echo "exit=$?"
```
Ожидание:
- в `coder-inbox/` сейчас лежит `PILOT-1-money-split.md` — значит кодер должен
  **взять её в работу** (создать ветку `pair/money-split`, писать `src/**`);
- у тестера при пустом `review/`, но задаче в `coder-inbox/`, обёртка тоже
  разбудит агента — он ждёт коммит кодера с сигнатурами и пишет тесты;
- если Node < 20 — обёртка напишет `FATAL: Node ... слишком старый` (значит env
  не подхватил Node 22 — почини nvm default);
- ошибок `command not found` на `node`/`npm`/`antigravity` быть не должно.

## 6. Проверка durability
Закрой все окна/сессии PuTTY, подожди 5-10 минут, посмотри логи:
```
tail ~/krona-pair-coder.log
```
Тики должны идти **без открытых окон**.

## 6a. Переживание перезагрузки сервера

Периодические `crontab -e` записи лежат в спуле и переживают ребут сами — cron
перечитает их при старте и агенты возобновятся на ближайшем тике. Нужно лишь
убедиться, что **служба cron стартует на буте**:

```
systemctl is-enabled cron   # или crond — должно быть "enabled"
```
Если вдруг "disabled" — включить: `sudo systemctl enable --now cron` (или `crond`).
(На 192.168.1.81 проверено: уже `enabled` + `active`.)

Отдельная строка `@reboot` для периодических задач НЕ нужна — они и так
возобновятся. Интерактивные PuTTY-сессии перезагрузку не переживают, крон —
переживает; в этом и смысл.

## 7. Отчёт (верни владельцу)
- путь репозитория у каждой учётки и `node -v`;
- `crontab -l` каждой (без секретов);
- точная `RUN_AGENT`-команда (без токенов/паролей);
- результат сухого прогона (exit, что сделал агент);
- подтверждение, что петля идёт после закрытия окон.

## Границы (жёстко)
- **Никаких** API-ключей, токенов, паролей: ни в git, ни в обёртки, ни в
  crontab, ни в логи. Авторизацию Antigravity к моделям держи в его штатном
  хранилище/переменных окружения учётки, не в репозитории. Секреты в stdout/
  stderr не выводить.
- `~/.krona-pair.env` — только путь и команда запуска, без токенов; `chmod 600`.
- Существующие CI-workflow (`.forgejo/`, `.github/`) и системные конфиги не
  трогать. Перед правкой любого системного файла — бэкап.
- Агенты в `main` напрямую не пушат: они пушат ветку `pair/<задача>`, приёмку и
  вливание делает ревьюер (claude). Ничего в этой части не менять.
