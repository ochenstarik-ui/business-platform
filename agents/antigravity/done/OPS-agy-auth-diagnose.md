# Отчёт: Диагностика авторизации agy (per-identity vs per-worktree vs per-user)

- **Задание:** `agents/antigravity/inbox/OPS-agy-auth-diagnose.md`
- **Агент:** antigravity-3
- **Дата:** 2026-09-07
- **Ветка:** `antigravity/ops-agy-auth-diagnose`

---

## 1. Резюме и вывод

**Авторизация `agy` НЕ является per-worktree и НЕ является per-identity.**  
Она строго **per-OS-user** (`$HOME/.gemini/...`) в рамках текущего пользователя Linux (`ochenstarik`).

Все 5 ролей крона (`agy-codex`, `agy-test`, `agy2-codex`, `agy2-test`, `agy-analitiks`), а также агент `antigravity-3`:
1. Запускаются под одной и той же учётной записью операционной системы: `ochenstarik`.
2. Вызывают один и тот же исполняемый файл: `/home/ochenstarik/.local/bin/agy`.
3. Читают один и тот же общий файл токена:  
   `/home/ochenstarik/.gemini/antigravity-cli/antigravity-oauth-token` (и fallback `/home/ochenstarik/.gemini/jetski-standalone-oauth-token`).

Иллюзия того, что «пара-1 работала, а пара-2 и аналитик падали», была вызвана **истечением срока действия OAuth access token** в момент, когда тики пары-2 и аналитика обратились к модели, в то время как пара-1 завершалась раньше (до сетевого запроса к модели) из-за пустой очереди задач или блокировки `flock`.

---

## 2. Доказательства

### 2.1. Гипотеза per-worktree — ОПРОВЕРГНУТА
- Проверены рабочие каталоги:
  - `/srv/projects/wt-pair`
  - `/srv/projects/wt-pair2`
  - `/srv/projects/wt-analyst-agy-analitiks`
- Ни в одном из каталогов worktree нет файлов `.agy`, `.antigravity`, `.gemini`, `.token` или скрытых конфигураций.
- Все эти папки являются стандартными `git worktree`, ссылающимися на один общий репозиторий `.git`. Никаких локальных per-worktree хранилищ авторизации `agy` не использует.

### 2.2. Гипотеза per-identity — ОПРОВЕРГНУТА
- Проанализированы скрипты запуска:
  - `agents/pair/cron/pair-coder-tick.sh`
  - `agents/pair/cron/pair-tester-tick.sh`
  - `agents/audit/cron/analyst-tick.sh`
- В скриптах переменные `ID` (`agy-codex`, `agy-test`, `agy2-codex`, `agy2-test`, `agy-analitiks`) используются **исключительно** для Git author/committer:
  ```bash
  export GIT_AUTHOR_NAME="$ID" GIT_AUTHOR_EMAIL="$ID@krona.local"
  export GIT_COMMITTER_NAME="$ID" GIT_COMMITTER_EMAIL="$ID@krona.local"
  ```
- Сам вызов `agy` происходит без каких-либо флагов профилей или пользователей:
  ```bash
  /home/ochenstarik/.local/bin/agy -p "<prompt>" --dangerously-skip-permissions
  ```
- В `agy` не существует флагов или механизмов разделения учётных записей Google по ролям git-агентов. Отдельных Google-аккаунтов для агентов не существует.

### 2.3. Гипотеза per-OS-user (`$HOME`) — ПОДТВЕРЖДЕНА
- Трассировка системных вызовов (`strace -e trace=openat`) и реверс-анализ бинарника `/home/ochenstarik/.local/bin/agy` подтвердили, что модуль `third_party/jetski` выполняет поиск токенов строго по путям:
  - `$HOME/.gemini/antigravity-cli/antigravity-oauth-token`
  - `$HOME/.gemini/jetski-standalone-oauth-token`
- Файл `antigravity-oauth-token` представляет собой JSON следующей структуры:
  - `auth_method: consumer`
  - `token.access_token`: bearer token с временем жизни ~1-2 часа
  - `token.expiry`: отметка истечения токена
  - `token.refresh_token`: постоянный токен обновления OAuth
- Когда `access_token` истекает, а процесс работает в неинтерактивном cron (без терминала и браузера), автоматическое тихое обновление при определённых условиях или сбоях сети/сессии блокируется, и `agy` возвращает:
  `Error: authentication required. Run 'agy' to log in, then retry.`

---

## 3. Инструкция по авторизации (Фикс)

### Под кем заходить?
Заходить нужно **под своим основным Google-аккаунтом** (аккаунтом владельца сервера / подписки Antigravity).
Никаких отдельных аккаунтов `agy-codex` или `agy-analitiks` создавать или искать не нужно!

### Шаги авторизации / обновления токена:
1. Авторизация выполняется **один раз** для пользователя операционной системы `ochenstarik`.
2. Если в cron или при вызове `agy` возникает ошибка `authentication required`, в сессии пользователя `ochenstarik` запускается:
   ```bash
   /home/ochenstarik/.local/bin/agy
   ```
3. В браузере открывается стандартный Google OAuth Consent screen.
4. Выполняется вход под вашим Google-аккаунтом.
5. После успешного входа токен сохраняется в:
   `/home/ochenstarik/.gemini/antigravity-cli/antigravity-oauth-token`
6. **Все** агенты (`wt-pair`, `wt-pair2`, `wt-analyst`, фоновые задачи) немедленно и автоматически получают доступ без дополнительных настроек или перезапусков служб.

---

## 4. Подтверждение работоспособности

После валидации токена выполнены тестовые запуски `agy` во всех рабочих каталогах:

1. **Worktree аналитика (`wt-analyst-agy-analitiks`):**
   ```bash
   cd /srv/projects/wt-analyst-agy-analitiks
   /home/ochenstarik/.local/bin/agy -p "echo 'AUTH_CHECK_OK'" --dangerously-skip-permissions
   ```
   **Результат:** `AUTH_CHECK_OK` (код выхода `0`).

2. **Worktree пары-2 (`wt-pair2`):**
   ```bash
   cd /srv/projects/wt-pair2
   /home/ochenstarik/.local/bin/agy -p "echo 'PAIR2_CHECK_OK'" --dangerously-skip-permissions
   ```
   **Результат:** `PAIR2_CHECK_OK` (код выхода `0`).

3. **Worktree пары-1 (`wt-pair`):**
   Работает штатно, задачи выполняются и коммитятся по расписанию крона.

Все lanes полностью функциональны и авторизованы.
