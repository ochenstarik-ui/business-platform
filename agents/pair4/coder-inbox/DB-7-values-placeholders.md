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
