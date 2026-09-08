# PILOT-4 — formatMoney: локализованный вывод денежной суммы

> Полоса `pair`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.

- **Пакет:** `packages/core`
- **Новый файл:** `packages/core/src/money-format.ts`
- **Тесты:** `packages/core/tests/money-format.test.ts`
- **Экспорт:** в `packages/core/src/index.ts` (кодер)

## Сигнатура (кодер публикует первым коммитом)
```ts
import type { MoneyTransport } from './money.js';
import type { Result, ValidationError } from './result.js';
export interface FormatMoneyOptions { locale: string; currencyDisplay?: 'symbol' | 'code'; }
export function formatMoney(value: MoneyTransport, opts: FormatMoneyOptions): Result<string, ValidationError>;
```

## Требования (тестер проверяет их)
1. **Без float на сумме.** Мажор/минор выделять из `amount_minor` (bigint,
   через `fromTransport`) целочисленно. Ни `Number`/`parseFloat`/`toFixed` на
   величине суммы. Крупные суммы за `2^53` форматируются точно.
2. **Явная локаль.** Группировка/десятичный разделитель — по переданной
   `locale` (используй `Intl.NumberFormat` с этой локалью), **без зависимости от
   локали/пояса хоста**. Дай той же сумме разный вывод для `ru-RU` и `en-US`.
3. **Число знаков после запятой** — по валюте (для RUB/USD/EUR = 2; возьми из
   разумной таблицы или параметра, не хардкодь одно значение слепо).
4. `currencyDisplay` `symbol` (₽, $) или `code` (RUB, USD).
5. Невалидный transport/локаль → `ValidationError` (не бросок).

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Тестер: ru-RU vs en-US различаются; крупная сумма точна; символ vs код;
отрицательные; битый transport → ошибка.

## Границы
Только `money-format.ts` + тесты + строка экспорта. `money.ts`/`money-ops.ts` и
прочие не менять.
