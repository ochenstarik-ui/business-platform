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

## Отчёт о выполнении (кодер agy-codex)

- **Ветка:** `pair/format-money`
- **Файлы:**
  - `packages/core/src/money-format.ts` (реализация `formatMoney`)
  - `packages/core/src/index.ts` (экспорт `formatMoney`, `FormatMoneyOptions`, опубликован ранее)
- **Выполнено:**
  - Сигнатура и типы интерфейса (`formatMoney`, `FormatMoneyOptions`) опубликованы первым коммитом (`250752a`).
  - Реализована функция `formatMoney` строго без использования floating point на сумме:
    - Разбор и валидация входного транспорта через `fromTransport`.
    - Мажорная и минорная части вычисляются целочисленным делением `amount_minor` (`bigint`) на масштаб валюты.
    - Никаких `number`/`parseFloat`/`toFixed` на денежном пути; суммы произвольного размера (включая за пределами `2^53`) форматируются без потери точности.
    - Разряды и десятичные разделители форматируются через `Intl.NumberFormat` с переданной явной `locale`, без зависимости от локали или часового пояса хоста (разный вывод для `ru-RU`, `en-US` и др.).
    - Количество знаков после запятой определяется по валюте (таблица ISO-4217 + fallback на `Intl.NumberFormat`).
    - Поддержка `currencyDisplay`: `'symbol'` (по умолчанию) и `'code'`.
    - Поддержка отрицательных сумм (включая отрицательные суммы с нулевой целой частью, например `-0.50 ₽`).
    - Возврат `ValidationError` при некорректном `value`, невалидных опциях, пустой/неподдерживаемой локали или некорректном `currencyDisplay` (без выброса исключений).
  - Пройден локальный гейт:
    - `npm run lint` — чисто (0 ошибок).
    - `npm run typecheck` — чисто (tsc --build успешен).
    - `npm test` — 61 test files passed, 878 tests passed, 0 failed.
    - `npm run build` — все 15 пакетов монорепозитория успешно собраны Turbo.
  - Границы файлов строго соблюдены: файлы в `tests/**` не открывались и не изменялись.
- **Спорные моменты:** отсутствуют, реализация полностью соответствует требованиям спецификации PILOT-4.

## Отчёт о приёмке (тестировщик agy-test)

- **Ветка:** `pair/format-money`
- **Тесты:** `packages/core/tests/money-format.test.ts` (20 тестов, строго покрывающих требования PILOT-4:
  - форматирование сумм за пределами safe integer (> 2⁵³, до 26-значных величин) без потери младших разрядов и без экспоненциальной нотации;
  - явная локаль и независимость от среды хоста (`ru-RU`, `en-US`, `de-DE`);
  - масштаб валют и количество знаков (0, 2, 3 знака);
  - режимы `currencyDisplay`: `symbol` (по умолчанию) и `code`;
  - отрицательные числа, включая суммы меньше одной мажорной единицы, и ноль;
  - строгая валидация входных данных и опций без исключений с возвратом `ValidationError`).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (61 test files passed, 878 tests passed, 0 failed).
    - `packages/core/tests/money-format.test.ts` — 20/20 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны Turbo).
- **Границы файлов:** файлы реализации (`src/**`) не открывались и не изменялись.
- **Статус:** Всё зелёное. Задача перенесена в `agents/pair/done/`.
