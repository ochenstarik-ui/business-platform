# PILOT-2 — sumMoney: сумма списка денег без потери точности

> Полоса `pair`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/money-sum.ts`
- **Тесты:** `packages/core/tests/money-sum.test.ts`
- **Экспорт:** добавить в `packages/core/src/index.ts` (кодер)

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { MoneyTransport } from './money.js';
import type { Result, ValidationError } from './result.js';
export function sumMoney(items: readonly MoneyTransport[]): Result<MoneyTransport, ValidationError>;
```

## Требования (тестер проверяет их, не реализацию)
1. **Точность:** сумма на `bigint`, вывод `amount_minor` строкой. Ни одного
   `number`/`parseFloat`/`toFixed` на денежном пути (учти урок splitMoney:
   даже вспомогательные величины — на bigint).
2. **Одна валюта:** все элементы одной валюты; иначе `currency_mismatch`.
3. **Пустой список:** `empty_list` (у нуля нет валюты — не выдумывать).
4. **Некорректный transport** в элементе → пробросить ошибку разбора через
   `fromTransport` из `money.ts` (как в splitMoney).
5. Отрицательные слагаемые допустимы; знак учитывается.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Тестер: сумма N случайных одной валюты = ожидаемой; крупные значения за 2^53;
разные валюты → ошибка; пустой → ошибка; невалидный transport → ошибка.

## Границы
Только `money-sum.ts` + `money-sum.test.ts` + строка экспорта в `index.ts`
(кодер). Существующее не трогать; `money.ts`/`money-ops.ts`/`money-split.ts` не
менять. Другие пакеты не трогать.
