# Отчёт: FND-CONTRACT-1 — resolveModuleLoadOrder

- **Задание:** `../inbox/FND-CONTRACT-1-resolve-load-order.md`
- **Замечание приёмки:** `../inbox/ЗАМЕЧАНИЕ-ПРИЁМКИ-contract-imports.md`
- **Ветка:** `grok/resolve-load-order`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу CRON-AUTONOMY)

## Файлы
- `packages/contracts/src/load-order.ts` — реализация
- `packages/contracts/src/index.ts` — экспорт `resolveModuleLoadOrder` (Node)
- `packages/contracts/src/index.browser.ts` — browser entry без server-only модулей
- `packages/contracts/package.json` — `exports["."].browser`
- `packages/contracts/tests/load-order.test.ts` — 12 тестов

## Сделано
- Топологическая сортировка (Kahn) по hard `dependencies`; optional только если модуль в наборе.
- Ошибки через `Result` / `ValidationError`: `missing_dependency`, `dependency_cycle`, `duplicate_module_id`.
- Пустой набор → `ok([])`. Детерминизм: при равных indegree — исходный порядок.

## Доработка приёмки
- Импорт `Result` / `ok` / `err` / `ValidationError` переведён на публичный `@krona/core` (без глубоких путей в `packages/core/src/*`).
- Один импорт `@krona/core` тянет barrel с `node:crypto` в Vite admin. Поэтому добавлен browser entry по образцу `@krona/config`: admin не видит `load-order`, Node entry — полный. Логика топосорта не менялась.

## Гейт
- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 2468 passed, 1 skipped
- `npm run build` — 15/15 пакетов ок (включая `@krona/admin`)

## Доска
`FND-CONTRACT-1`: `in_progress` → `in_review` после доработки.
