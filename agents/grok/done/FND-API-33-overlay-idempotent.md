# Отчёт: FND-API-33 — оставшийся слой ядра переживёт убитый прогон

- **Задание:** `../inbox/FND-API-33-overlay-idempotent.md` (перенесён в done)
- **Агент:** grok
- **Дата:** 2026-09-15
- **Ветка / коммиты:** `grok/overlay-idempotent` / `902e48f33fc75daf941d43afacd0a7b816d08f38`
- **PR:** не открывался (по протоколу)

## Что сделано

1. **`apps/api/scripts/test-isolation.sh`** — сразу после `cd` в корень API, до проверки env и до `prepare-runtime.sh`, добавлено:
   - `rm -rf node_modules/@krona/core` по явному относительному пути (не по переменной, которая может оказаться пустой);
   - комментарий, зачем это нужно (`kill -9` обходит `trap ... EXIT`).
2. Ловушку `trap cleanup EXIT` и установку свежего overlay перед `node dist/db/isolation-test.js` оставил без изменений.
3. `prepare-runtime.sh` и остальные файлы не трогал.

## Как проверено

Ручная проверка (живой Postgres здесь нет):

1. Положил пустышку `apps/api/node_modules/@krona/core/MARKER`, запустил скрипт **без** env — выход с сообщением про `MIGRATION_DATABASE_URL`/`DATABASE_URL`, overlay снят (`CLEARED_OK`).
2. Снова пустышка + фиктивные URL — скрипт прошёл early-clear, `prepare-runtime`, замену overlay; `MARKER` исчез, на месте оказались `package.json` и `dist` из `.docker/core`. До живой БД не дошёл (ожидаемо: нет Postgres/`psql`). После завершения (exit ≠ 0 от изоляции) overlay снова снят ловушкой (`CLEARED_OK`).

Гейт:

```text
npm run lint       — green (eslint .)
npm run typecheck  — green (tsc --build)
npm test           — green (5610 passed | 1 skipped)
npm run build      — green (turbo, 15/15)
```

## Что не сделано

- PR не открывался.
- `assignments.yaml` не трогался (FND-* не на доске).
- Полный `test:isolation` на живой базе здесь не гонялся — на приёмке.

## Замечено рядом

Нет.

## Вопросы к приёмке

Нет. Просьба с домашней базы: положить пустышку в `apps/api/node_modules/@krona/core`, затем `cd apps/api && npm run test:isolation` при заданных URL — слой должен замениться и после нормального выхода исчезнуть.
