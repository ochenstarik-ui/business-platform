# DB-6 — buildSetClause: генерация SQL SET для UPDATE с allowlist

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/set-clause.ts`
- **Тесты:** `packages/db/tests/set-clause.test.ts`

Сгенерировать безопасный SQL `SET "col" = $n, ...` для UPDATE с проверкой колонок по allowlist.
Имена колонок квотировать через принятый `quoteIdentifier` (импорт из `./quote-identifier.js`) — не дублировать.
Другие файлы `packages/db/src/*` не менять. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function buildSetClause(
  columns: readonly string[],
  allowed: readonly string[],
  startIndex?: number,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `buildSetClause(['name','email'], ['name','email','id'])` → `ok('SET "name" = $1, "email" = $2')`.
2. `startIndex` (по умолчанию `1`) сдвигает нумерацию плейсхолдеров: `buildSetClause(['name'], ['name'], 5)` → `ok('SET "name" = $5')`.
3. Пустой `columns` → `err(ValidationError { field:'set', reason:'empty_columns' })` (SET без колонок недопустим).
4. Колонка не из `allowed` → `err(... field:'set', reason:'field_not_allowed')`.
5. Дубликат колонки → `err(... reason:'duplicate_column')`.
6. Каждая колонка квотируется через `quoteIdentifier`; при её ошибке вернуть эту ошибку.
7. Пустой `allowed` → `err(... reason:'empty_allowed')`.
8. `startIndex` не положительное целое → `err(... field:'startIndex', reason:'invalid_start')`.
9. Инъекция невозможна (квотированные идентификаторы + плейсхолдеры `$n`). Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/set-clause.ts` (+ экспорт в `index.ts`) и тесты (только импорт `quoteIdentifier`). Ветка `pair4/set-clause`.
