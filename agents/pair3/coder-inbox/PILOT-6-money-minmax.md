# PILOT-6 — minMoney / maxMoney / clampMoney

> Полоса `pair3` (взято у стоящей пары-1). Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/money-compare.ts`
- **Тесты:** `packages/core/tests/money-compare.test.ts`
- **Экспорт:** в `packages/core/src/index.ts` (кодер)

Селекторы по сумме поверх существующего `compareMoney` (в `money.ts`). НЕ дублируй
`compareMoney` — переиспользуй его.

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { Money } from './money.js';
import type { Result, ValidationError } from './result.js';
export function minMoney(a: Money, b: Money): Result<Money, ValidationError>;
export function maxMoney(a: Money, b: Money): Result<Money, ValidationError>;
export function clampMoney(v: Money, lo: Money, hi: Money): Result<Money, ValidationError>;
```

## Требования (тестер проверяет их)
1. Сравнение — только через `compareMoney` (bigint, минорные единицы); никакого
   `Number/parseFloat` на суммах.
2. Разные валюты у аргументов → `ValidationError` (сравнивать нельзя). Никаких throw.
3. `clampMoney`: если `lo > hi` → `ValidationError`. Внутри диапазона → сам `v`;
   ниже `lo` → `lo`; выше `hi` → `hi`. Границы включительны.
4. Равные суммы: `minMoney`/`maxMoney` возвращают эквивалент (тестер проверяет).
5. Крупные суммы за `2^53` обрабатываются точно.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `money-compare.ts` + тесты + строка экспорта. `money.ts`/`money-ops.ts` не
менять. Ветка `pair3/money-minmax`.
