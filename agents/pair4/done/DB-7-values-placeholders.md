# DB-7 — buildValuesPlaceholders: сетка плейсхолдеров для bulk INSERT

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/values-placeholders.ts`
- **Тесты:** `packages/db/tests/values-placeholders.test.ts`

Сгенерировать безопасную сетку нумерованных плейсхолдеров для пакетной вставки:
`($1, $2, $3), ($4, $5, $6)`. Значения — параметрами, инъекция невозможна.
Другие файлы `packages/db/src/*` не трогать. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function buildValuesPlaceholders(
  rows: number,
  columns: number,
  startIndex?: number,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `buildValuesPlaceholders(2, 3)` → `ok('($1, $2, $3), ($4, $5, $6)')`.
2. `buildValuesPlaceholders(1, 2)` → `ok('($1, $2)')`.
3. `startIndex` (по умолчанию `1`) сдвигает нумерацию: `buildValuesPlaceholders(1, 2, 5)` → `ok('($5, $6)')`.
4. `rows` не положительное целое → `err(ValidationError { field:'rows', reason:'invalid_rows' })`.
5. `columns` не положительное целое → `err(... field:'columns', reason:'invalid_columns' })`.
6. `startIndex` не положительное целое → `err(... field:'startIndex', reason:'invalid_start')`.
7. Переполнение: `startIndex + rows*columns - 1 > Number.MAX_SAFE_INTEGER` → `err(... reason:'overflow')` (проверять через BigInt, без потери точности).
8. Это **счётчики** (не деньги). Плейсхолдеры строго `$n` — инъекция невозможна. Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/values-placeholders.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair4/values-placeholders`.

## Отчёт кодера (agy4-codex)

- **Ветка:** `pair4/values-placeholders`
- **Что сделано:**
  1. Опубликована и экспортирована поверхность в `packages/db/src/index.ts` и `packages/db/src/values-placeholders.ts`:
     - Сигнатура функции `buildValuesPlaceholders(rows: number, columns: number, startIndex?: number): Result<string, ValidationError>`.
     - Первым коммитом (`ffb8ba0`) опубликована поверхность и отправлена в ветку `pair4/values-placeholders` как сигнал тестировщику.
  2. Полная реализация функции `buildValuesPlaceholders` в `packages/db/src/values-placeholders.ts` (коммит `57de876`):
     - Все заглушки «не реализовано» и `throw` полностью устранены — все возвраты строго через `Result<string, ValidationError>`.
     - Валидация `rows`: при отсутствии, не-числовом типе, нецелом значении (`!Number.isSafeInteger`), `<= 0`, `NaN`, `Infinity` возвращает `err(new ValidationError({ field: 'rows', reason: 'invalid_rows' }))`.
     - Валидация `columns`: при отсутствии, не-числовом типе, нецелом значении (`!Number.isSafeInteger`), `<= 0`, `NaN`, `Infinity` возвращает `err(new ValidationError({ field: 'columns', reason: 'invalid_columns' }))`.
     - Валидация `startIndex`: значение по умолчанию `1`; при нецелом значении (`!Number.isSafeInteger`), `< 1`, `NaN`, `Infinity` или не-числовом типе возвращает `err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }))`.
     - Защита от переполнения: вычисление границы `BigInt(start) + BigInt(rows) * BigInt(columns) - 1n > BigInt(Number.MAX_SAFE_INTEGER)` через `BigInt` без потери точности IEEE-754 возвращает `err(new ValidationError({ field: 'startIndex', reason: 'overflow' }))`.
     - Формирование сетки плейсхолдеров: строки `($1, $2, ...)`, объединённые через запятую и пробел: `($1, $2, $3), ($4, $5, $6)`.
     - Безопасность: счётчики (не деньги), плейсхолдеры строго `$n` (инъекция невозможна), коды ошибок без reflected-ввода. Блок `try ... catch` как защитный барьер против непредвиденных исключений (например, лимиты памяти/строк V8 при гигантских размерностях) возвращает `overflow`.
  3. Дисциплина ролей (PAIRED-TESTING):
     - Работа велась строго в `src/**` пакета `packages/db` (`values-placeholders.ts`, `index.ts`).
     - Файлы тестов (`tests/**`) не трогались и не просматривались.
     - Отсутствуют вычисления с плавающей точкой (`number`) на денежном пути.
     - Отсутствуют зависимости от часового пояса или локали хоста.
  4. Оркестрация двумя моделями:
     - Черновик реализации подготовлен Flash (high).
     - Доработка и верификация краевых случаев, инвариантов и чистоты выполнена Gemini Pro (high).
  5. Локальная проверка гейта:
     - `npm run lint` — ОК (0 ошибок, 0 предупреждений).
     - `npm run typecheck` (`tsc --build`) — ОК (0 ошибок).
     - `npm test` (`vitest run`) — ОК (97 test files passed, 1 skipped, 2074 tests passed, 0 failures).
     - `npm run build` (`turbo run build`) — ОК (все 15 пакетов успешно собраны).
- **Что спорно:**
  - Спорных моментов нет. Реализация строго следует спецификации DB-7.
