# DB-3 — quoteQualifiedIdentifier: квотирование составного идентификатора schema.table

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/quote-qualified.ts`
- **Тесты:** `packages/db/tests/quote-qualified.test.ts`

Квотировать составной идентификатор `schema.table` (или `db.schema.table`) в безопасный SQL:
`"schema"."table"`. Переиспользовать уже принятый `quoteIdentifier` для каждой части
(импорт из `./quote-identifier.js`) — НЕ дублировать логику экранирования и НЕ менять `quote-identifier.ts`.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function quoteQualifiedIdentifier(qualified: string): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `'schema.table'` → `ok('"schema"."table"')`.
2. Одна часть `'table'` → `ok('"table"')`.
3. Три части `'db.schema.table'` → `ok('"db"."schema"."table"')`.
4. Каждая часть проходит `quoteIdentifier`; при её ошибке вернуть ту же ошибку (reason `empty`/`invalid_char`/`too_long`), поле `'identifier'`.
5. Пустая часть (`'schema.'`, `'.table'`, `'a..b'`) → `err(ValidationError { field:'identifier', reason:'empty_part' })`.
6. Больше 3 частей (`'a.b.c.d'`) → `err(... field:'identifier', reason:'too_many_parts')`.
7. Не-строка → `err(... reason:'invalid_type')`. Пустая строка целиком → `err(... reason:'empty_part')`.
8. Результат всегда полностью заквочен (каждая часть в двойных кавычках, разделитель `.`) — инъекция невозможна.
9. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/quote-qualified.ts` (+ экспорт в `index.ts`) и тесты.
`quote-identifier.ts`, `limit-offset.ts` не трогать (только импорт `quoteIdentifier`). Ветка `pair4/quote-qualified`.
