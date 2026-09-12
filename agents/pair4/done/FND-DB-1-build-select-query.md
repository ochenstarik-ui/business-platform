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

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/select-query`
- **Что сделано:**
  1. Опубликована поверхность и экспорт в `packages/db/src/index.ts` и `packages/db/src/select-query.ts`:
     - Интерфейс `SelectQuerySpec` и сигнатура функции `buildSelectQuery(spec: SelectQuerySpec): Result<string, ValidationError>`.
     - Первым коммитом (`9c4bffa`) опубликована поверхность (заглушка с `throw new Error('не реализовано')`) и запушена в ветку `pair4/select-query` как сигнал тестировщику.
  2. Полная реализация функции `buildSelectQuery` в `packages/db/src/select-query.ts` (коммит `d1e3aef`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Валидация входной спецификации `spec`: проверка на объект, возврат `err(new ValidationError({ field: 'spec', reason: 'invalid_type' }))`.
     - Валидация таблицы `table`: квотирование через `quoteQualifiedIdentifier(spec.table)` с поддержкой схем (`schema.table`, `table`, `db.schema.table`), ошибки квотирования всплывают наружу.
     - Валидация колонок `columns`:
       - Пустой или некорректный массив колонок возвращает `err(new ValidationError({ field: 'columns', reason: 'empty_columns' }))`.
       - Проверка по allowlist (`allowedColumns`): если колонка не строка или не входит в `allowedColumns`, возвращает `err(new ValidationError({ field: 'columns', reason: 'field_not_allowed' }))`.
       - Проверка на дубликаты: при повторении колонки в `columns` возвращает `err(new ValidationError({ field: 'columns', reason: 'duplicate_column' }))`.
       - Квотирование каждой колонки через `quoteIdentifier(col)` с сохранением порядка колонок; ошибки квотирования возвращаются.
     - Клауза `whereEquals`:
       - При наличии `spec.whereEquals` делегирует в `buildWhereEquals(spec.whereEquals, spec.allowedColumns, 1)`. При ошибке — всплывает.
       - Пустой массив `whereEquals` не добавляет `WHERE`.
     - Клауза `orderBy`:
       - При наличии `spec.orderBy` делегирует в `buildOrderByClause(spec.orderBy, spec.allowedColumns)`. При ошибке — всплывает.
       - Пустой массив `orderBy` не добавляет `ORDER BY`.
     - Клауза `limit`/`offset`:
       - При наличии `spec.limit` или `spec.offset` делегирует в `buildLimitOffsetClause(spec.limit as number, spec.offset ?? 0)`.
       - Если не заданы оба — без клаузы.
     - Формирование запроса: соединение непустых клауз (`SELECT ... FROM ...`, `WHERE ...`, `ORDER BY ...`, `LIMIT ... OFFSET ...`) через пробел без лишних разделителей.
     - Инъекции невозможны (только квотированные идентификаторы и `$n`), коды ошибок без reflected-ввода.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `packages/db` (`select-query.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не трогались и не просматривались.
     - Деньги и числа с плавающей точкой на денежном пути отсутствуют.
     - Зависимости от часового пояса или локали хоста отсутствуют.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Глубокий аудит краевых случаев, инвариантов безопасности и чистоты кода проведен Gemini Pro (high).
  5. Локальная проверка полного гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (103 test files passed, 1 skipped, 2341 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов собраны успешно).
- **Что спорно:**
  - Спорных моментов нет. Логика строго соответствует требованиям FND-DB-1 и переиспользует существующие билдеры без дублирования.
