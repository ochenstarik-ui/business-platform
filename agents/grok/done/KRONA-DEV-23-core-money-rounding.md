# Отчёт: KRONA-DEV-23 — округление, распределение и налоги в деньгах (W-23)

- **Задание:** `../inbox/KRONA-DEV-23-core-money-rounding.md`
- **Агент:** grok
- **Дата:** 2026-09-05
- **Ветка:** `grok/krona-dev-23-core-money-rounding`
- **PR:** не открывался (по CRON-AUTONOMY); compare:
  https://git.ochenstarik.ru/ochenstarik/business-platform/compare/main...grok/krona-dev-23-core-money-rounding

## Что сделано

Чистые функции в packages/core поверх Money (bigint). Без float для сумм.

1. Округление — packages/core/src/money-ops.ts
   - RoundingMode: half_up | half_even | down | up
   - roundDiv(numerator, denominator, mode)
   - negatives: absolute rule then restore sign
   - down=toward zero, up=away, half_up=ties away, half_even=banker
   - roundMoney(amount, factorDenom, mode)
2. Allocation: allocateMoney, allocateByWeights (Hamilton)
3. Tax: taxExclusive, taxInclusive with exact gross = base + tax
4. FX: convertMoney with rational rate param; rates not stored
5. Types Rational, TaxBreakdown; exported from index.ts
6. Tests: packages/core/tests/money-rounding.test.ts (16 cases)

### Remainder rule (Hamilton / largest remainder)

For absolute amount A and weights w_i with W = sum(w_i):
1. q_i = trunc(A * w_i / W), r_i = (A * w_i) % W
2. leftover = A - sum(q_i)
3. leftover units one-by-one to largest r_i; ties -> lower index
4. if total negative, negate all parts after steps 1-3

Why parts always sum: sum(q_i)+leftover=A by construction; each leftover unit increments exactly one part. Common sign => sum(parts)=total.

Rates: rationals { numerator: bigint; denominator: bigint }, denominator > 0.

## Verified

```text
lint typecheck test build green; 287 tests
```

## Not done

- FX rate storage
- Outside packages/core except report+assignments

## Questions

1. Reject negative weights OK?
2. Need round-to-N-decimals API?

