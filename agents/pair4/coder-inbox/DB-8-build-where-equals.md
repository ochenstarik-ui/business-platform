# DB-8 — buildWhereEquals: генерация WHERE с равенствами по allowlist

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/where-equals.ts`
- **Тесты:** `packages/db/tests/where-equals.test.ts`

Сгенерировать безопасный SQL `WHERE "col" = $n AND ...` из списка колонок с проверкой по allowlist.
Имена колонок квотировать через принятый `quoteIdentifier` (импорт из `./quote-identifier.js`) — не дублировать.
Другие файлы `packages/db/src/*` не менять. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function buildWhereEquals(
  columns: readonly string[],
  allowed: readonly string[],
  startIndex?: number,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `buildWhereEquals(['id'], ['id','name'])` → `ok('WHERE "id" = $1')`.
2. Несколько: `buildWhereEquals(['id','name'], ['id','name'])` → `ok('WHERE "id" = $1 AND "name" = $2')`.
3. `startIndex` (по умолчанию `1`) сдвигает нумерацию: `buildWhereEquals(['id'], ['id'], 5)` → `ok('WHERE "id" = $5')`.
4. Пустой `columns` → `ok('')` (без фильтра — вызывающий опускает WHERE). *(В отличие от SET, пустой WHERE допустим.)*
5. Колонка не из `allowed` → `err(ValidationError { field:'where', reason:'field_not_allowed' })`.
6. Дубликат колонки → `err(... reason:'duplicate_column')`.
7. Каждая колонка квотируется через `quoteIdentifier`; при её ошибке вернуть эту ошибку.
8. Пустой `allowed` → `err(... reason:'empty_allowed')`.
9. `startIndex` не положительное целое → `err(... field:'startIndex', reason:'invalid_start')`.
10. Инъекция невозможна (квотированные идентификаторы + `$n`). Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/where-equals.ts` (+ экспорт в `index.ts`) и тесты (только импорт `quoteIdentifier`). Ветка `pair4/where-equals`.
