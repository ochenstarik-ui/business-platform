# FND-DB-1 — buildSelectQuery: безопасный динамический SELECT (Entity Engine)

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Часть фундамента: `docs/FOUNDATION-BUILD-PLAN.md` §2 (Entity Engine рантайм). Использует уже принятые билдеры.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/select-query.ts`
- **Тесты:** `packages/db/tests/select-query.test.ts`

Собрать безопасный `SELECT ... FROM ... [WHERE ...] [ORDER BY ...] [LIMIT ...]` из описания сущности.
Переиспользовать принятые `quoteIdentifier`, `quoteQualifiedIdentifier`, `buildWhereEquals`,
`buildOrderByClause`, `buildLimitOffsetClause` (импорт из соседних файлов) — НЕ дублировать логику.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildWhereEquals } from './where-equals.js';
import { buildOrderByClause, type SortSpec } from './order-by.js';
import { buildLimitOffsetClause } from './limit-offset.js';

export interface SelectQuerySpec {
  readonly table: string;                 // 'schema.table' или 'table'
  readonly columns: readonly string[];    // выбираемые поля (подмножество allowed)
  readonly allowedColumns: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
}

export function buildSelectQuery(spec: SelectQuerySpec): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Базово: `{ table:'employees', columns:['id','name'], allowedColumns:['id','name','email'] }`
   → `ok('SELECT "id", "name" FROM "employees"')`.
2. `table` с схемой → `quoteQualifiedIdentifier`; колонки → `quoteIdentifier`; порядок колонок сохраняется.
3. Пустой `columns` → `err(field:'columns', reason:'empty_columns')`. Колонка не из `allowedColumns` → `field_not_allowed`.
4. `whereEquals` → добавляет ` WHERE ...` через `buildWhereEquals` (нумерация плейсхолдеров с `$1`); при его ошибке — вернуть её.
5. `orderBy` → ` ORDER BY ...` через `buildOrderByClause` (allowlist = `allowedColumns`); пустой — без клаузы.
6. `limit`/`offset` → ` LIMIT n OFFSET m` через `buildLimitOffsetClause`; не заданы — без клаузы.
7. Собранный запрос содержит ТОЛЬКО квотированные идентификаторы и `$n` — инъекция невозможна. Дубли колонок → `duplicate_column`.
8. Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/select-query.ts` (+ экспорт в `index.ts`) и тесты (импорт соседних билдеров). Ветка `pair4/select-query`.
