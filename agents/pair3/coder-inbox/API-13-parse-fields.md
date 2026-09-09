# API-13 — parseFields: разбор sparse fieldset (?fields=) с allowlist

> Полоса `pair3` (пакет `apps/api`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `apps/api`
- **Новый файл:** `apps/api/src/fields.ts`
- **Тесты:** `apps/api/tests/fields.test.ts`

Чистая функция: разобрать query-параметр `fields` (разреженный набор полей, напр.
`?fields=id,name,email`) и провалидировать по allowlist сущности. Дополняет `pagination.ts`
и `date-range.ts`. Подключение в эндпоинты — отдельная задача; здесь только чистая функция + тесты.
`server.ts`, `contacts.ts`, `companies.ts` НЕ трогать.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function parseFields(
  raw: string | undefined,
  allowed: readonly string[],
): Result<string[], ValidationError>;
```

## Требования (тестер проверяет их)
1. `raw` отсутствует/пустая строка/только пробелы → `ok([])` (пустой набор = «все поля», решает вызывающий).
2. `'id,name,email'` со всеми полями из `allowed` → `ok(['id','name','email'])` с сохранением порядка.
3. Любое поле не из `allowed` → `err(ValidationError { field:'fields', reason:'field_not_allowed' })`
   (единый код с существующим разбором `sort`; сам недопустимый ввод в ошибку не отражать).
4. Обрезка пробелов вокруг имён, игнорирование пустых сегментов (`'id,,name'` → `['id','name']`).
5. Дубли схлопываются с сохранением первого вхождения (`'id,id,name'` → `['id','name']`).
6. Пустой `allowed` (длина 0) → `err(... reason:'empty_allowed')`.
7. Регистр имён полей НЕ менять (совпадение с `allowed` точное, case-sensitive).
8. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Если `eslint-plugin-boundaries` заблокирует импорт `@krona/core` — построчный disable как принято.
**Реализуй полностью** (не заглушку): тестер проверяет allowlist, дедуп и порядок.

## Границы
Только `apps/api/src/fields.ts` + тесты. `server.ts`, `contacts.ts`, `companies.ts`, `pagination.ts` не трогать.
Ветка `pair3/parse-fields`.
