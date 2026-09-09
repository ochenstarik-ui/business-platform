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

## Отчёт кодера (agy3-codex)

- **Ветка:** `pair3/money-minmax`
- **Что сделано:**
  - Опубликована и экспортирована поверхность в `packages/core/src/index.ts` и `packages/core/src/money-compare.ts`:
    - `minMoney(a: Money, b: Money): Result<Money, ValidationError>`
    - `maxMoney(a: Money, b: Money): Result<Money, ValidationError>`
    - `clampMoney(v: Money, lo: Money, hi: Money): Result<Money, ValidationError>`
  - Реализованы тела всех трёх функций без каких-либо throw-заглушек:
    - Все операции сравнения построены строго поверх существующего `compareMoney` (целые минорные единицы `bigint`, полное отсутствие `number`/`parseFloat`/`toFixed` на денежном пути).
    - Разные валюты у аргументов возвращают `ValidationError` (`reason: 'currency_mismatch'`) без исключений.
    - В `clampMoney` при `lo > hi` возвращается `ValidationError` (`reason: 'invalid_range'`). Значения внутри диапазона возвращают сам `v`, ниже `lo` возвращают `lo`, выше `hi` возвращают `hi`. Границы диапазона включительны.
    - При равных суммах `minMoney`/`maxMoney` возвращают эквивалентный `Money`.
    - Суммы за пределами safe integer (`2^53`) обрабатываются точно благодаря представлению на `bigint`.
  - Дисциплина ролей (PAIRED-TESTING): изменения кодера строго ограничены `packages/core/src/**` (`money-compare.ts` и экспорт в `index.ts`). Файлы тестов (`tests/**`) не модифицировались и не просматривались.
  - Оркестрация: черновик реализации — Flash (high), доработка краевых случаев (проверка инвариантов порядка и диапазонов, обработка несоответствия валют во всех позициях clamp, чистота кода и отсутствие зависимостей от локали/пояса хоста) — Gemini Pro (high).
  - Гейт проверок:
    - `npm run lint` — 0 ошибок.
    - `npm run typecheck` — 0 ошибок.
    - `npm test` — 70 passed, 1 skipped, 0 failed (1132 passed, 0 failed; в т.ч. 82/82 тестов в money-compare).
    - `npm run build` — 15 пакетов собраны успешно.
- **Что спорно:**
  - Спорных моментов нет. Реализация точно следует требованиям PILOT-6 и инвариантам предметной области ядра.

## Отчёт о приёмке (тестировщик agy3-test)

- **Ветка:** `pair3/money-minmax`
- **Тесты:** `packages/core/tests/money-compare.test.ts` (82 теста: полное покрытие требований PILOT-6):
  - Сравнение сумм строго через `compareMoney` (bigint минорные единицы, отсутствие Number/parseFloat).
  - Обработка несовпадения валют через `ValidationError` без исключений (`minMoney`, `maxMoney`, `clampMoney`).
  - Поведение `clampMoney`: `lo > hi` → `ValidationError`; внутри диапазона → `v`; ниже `lo` → `lo`; выше `hi` → `hi`; включительные границы.
  - Равные суммы: `minMoney`/`maxMoney` возвращают эквивалентные значения `Money`.
  - Корректная обработка крупных чисел за пределами safe integer (`2^53`).
  - Алгебраические инварианты (коммутативность, упорядоченность, закон сохранения сумм, композиция clamp) и property-based тесты на 200 случайных кейсах.
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (0 ошибок компиляции TypeScript).
  - `npm test` — ОК (70 test files passed, 1 skipped, 1132 passed, 0 failed).
    - `packages/core/tests/money-compare.test.ts` — 82/82 passed.
  - `npm run build` (`turbo run build --force`) — ОК (все 15 пакетов monorepo успешно собраны).
- **Дисциплина ролей (PAIRED-TESTING):**
  - Тестировщик владеет исключительно `tests/**` (`packages/core/tests/money-compare.test.ts`).
  - Файлы реализации `src/**` не изменялись.
- **Статус:** Всё зелёное (0 фейлов, реальный прогон всех проверок гейта, заглушек нет). Задача перенесена в `agents/pair3/done/`.
