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

## Отчёт о выполнении (кодер agy-codex)

- **Ветка:** `pair/parse-money`
- **Файлы:**
  - `packages/core/src/money-parse.ts` (реализация `parseMoney`)
  - `packages/core/src/index.ts` (экспорт `parseMoney`, опубликован в коммите `e7a4093`)
- **Выполнено:**
  - Сигнатура `parseMoney` и экспорт в `packages/core/src/index.ts` опубликованы первым коммитом (`e7a4093`).
  - Реализована функция `parseMoney` строго без floating-point арифметики:
    - Разбор целой и дробной частей строки через строковые операции и точный `bigint`.
    - Никаких `Number`, `parseFloat`, `toFixed`, умножения на 100 на сумме.
    - Точный разбор крупных сумм за пределами `2^53`.
    - Масштаб валюты определяется по таблице ISO-4217 (RUB/USD/EUR = 2, JPY = 0, BHD = 3, CLF = 4 и т.д. с fallback на `Intl.NumberFormat`).
    - Дробная часть длиннее допустимого масштаба валюты возвращает `ValidationError` (без усечения).
    - Разделитель дробной части — только точка `.`.
    - Поддержка ведущего знака `-` (отрицательные суммы, нормализация `-0` / `-0.00` в `"0"`).
    - Тримминг пробелов по краям (включая неразрывные пробелы `\u00a0`).
    - Групповые разделители (запятая) отклоняются с `ValidationError`.
    - Поддержка префикса/суффикса кода валюты (например, `'USD 100.50'`, `'100.50 USD'`, `'USD\u00a0100.00'`); несовпадение кода с переданным `currencyCode` возвращает `ValidationError`.
    - Проверка валидности/известности валюты через `isKnownCurrency` (`CURRENCY_DECIMALS` + `Intl.supportedValuesOf('currency')`), неизвестные коды (например, `'XXX'`, `'FOO'`) отклоняются с `ValidationError`.
    - Пустые/битые строки возвращают `ValidationError`, функция никогда не выбрасывает исключений (never throws).
    - Обеспечен round-trip с `formatMoney(en-US, code)`.
  - Пройден полный гейт:
    - `npm run lint` — чисто (0 ошибок).
    - `npm run typecheck` — чисто.
    - `npm test` — 63 test files passed, 912 tests passed, 0 failed.
    - `npm run build` — все 15 пакетов собраны успешно.
- **Что спорно:**
  - Групповые разделители (запятые / внутренние пробелы) не поддерживаются и строго возвращают `ValidationError` в соответствии с п. 3 требований («Групповые разделители (пробел/запятая) можно не поддерживать — но тогда строка с ними → ValidationError, а не мусор»).

## Отчёт о приёмке (тестировщик agy-test)

- **Ветка:** `pair/parse-money`
- **Тесты:** `packages/core/tests/money-parse.test.ts` (24 теста, строго покрывающих требования PILOT-5:
  - точность и отсутствие потери точности: разбор сумм без float, целочисленный/bigint сбор минорных единиц, корректная обработка значений за пределами `Number.MAX_SAFE_INTEGER` (> 2⁵³, до 30-значных чисел) без экспоненциальной нотации, property-based тест на 50 псевдослучайных bigint величинах;
  - масштабы валют и количество десятичных знаков по таблице валют (2 знака для RUB/USD/EUR, 0 знаков для JPY/KRW/CLP, 3 знака для BHD/KWD/OMR) с возвратом `ValidationError` при превышении точности без тихого усечения;
  - форматирование: разделитель дробной части — только точка `.`, ведущий минус `-` для отрицательных сумм, нормализация `-0` / `-0.00` в `"0"`, обрезка внешних пробелов (`trim`), строгий отказ с `ValidationError` на запятую и групповые разделители;
  - валидация и надёжность: возврат `ValidationError` на пустые/битые строки, некорректные форматы, неизвестные валюты и нестроковые входные данные в рантайме с гарантией отсутствия неперехваченных исключений (`never throws`);
  - round-trip: совместимость `formatMoney(en-US, code) -> parseMoney` для RUB, USD, JPY, EUR, GBP с проверкой совпадения исходного `MoneyTransport` и проверка отказа при конфликте валюты).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (63 test files passed, 912 tests passed, 0 failed).
    - `packages/core/tests/money-parse.test.ts` — 24/24 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны Turbo).
- **Границы файлов:** файлы реализации (`src/**`) не открывались и не изменялись.
- **Статус:** Всё зелёное. Задача перенесена в `agents/pair/done/`.
