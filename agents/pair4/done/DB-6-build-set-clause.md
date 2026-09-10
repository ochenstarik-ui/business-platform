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

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/set-clause`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/set-clause.ts`:
     - Сигнатура функции `buildSetClause(columns: readonly string[], allowed: readonly string[], startIndex?: number): Result<string, ValidationError>`.
     - Первым коммитом (`1619281`) опубликована поверхность и отправлена в ветку `pair4/set-clause` как сигнал тестировщику.
  2. Полная реализация функции `buildSetClause` в `packages/db/src/set-clause.ts` (коммиты `4aaa7b9` / `f2fa077`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Валидация `allowed`: при отсутствии, не-массиве или длине 0 возвращает `err(new ValidationError({ field: 'set', reason: 'empty_allowed' }))`.
     - Валидация `columns`: при отсутствии, не-массиве или длине 0 возвращает `err(new ValidationError({ field: 'set', reason: 'empty_columns' }))`.
     - Валидация `startIndex`: значение по умолчанию `1`; при нецелом, неположительном (< 1), `NaN`, `Infinity`, не-числовом типе или превышении `MAX_SAFE_INTEGER` возвращает `err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }))`.
     - Allowlist-проверка колонок: каждая колонка проверяется по множеству разрешённых (`allowedSet`), при отсутствии возвращает `err(new ValidationError({ field: 'set', reason: 'field_not_allowed' }))`.
     - Проверка на дубликаты: обнаружение повторяющихся колонок через `seen` Set, при наличии возвращает `err(new ValidationError({ field: 'set', reason: 'duplicate_column' }))`.
     - Экранирование идентификаторов: имена колонок квотируются через импортированную функцию `quoteIdentifier(col)` из `./quote-identifier.js`; при ошибке квотирования возвращается точный `ValidationError` от `quoteIdentifier`.
     - Формирование SQL-клаузы: проверенные идентификаторы и плейсхолдеры `$n` связываются в виде `"${col}" = $${start + i}` и объединяются в клаузу вида `SET "name" = $1, "email" = $2`.
     - Безопасность: инъекции исключены (двойная фильтрация allowlist + quoteIdentifier + плейсхолдеры параметров), коды ошибок не содержат reflected-ввода.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `packages/db` (`set-clause.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не трогались и не просматривались.
     - Отсутствуют вычисления с плавающей точкой (`number`) на денежном пути.
     - Отсутствуют зависимости от часового пояса или локали хоста.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка краевых случаев, инвариантов и чистоты выполнена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (96 test files passed, 1 skipped, 2034 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов успешно собраны).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго следует требованиям спецификации DB-6.
