# Отчёт: KRONA-DEV-51 — расчёт цены, скидок и налогов (W-51)

- **Задание:** `../inbox/KRONA-DEV-51-core-pricing.md`
- **Агент:** grok
- **Дата:** 2026-09-06
- **Ветка:** `grok/krona-dev-51-core-pricing`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-51-core-pricing
- **Commit:** ead81d2a69cfa18f2f9f4fda33e3ac172624f00e

## Что сделано

Чистая механика в `packages/core/src/pricing.ts`. Без доменных сущностей заказа, БД, сети и внешних библиотек. Экспорт из `packages/core/src/index.ts`. Тесты: `packages/core/tests/pricing.test.ts` (11 cases).

1. **Строка:** `gross = unitPrice.amountMinor * quantity` (bigint), всё на `Money`.
2. **Скидки:** `fixed` / `percent` / `unit_price`; scope `line` или `order` (`unit_price` только line).
3. **Порядок применения** — см. ниже (зафиксирован комментарием в файле и тестом на разный итог).
4. **Скидка на заказ** → `allocateByWeights` (W-23); сумма частей = скидке до копейки.
5. **Налог** — `taxExclusive` / `taxInclusive`; ставка на строку своя.
6. **Превышение** скидки над остатком — `ValidationError` (`discount_exceeds_amount`), без обнуления.
7. **Разбор:** `subtotal`, `discountTotal`, `baseTotal`, `taxTotal`, `total` + per-line поля.

### Порядок применения скидок

1. Gross по строкам.
2. Line-скидки в порядке массива `discounts`.
3. Order-скидки в том же порядке: percent → Money от текущей суммы заказа, затем `allocateByWeights` по весам = текущие остатки строк.
4. Налог по строкам на постскидочную сумму.

Почему так: line-скидка меняет веса для order-скидки; 10% на заказ и 100 ₽ на строку дают разный итог при разном порядке (тест закрепляет). Налог последний — база уже финальная.

### Почему сумма строк всегда равна итогу

- Order-скидка режется через `allocateByWeights`: Σ(долей) === скидка.
- После каждой скидки Σ(remaining) уменьшается ровно на её величину.
- Налог по строкам: `total_line = base + tax`; `Σ(total_line) === baseTotal + taxTotal === total`.

## Verified

lint / typecheck / test (606, +11) / build (15/15) — green  
`rg -e 'parseFloat|Number\(|toFixed|Math\.round' packages/core/src/pricing.ts` — пусто

## Not done

- Forgejo PR (compare URL only)
- Outside packages/core except report + assignments

## Questions

Нет.
