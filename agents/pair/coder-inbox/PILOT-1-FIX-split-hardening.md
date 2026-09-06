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
