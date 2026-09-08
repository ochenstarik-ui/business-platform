# PILOT-5 — parseMoney: разбор строки суммы в MoneyTransport

> Полоса `pair`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/money-parse.ts`
- **Тесты:** `packages/core/tests/money-parse.test.ts`
- **Экспорт:** в `packages/core/src/index.ts` (кодер)

Обратная к `formatMoney` операция: разобрать «человеческую» строку суммы в
`MoneyTransport` (минорные единицы, bigint), **без float**.

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { MoneyTransport } from './money.js';
import type { Result, ValidationError } from './result.js';
export function parseMoney(input: string, currencyCode: string): Result<MoneyTransport, ValidationError>;
```

## Требования (тестер проверяет их)
1. **Без float.** Число минорных единиц собирать целочисленно/через bigint из
   целой и дробной части строки. Никаких `Number/parseFloat/*100/toFixed` на сумме.
   Большие суммы (за `2^53`) разбираются точно.
2. **Число знаков — по валюте** (та же таблица/логика, что в `money-format.ts`:
   RUB/USD/EUR=2, JPY=0, BHD=3…). Если дробная часть длиннее допустимой для валюты
   → `ValidationError` (не молча обрезать).
3. Разделитель дробной части — точка `.`; допусти ведущий `-` (отрицательные),
   опциональные пробелы по краям (trim). Групповые разделители (пробел/запятая)
   можно не поддерживать — но тогда строка с ними → `ValidationError`, а не мусор.
4. Пустая/битая строка, неизвестная валюта → `ValidationError` (никаких throw).
5. **Round-trip:** для корректных сумм `formatMoney`(en-US, code) → `parseMoney`
   даёт исходный `MoneyTransport` (тестер проверяет хотя бы на RUB/USD/JPY).

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.

## Границы
Только `money-parse.ts` + тесты + строка экспорта. `money.ts`/`money-ops.ts`/
`money-format.ts` не менять. Ветка `pair/parse-money`.
