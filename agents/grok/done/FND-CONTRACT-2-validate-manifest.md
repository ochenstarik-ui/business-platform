# Отчёт: FND-CONTRACT-2 — validateBlockManifest

- **Задание:** `../inbox/FND-CONTRACT-2-validate-manifest.md`
- **Замечание приёмки:** `../inbox/ЗАМЕЧАНИЕ-ПРИЁМКИ-contract-imports.md`
- **Ветка:** `grok/validate-manifest`
- **Состояние:** `in_review`
- **PR:** не открывал (по протоколу CRON-AUTONOMY)

## Файлы
- `packages/contracts/src/validate-manifest.ts` — реализация
- `packages/contracts/src/index.ts` — экспорт `validateBlockManifest` (Node)
- `packages/contracts/src/index.browser.ts` — browser entry без server-only модулей
- `packages/contracts/package.json` — `exports["."].browser`
- `packages/contracts/tests/validate-manifest.test.ts` — 12 тестов

## Сделано
- Рантайм-валидация `unknown` → `BlockManifest` через `Result` / `ValidationError`.
- Проверки id (reverse-DNS), обязательных полей, optional-массивов, promoteTargets, configurableEntities ⊆ entities.
- Prototype-safe; первая ошибка; без reflected-ввода.

## Доработка приёмки
- Импорт переведён на публичный `@krona/core` (без глубоких путей в `packages/core/src/*`).
- Добавлен browser entry по образцу `@krona/config`, иначе Vite admin падает на `node:crypto` из barrel `@krona/core`. Логика валидации не менялась.

## Гейт
- `npm run lint` / `typecheck` / `test` (2468 passed, 1 skipped) / `build` (15/15, admin ок) — зелёные.

## Доска
`FND-CONTRACT-2`: `in_progress` → `in_review` после доработки.
