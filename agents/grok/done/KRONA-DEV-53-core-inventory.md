# Отчёт: KRONA-DEV-53 — остатки и резервирование (W-53)

- **Задание:** `../inbox/KRONA-DEV-53-core-inventory.md`
- **Агент:** grok
- **Дата:** 2026-09-06
- **Ветка:** `grok/krona-dev-53-core-inventory`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-53-core-inventory
- **Commit:** ac120bd551952d91ba1646749433ef8b9d261bb3

## Что сделано

Чистая механика в `packages/core/src/inventory.ts`. Без БД, системных часов и внешних библиотек. Экспорт из `packages/core/src/index.ts`. Тесты: `packages/core/tests/inventory.test.ts` (15 cases).

1. **Три величины:** `physical`, `reserved` на `StockBalance`; `available()` = physical − reserved (вычисляется, не хранится).
2. **Резерв:** `reserve` — при нехватке `insufficient_available` с shortfall; частичный только при `allowPartial: true`.
3. **Снятие / списание:** `releaseReserve` уменьшает только reserved; `shipReserved` — physical и reserved одновременно.
4. **Партии:** `consumeFromLots` + `sortLots`; политика `fefo` | `fifo` передаётся параметром; `now` — параметром (не Date.now).
5. **Отрицательный остаток** — `negative_quantity` / `ship_exceeds_*`, не минус в ответе.
6. **Единицы:** `unit_mismatch` при pcs↔kg и любой другой паре.
7. **Количество:** рациональ `numerator/denominator` (bigint), редукция через gcd; дробные без float.

### Почему доступное не хранится

Хранимые `physical` и `reserved` — независимые факты операций (приход, резерв, отмена, отгрузка). `available` всегда можно вывести; отдельное поле рано или поздно разойдётся с ними при любом сбое записи. Поэтому на балансе его нет — только `available(balance)`.

### Как представлены дробные количества

`Quantity = { amount: Rational, unit }` где `Rational = { numerator: bigint, denominator: bigint }` (тот же тип, что ставки в money-ops). Пример: 0.75 kg → `1n/2n + 1n/4n = 3n/4n` после `addQty`. Сложение через cross-multiply и gcd; сравнения — cross-multiply. Ни `number`, ни `parseFloat` / `Math.round` в модуле нет.

## Verified

lint / typecheck / test (667, +15) / build (15/15) — green  
`rg -e 'parseFloat|Number\(|toFixed|Math\.round' packages/core/src/inventory.ts` — пусто

## Not done

- Forgejo PR (compare URL only)
- Outside packages/core except report + assignments

## Questions

Нет.
