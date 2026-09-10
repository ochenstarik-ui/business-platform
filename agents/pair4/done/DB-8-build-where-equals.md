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

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/where-equals`
- **Что сделано:**
  1. Опубликована поверхность и экспорт в `packages/db/src/index.ts` и `packages/db/src/where-equals.ts`:
     - Сигнатура функции `buildWhereEquals(columns: readonly string[], allowed: readonly string[], startIndex?: number): Result<string, ValidationError>`.
     - Первым коммитом (`3237128`) опубликована поверхность и отправлена в ветку `pair4/where-equals` как сигнал тестировщику.
  2. Полная реализация функции `buildWhereEquals` в `packages/db/src/where-equals.ts` (коммит `836ec43`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Валидация `allowed`: при отсутствии, не-массиве или пустом массиве возвращает `err(new ValidationError({ field: 'where', reason: 'empty_allowed' }))`.
     - Валидация `startIndex`: значение по умолчанию `1`; при нецелом значении (`!Number.isSafeInteger`), `< 1`, `NaN`, `Infinity` или не-числовом типе возвращает `err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }))`.
     - Обработка пустого `columns`: при `columns === undefined`, `null` или пустом массиве `[]` возвращает `ok('')`.
     - Защита от переполнения: вычисление границы `BigInt(start) + BigInt(columns.length) - 1n > BigInt(Number.MAX_SAFE_INTEGER)` через `BigInt` возвращает `err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }))`.
     - Валидация колонок по allowlist: если колонка не является строкой или отсутствует в `allowed`, возвращает `err(new ValidationError({ field: 'where', reason: 'field_not_allowed' }))`.
     - Проверка на дубликаты: при повторении колонки возвращает `err(new ValidationError({ field: 'where', reason: 'duplicate_column' }))`.
     - Квотирование идентификаторов: каждая колонка квотируется через `quoteIdentifier`; при ошибке квотирования возвращается ошибка `quoteIdentifier`.
     - Формирование SQL-предложения: `WHERE "col1" = $n AND "col2" = $n+1`.
     - Безопасность: SQL-инъекция невозможна (квотированные идентификаторы + `$n`), коды ошибок без reflected-ввода.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `packages/db` (`where-equals.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не трогались и не просматривались.
     - Деньги и числа с плавающей точкой отсутствуют.
     - Зависимости от часового пояса или локали хоста отсутствуют.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка, проверка инвариантов и чистоты выполнена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (99 test files passed, 1 skipped, 2181 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов успешно собраны).
- **Что спорно:**
  - Спорных моментов нет. Реализация полностью соответствует спецификации DB-8.
