# Отчёт: FND-CONTRACT-2 — validateBlockManifest

- **Задание:** `../inbox/FND-CONTRACT-2-validate-manifest.md`
- **Ветка:** `grok/validate-manifest`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу CRON-AUTONOMY)

## Файлы
- `packages/contracts/src/validate-manifest.ts` — реализация
- `packages/contracts/src/index.ts` — экспорт `validateBlockManifest`
- `packages/contracts/tests/validate-manifest.test.ts` — 12 тестов

## Сделано
- Рантайм-проверка `unknown` → `Result<BlockManifest, ValidationError>`.
- Не-объект / null / массив → `field:'manifest', reason:'invalid_type'`.
- Обязательные непустые строки `id`, `name`; обязательные массивы строк `dependencies`, `permissions`, `entities` (`required` / `invalid_type`).
- `id` — reverse-DNS `ru.krona.<segment…>`, строчные буквы/цифры/точки, ≥3 сегментов → иначе `invalid_id`.
- Опциональные массивы строк: `optionalDependencies`, `configurableEntities`, `eventsEmitted`, `eventsConsumed`.
- `promoteTargets`: `{ target, label, command }` непустые строки; `target` в формате `<block>.<Entity>`; дубликат target → `duplicate_promote_target`.
- `configurableEntities` ⊆ `entities` → иначе `unknown_configurable_entity`.
- Первая ошибка; только `{ field, reason }`; prototype-safe (`hasOwnProperty`); без `throw`.
- Импорты `Result`/`ok`/`err`/`ValidationError` — из `packages/core/src/{result,errors}.js` (как в FND-CONTRACT-1), не через баррель `@krona/core`. `BlockContract.ts` и `load-order.ts` не трогались.

## Гейт
- `npm run lint` — ок
- `npm run typecheck` — ок
- `npm test` — 2353 passed, 1 skipped
- `npm run build` — 15/15 пакетов ок

## Доска
Запись `FND-CONTRACT-2` добавлена (`claimed` → `in_progress` → `in_review`).
