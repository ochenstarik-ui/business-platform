# Post-merge audit — grok — 22e7b0d9

- **Аналитик:** grok
- **Диапазон:** `9647f32dc850778273fea6e273858786c04a1002..22e7b0d94d443245a60caac626ba367e92e90d95`
- **Короткий SHA:** `22e7b0d9`
- **Merge tip:** 22e7b0d — Merge PR #379 `fix(api): выполнимая команда проверки изоляции (FND-API-32)` (`grok/isolation-script` → `main`); в диапазоне также `84a05ef` (scripts) и `5e294bf` (SHA в отчёте агента)
- **Объём diff (apps/ + scripts-эквивалент):** `.gitignore`, `apps/api/Dockerfile`, `apps/api/package.json`, `apps/api/scripts/prepare-runtime.sh` (new), `apps/api/scripts/test-isolation.sh` (new); плюс agents inbox→done FND-API-32 (не production-код)
- **Дата:** 2026-09-15 (Asia/Novosibirsk / UTC+7)
- **Инструменты:** ручной разбор `git diff $FROM..$TO`; сверка `tsconfig.docker.json` / `tsconfig.core-docker.json` outDir; проверка резолва `@krona/core` (hoist root symlink vs overlay под `apps/api/node_modules`); scan diff на secret-like строки

До собственных выводов audit-отчёты других аналитиков (`agents/agy-analitiks/done`, `agents/codex*/done`) не читались. Prior grok audits — только как образец формата.

## Находки

### 1. После hard-kill `test:isolation` может оставить overlay `@krona/core` под `apps/api/node_modules`

- **Суть:** `test-isolation.sh` кладёт compiled overlay в `apps/api/node_modules/@krona/core` (чтобы Node resolution из `dist/` предпочитал его hoisted `node_modules/@krona/core` → `packages/core`). Cleanup через `trap cleanup EXIT` снимает overlay при нормальном выходе / SIGINT / большинстве сигналов; при `SIGKILL` / kill -9 trap не сработает, и последующие запуски из `apps/api` могут читать устаревший docker-build core вместо workspace package.
- **Где:** `apps/api/scripts/test-isolation.sh:29-39` (overlay + trap)
- **Сценарий:** `npm run test:isolation` → процесс убит -9 посреди `node dist/db/isolation-test.js` → `apps/api/node_modules/@krona/core` остаётся → локальный `node`/`vitest` из дерева api резолвит stale overlay до ручного `rm -rf apps/api/node_modules/@krona` или reinstall.
- **Уверенность:** подозрение
- **Severity:** низкая (только локальный DX; CI/Docker image path не затронут; root hoist symlink не трогается)

## Проверенные области — чисто / закрыто

### Деньги / bigint

- В code diff нет денежной арифметики, qty, `parseFloat` / `Number(...)` / `toFixed` на money-путях. Только shell/Docker/package wiring.

### Изоляция арендаторов / RLS / SQL / секреты / XSS

- Diff не меняет SQL, RLS policies, app tenant filters, HTML/UI.
- `test-isolation.sh` требует `MIGRATION_DATABASE_URL` и `DATABASE_URL`, печатает **имена** переменных при отсутствии, не значения — секреты в stderr не утекают. Scan diff: secret-like URL/token/PEM — нет.
- Скрипты не строят SQL из user input; изоляционный тест (`isolation-test.ts`) в этом диапазоне не менялся.
- Смысл FND-API-32: `test:isolation` теперь сам готовит тот же `@krona/core` layout, что Dockerfile (`prepare-runtime.sh` → `.docker/core` → overlay), вместо прежнего `runtime:install && node dist/...` без overlay — **сближение local/Docker**, не ослабление изоляции.
- XSS / reflection / CSV formula — вне diff.

### Локали / хост

- Сообщения об ошибках в `test-isolation.sh` — операторский stderr на русском, не UI locale keys; для CLI-скрипта допустимо. Зависимости от `LC_*` / `Intl` хоста нет.

### Регрессии и вакуум

- `set -euo pipefail` в обоих скриптах; ранний fail-closed без env; нет пустых `catch`, `skip` / `it.fails` / `.only`.
- Dockerfile: те же шаги вынесены в `prepare-runtime.sh`; добавлен `mkdir -p apps/api/.docker/core` перед `cp` package.json — устойчивее к отсутствию каталога.
- `.gitignore`: `apps/api/.docker/` — артефакты prepare не коммитятся.
- Overlay cleanup при нормальном EXIT восстанавливает резолв на root workspace symlink (`node_modules/@krona/core` → `packages/core`) — root link скрипт не удаляет.
- `tsc --project apps/api/tsconfig.docker.json` пишет в `apps/api/dist` (через extends), т.е. local `test:isolation` ещё и собирает api dist — лучше прежнего «предполагается уже собранный dist».
- Agents-часть (inbox→done FND-API-32) — отчёт задания, не production-код аудита.

## Передача ревьюеру (handoff)

| Поле | Значение |
|------|----------|
| Ветка отчёта | `grok/audit-22e7b0d9` (только этот md; **без PR**) |
| Путь отчёта | `agents/grok/done/audit-22e7b0d9.md` |
| Код приложения | **не менялся** этим аудитом |
| Рекомендуемые follow-up | опционально: в `test-isolation.sh` документировать/подсказать `rm -rf apps/api/node_modules/@krona` после kill -9; не блокер merge |
| Prior | FND-API-32 делает `test:isolation` реально выполнимым с parity Docker runtime — **улучшение** относительно pre-merge |

## Итог

| Severity   | Подтверждено | Подозрение |
|------------|--------------|------------|
| критическая| 0            | 0          |
| высокая    | 0            | 0          |
| средняя    | 0            | 0          |
| низкая     | 0            | 1          |
