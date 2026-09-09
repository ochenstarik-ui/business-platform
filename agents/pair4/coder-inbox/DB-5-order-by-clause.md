# DB-5 — buildOrderByClause: генерация ORDER BY с allowlist

> Полоса `pair4` (пакет `packages/db`). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/db`
- **Новый файл:** `packages/db/src/order-by.ts`
- **Тесты:** `packages/db/tests/order-by.test.ts`

Сгенерировать безопасный SQL `ORDER BY` из списка полей сортировки с проверкой по allowlist.
Имена полей квотировать через уже принятый `quoteIdentifier` (импорт из `./quote-identifier.js`) —
не дублировать экранирование. `quote-identifier.ts`, `in-clause.ts` и др. не менять. `index.ts` дополнить экспортом.

## Сигнатура (кодер публикует первым коммитом)
```ts
import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface SortSpec {
  readonly field: string;
  readonly direction?: 'ASC' | 'DESC'; // по умолчанию 'ASC'
}

export function buildOrderByClause(
  specs: readonly SortSpec[],
  allowed: readonly string[],
): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. Пустой `specs` → `ok('')` (сортировки нет — вызывающий опускает клаузу).
2. `[{ field:'name' }]` → `ok('ORDER BY "name" ASC')` (направление по умолчанию ASC).
3. `[{ field:'created_at', direction:'DESC' }]` → `ok('ORDER BY "created_at" DESC')`.
4. Несколько: `[{field:'a'},{field:'b',direction:'DESC'}]` → `ok('ORDER BY "a" ASC, "b" DESC')`.
5. `field` не из `allowed` → `err(ValidationError { field:'sort', reason:'field_not_allowed' })`.
6. Каждое поле квотируется через `quoteIdentifier`; при его ошибке вернуть эту ошибку.
7. `direction` задан, но не `'ASC'`/`'DESC'` (регистронезависимо; в выводе — верхний регистр) → `err(... reason:'invalid_direction')`.
8. Пустой `allowed` (длина 0) → `err(... field:'sort', reason:'empty_allowed')`.
9. Инъекция невозможна (квотированные идентификаторы + фиксированные ASC/DESC). Без `throw` — только `Result`. Коды ошибок без reflected-ввода.

## Проверка (гейт)
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные. Реализуй полностью.

## Границы
Только `packages/db/src/order-by.ts` (+ экспорт в `index.ts`) и тесты (только импорт `quoteIdentifier`). Ветка `pair4/order-by`.
