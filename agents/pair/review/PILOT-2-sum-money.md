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

## Отчёт о выполнении (кодер agy-codex)

- **Ветка:** `pair/sum-money`
- **Файлы:**
  - `packages/core/src/money-sum.ts` (реализация `sumMoney`)
  - `packages/core/src/index.ts` (экспорт `sumMoney`, опубликован ранее)
- **Выполнено:**
  - Сигнатура (поверхность) опубликована первым коммитом (`fe326b0`).
  - Реализовано суммирование списка денежных величин `sumMoney` строго на `bigint` без потери точности и без использования `number`/`parseFloat`/`toFixed` на денежном пути.
  - Добавлена строгая валидация:
    - Входной аргумент `items`: если не массив — возврат `ValidationError({ field: 'items', reason: 'invalid_items' })`.
    - Пустой список `items`: возврат `ValidationError({ field: 'items', reason: 'empty_list' })`.
    - Некорректный элемент: если элемент не объект или `null`/массив — возврат `ValidationError({ field: 'items', reason: 'invalid_money_transport' })`.
    - Разбор и валидация через `fromTransport` из `money.ts` с корректным пробросом ошибок валидации.
    - Проверка совпадения валют: все элементы должны иметь одинаковый код валюты; при расхождении возвращается `ValidationError({ field: 'currency_code', reason: 'currency_mismatch', left, right })`.
    - Корректный учёт знака (поддержка отрицательных величин).
  - Пройден локальный гейт: `npm run lint`, `npm run typecheck`, `npm test` (все 829 тестов зелёные), `npm run build` (все 15 пакетов monorepo собраны успешно).
  - Границы файлов строго соблюдены: файлы тестов не открывались и не изменялись.
- **Спорные моменты:** отсутствуют, реализация полностью соответствует требованиям спецификации PILOT-2.
