# Отчёт: FND-CONTRACT-1 — resolveModuleLoadOrder

- **Задание:** `../inbox/FND-CONTRACT-1-resolve-load-order.md`
- **Ветка:** `grok/resolve-load-order`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу CRON-AUTONOMY)

## Файлы
- `packages/contracts/src/load-order.ts` — реализация
- `packages/contracts/src/index.ts` — экспорт `resolveModuleLoadOrder`
- `packages/contracts/tests/load-order.test.ts` — 12 тестов

## Сделано
- Топологическая сортировка (Kahn) по hard `dependencies`; зависимость раньше зависящего.
- `optionalDependencies` учитываются в рёбрах только если модуль есть в наборе; отсутствующий optional игнорируется.
- Ошибки через `Result` / `ValidationError` с `{ field, reason }` без отражения ввода:
  - `missing_dependency`, `dependency_cycle`, `duplicate_module_id`.
- Пустой набор → `ok([])`. Детерминизм: при равных indegree сохраняется исходный порядок манифестов.
- Импорты `Result`/`ok`/`err`/`ValidationError` — из `packages/core/src/{result,errors}.js` (не через баррель `@krona/core`), иначе Vite admin тянет `node:crypto` из paging/events при `export` из `@krona/contracts`. Публичный контракт тот же. `BlockContract.ts` не менялся.

## Гейт
- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 2353 passed, 1 skipped
- `npm run build` — 15/15 пакетов ок

## Доска
Запись `FND-CONTRACT-1` добавлена (`claimed` → `in_progress` → `in_review`). В `PILOT-1-DEVELOPMENT-PLAN.md` ID нет — `tasks.mjs validate` ругается так же, как на OPS-01; ревьюер может убрать запись при приёмке или внести ID в план.
