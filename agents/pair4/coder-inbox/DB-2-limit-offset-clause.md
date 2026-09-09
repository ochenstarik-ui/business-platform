# DB-2 — buildLimitOffsetClause: генерация SQL-фрагмента LIMIT/OFFSET

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/limit-offset.ts`
- **Тесты:** `packages/db/tests/limit-offset.test.ts`

Сгенерировать безопасный SQL-фрагмент `LIMIT n OFFSET m` из **уже валидных** чисел.
Это слой генерации SQL (не парсинг ввода — тем занимается `apps/api/pagination.ts`, его не трогать).
`quote-identifier.ts` не трогать. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';

export interface LimitOffsetOptions {
  readonly maxLimit?: number; // если задан и limit больше — ошибка
}

export function buildLimitOffsetClause(
  limit: number,
  offset: number,
  opts?: LimitOffsetOptions,
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Валидные значения (целые ≥ 0): `buildLimitOffsetClause(20, 40)` → `ok('LIMIT 20 OFFSET 40')`.
2. `limit === 0` допустим → `ok('LIMIT 0 OFFSET 0')` (при offset 0).
3. `limit` не целое/отрицательное/`NaN`/`Infinity` → `err(ValidationError { field:'limit', reason:'invalid_limit' })`.
4. `offset` не целое/отрицательное/`NaN`/`Infinity` → `err(... field:'offset', reason:'invalid_offset')`.
5. За пределами `Number.isSafeInteger` → соответствующая ошибка (`invalid_limit`/`invalid_offset`).
6. `opts.maxLimit` задан и `limit > maxLimit` → `err(... field:'limit', reason:'limit_too_large')`.
7. Числа встраиваются как целые напрямую (значения уже провалидированы как конечные целые — инъекция невозможна).
   Это **счётчики**, не деньги — обычные целочисленные проверки уместны.
8. Ошибка содержит только `{ field, reason }`. Без `throw` — только `Result`.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью (не заглушку).

## Границы
Только `packages/db/src/limit-offset.ts` (+ экспорт в `index.ts`) и тесты.
`quote-identifier.ts`, `apps/api/*` не трогать. Ветка `pair4/limit-offset`.
