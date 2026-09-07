# PILOT-1-FIX — упрочнить splitMoney (по находкам панели аудита)

> Полоса `pair`. Кодер — `src/**`, тестер — `tests/**`, по `agents/pair/PAIR-LOOP.md`.
> Правки существующего файла `packages/core/src/money-split.ts` и его тестов.

Панель (agy-analitiks + grok) на мёрже b94b2574 нашла три вещи. Закрыть их.

## Замечания приёмки (исправить)

1. **`parts` без верхней границы → краш в обход контракта (Medium, нашли оба).**
   Сейчас при большом `parts` идёт `new Array(parts)` и функция **кидает**
   `RangeError`, хотя сигнатура обещает `Result<..., ValidationError>`.
   - Добавить проверку: если `parts` не безопасное целое или `parts` больше
     разумного предела (возьми `1_000_000`), вернуть
     `err(new ValidationError({ field: 'parts', reason: 'invalid_parts' }))`,
     **не бросать исключение**. Проверка — до `new Array(parts)`.

2. **`Number(rem)` на денежном пути (Low, нашёл agy).**
   Убрать `const remainderCount = Number(rem);`. Сравнение в цикле вести на
   bigint: `const shareAbs = BigInt(i) < rem ? baseAmount + 1n : baseAmount;`.
   Никаких `Number()` над денежными/минорными величинами.

## Замечания тестировщику (добавить тесты)

3. Покрыть невалидный `total`: `null`, не-объект, массив → `Result` с
   `reason: 'invalid_money_transport'` (не бросок).
4. Покрыть `parts` за границей: очень большой `parts` (например `2 ** 31`) и
   несейф-целое → возвращается `invalid_parts`, **исключение не кидается**.

## Проверка
`npm run lint && npm run typecheck && npm test && npm run build` — зелёные.
Инвариант суммы и раздача остатка должны сохраниться (существующие тесты не
ослаблять).

## Границы
Только `packages/core/src/money-split.ts` (кодер) и
`packages/core/tests/money-split.test.ts` (тестер). Больше ничего не трогать.

## Отчёт о выполнении (кодер agy-codex)

- **Ветка:** `pair/split-hardening`
- **Файлы:**
  - `packages/core/src/money-split.ts` (упрочнение `splitMoney` по замечаниям аудита)
- **Выполнено:**
  - Сигнатура (поверхность) опубликована первым коммитом (`9b28ed5`).
  - Добавлена строгая валидация `parts`: проверка на тип `number`, `Number.isSafeInteger(parts)`, `parts > 0` и верхнюю границу `parts <= 1_000_000`. При нарушении возвращается `err(new ValidationError({ field: 'parts', reason: 'invalid_parts' }))` до вызова `new Array(parts)` без выброса `RangeError`.
  - Добавлена валидация входного `total`: проверка `total === null || typeof total !== 'object' || Array.isArray(total)`. При нарушении возвращается `err(new ValidationError({ field: 'total', reason: 'invalid_money_transport' }))` без выброса исключений.
  - Убран `Number(rem)` с денежного пути: распределение остатка вычисляется исключительно на `bigint` через сравнение `BigInt(i) < rem`.
  - Сохранены все математические инварианты: точная сумма частей, корректное распределение остатка, поддержка отрицательных сумм.
  - Пройдены `npm run lint` и `npm run typecheck`, сборка пакета успешна.
  - Файлы тестов не просматривались и не модифицировались.
- **Спорные моменты:** отсутствуют, реализация строго соответствует контракту и требованиям задачи.

## Отчёт о приёмке (тестировщик agy-test)

- **Ветка:** `pair/split-hardening`
- **Тесты:** `packages/core/tests/money-split.test.ts` (22 теста, включая тесты на невалидный total, границы parts, несейф-целые, property-based тест на 200 случайных наборов).
- **Результаты прогона гейта:**
  - `npm run lint` — ОК (0 ошибок).
  - `npm run typecheck` — ОК (компиляция TypeScript без ошибок).
  - `npm test` — ОК (57 test files passed, 777 tests passed, 0 failed).
    - `packages/core/tests/money-split.test.ts` — 22/22 passed.
  - `npm run build` — ОК (все 15 пакетов monorepo успешно собраны).
- **Статус:** Всё зелёное. Перенесено в `agents/pair/done/`.
