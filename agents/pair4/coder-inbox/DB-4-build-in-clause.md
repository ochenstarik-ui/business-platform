# DB-4 — buildInClause: список нумерованных плейсхолдеров для SQL IN

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/in-clause.ts`
- **Тесты:** `packages/db/tests/in-clause.test.ts`

Сгенерировать безопасный список нумерованных плейсхолдеров PostgreSQL для оператора `IN`,
например `($1, $2, $3)`. Значения передаются параметрами — инъекция невозможна.
`quote-identifier.ts`, `limit-offset.ts`, `quote-qualified.ts` не трогать. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export function buildInClause(count: number, startIndex?: number): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. `buildInClause(3)` → `ok('($1, $2, $3)')`.
2. `buildInClause(1)` → `ok('($1)')`.
3. `startIndex` (по умолчанию `1`) сдвигает нумерацию: `buildInClause(3, 5)` → `ok('($5, $6, $7)')`.
4. `count` не положительное целое (`0`, отрицательное, дробное, `NaN`, `Infinity`) → `err(ValidationError { field:'count', reason:'invalid_count' })`.
5. `startIndex` не положительное целое (`< 1`, дробное, `NaN`, `Infinity`) → `err(... field:'startIndex', reason:'invalid_start')`.
6. Переполнение: `startIndex + count - 1 > Number.MAX_SAFE_INTEGER` → `err(... reason:'overflow')`.
7. Это **счётчики** (не деньги) — обычные целочисленные проверки уместны. Плейсхолдеры — только `$N`, инъекция невозможна.
8. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/in-clause.ts` (+ экспорт в `index.ts`) и тесты. Ветка `pair4/in-clause`.
