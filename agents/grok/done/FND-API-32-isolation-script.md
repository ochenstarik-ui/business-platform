# Отчёт: FND-API-32 — команду проверки изоляции нельзя выполнить

- **Задание:** `../inbox/FND-API-32-isolation-script.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/isolation-script` / `84a05ef5d6432b3ba0b070f62ea3cfe74fb86d0e`
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`apps/api/scripts/prepare-runtime.sh`** — общие шаги сборки runtime, как раньше в `Dockerfile`:
   - `npm ci --prefix apps/api/runtime`
   - `tsc` по `tsconfig.core-docker.json` и `tsconfig.docker.json`
   - `npm prune --omit=dev --prefix apps/api/runtime`
   - `core-runtime-package.json` → `apps/api/.docker/core/package.json`

2. **`apps/api/Dockerfile`** — `RUN` больше не дублирует шаги: вызывает `bash apps/api/scripts/prepare-runtime.sh`. Финальный слой по-прежнему кладёт `.docker/core` в `apps/api/node_modules/@krona/core`.

3. **`apps/api/scripts/test-isolation.sh`** + **`apps/api/package.json`** (`test:isolation`):
   - до сборки — внятный отказ, если нет `MIGRATION_DATABASE_URL` и/или `DATABASE_URL` (список недостающих, куда смотреть);
   - вызывает `prepare-runtime.sh`;
   - временно кладёт скомпилированное ядро в `apps/api/node_modules/@krona/core` (чтобы Node не ходил в workspace `packages/core` с `.ts` exports);
   - запускает `dist/db/isolation-test.js`;
   - по `EXIT` снимает overlay, чтобы не ломать обычные vitest spy на ESM-экспортах `@krona/core`.

4. **`.gitignore`** — добавлен `apps/api/.docker/` (артефакт prepare, как `dist`).

`apps/api/src/**` и сама проверка изоляции не менялись.

## Как проверено

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5589 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

Без env:

```text
test:isolation: не заданы переменные окружения:
  - MIGRATION_DATABASE_URL
  - DATABASE_URL
…
```

С фиктивными URL (живой Postgres / `psql` в этой среде нет): команда проходит prepare и резолв `@krona/core`, доходит до `spawn psql` (`ENOENT`) — **не** падает на `ERR_UNKNOWN_FILE_EXTENSION` / `.ts` из `packages/core`. Прогон на живой базе — на приёмке.

## Что не сделано

- PR не открывался.
- `assignments.yaml` не трогался (FND-* не на доске).
- Живой isolation-test на Postgres здесь не гонялся.
- `psql` в PATH на этой машине нет — ожидаемо для локальной среды агента.

## Замечено рядом

Нет.

## Вопросы к приёмке

Нет. Просьба с домашней базы: `cd apps/api && npm run test:isolation` при заданных `MIGRATION_DATABASE_URL` и `DATABASE_URL`.
