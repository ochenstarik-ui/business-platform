/**
 * Order pricing (W-51): line totals, discounts, and tax over Money inputs.
 * Pure calculation — no order domain entities, DB, or network.
 *
 * ============================================================================
 * Discount application order (FIXED — look here when auditing totals)
 * ============================================================================
 *
 * 1. Line gross = unitPrice.amountMinor * quantity (bigint multiply only).
 * 2. Line-scoped discounts, in the order they appear in `discounts`, each
 *    applied to its target line's current remaining amount.
 * 3. Order-scoped discounts, in the order they appear. Each is converted to a
 *    fixed Money amount (percent → round of current order sum), then split
 *    across lines with `allocateByWeights` using weights = current remaining
 *    line minors. Parts always sum to the discount exactly (W-23 guarantee),
 *    so Σ(line totals) stays equal to the order total after every step.
 * 4. Tax per line on the post-discount amount via `taxExclusive` or
 *    `taxInclusive` (rate may differ per line).
 *
 * Why this order: a 10% order discount and a 100₽ line discount yield different
 * results depending on sequence — line discounts change the weights used to
 * allocate order discounts. Tax sits last so the taxable base is the final
 * discounted amount and Σ(lines) == order total still holds after tax.
 */

import { ValidationError } from './errors.js';
import {
  allocateByWeights,
  roundDiv,
  taxExclusive,
  taxInclusive,
  validateRational,
  type Rational,
  type RoundingMode,
} from './money-ops.js';
import type { CurrencyCode, Money } from './money.js';
import { err, ok, type Result } from './result.js';

// ============================================================================
// Inputs
// ============================================================================

export type PricingLineInput = {
  readonly unitPrice: Money;
  readonly quantity: bigint;
  readonly taxRate: Rational;
};

export type DiscountScope = 'line' | 'order';

/** Fixed Money off a line or the whole order. */
export type FixedDiscount = {
  readonly kind: 'fixed';
  readonly amount: Money;
  readonly scope: DiscountScope;
  /** Required when scope is `line`. */
  readonly lineIndex?: number;
};

/** Percent off a line or the whole order (rate as Rational, e.g. 10/100). */
export type PercentDiscount = {
  readonly kind: 'percent';
  readonly rate: Rational;
  readonly scope: DiscountScope;
  readonly lineIndex?: number;
};

/**
 * Replace the unit price on one line. Discount = (old − new) × quantity.
 * Only valid as a line-scoped discount.
 */
export type UnitPriceDiscount = {
  readonly kind: 'unit_price';
  readonly unitPrice: Money;
  readonly scope: 'line';
  readonly lineIndex: number;
};

export type PricingDiscount = FixedDiscount | PercentDiscount | UnitPriceDiscount;

export type TaxMode = 'exclusive' | 'inclusive';

export type PricingOptions = {
  readonly taxMode: TaxMode;
  readonly roundingMode: RoundingMode;
};

// ============================================================================
// Outputs
// ============================================================================

export type PricedLine = {
  readonly unitPrice: Money;
  readonly quantity: bigint;
  /** unitPrice × quantity before any discount. */
  readonly gross: Money;
  /** Total discount applied to this line (line + allocated order shares). */
  readonly discount: Money;
  /** Amount after discounts, before exclusive tax add-on / after inclusive extract base. */
  readonly base: Money;
  readonly tax: Money;
  /** Payable for the line (base + tax). */
  readonly total: Money;
};

/**
 * Full order breakdown — every field independently checkable.
 * Identity (exclusive and inclusive): total == baseTotal + taxTotal
 * and total == Σ(lines.total); discountTotal == Σ(lines.discount);
 * subtotal == Σ(lines.gross).
 */
export type PricingBreakdown = {
  readonly currencyCode: CurrencyCode;
  readonly lines: readonly PricedLine[];
  /** Sum of line gross amounts (before discounts). */
  readonly subtotal: Money;
  /** Sum of all discounts applied. */
  readonly discountTotal: Money;
  /** Sum of post-discount taxable bases. */
  readonly baseTotal: Money;
  readonly taxTotal: Money;
  readonly total: Money;
};

function asMoney(amountMinor: bigint, currencyCode: CurrencyCode): Money {
  return { amountMinor, currencyCode };
}

function requireCurrency(money: Money, expected: CurrencyCode, field: string): Result<true, ValidationError> {
  if (money.currencyCode !== expected) {
    return err(
      new ValidationError({
        field,
        reason: 'currency_mismatch',
        left: expected,
        right: money.currencyCode,
      }),
    );
  }
  return ok(true);
}

function requireLineIndex(
  lineIndex: number | undefined,
  lineCount: number,
  field: string,
): Result<number, ValidationError> {
  if (lineIndex === undefined || !Number.isInteger(lineIndex) || lineIndex < 0 || lineIndex >= lineCount) {
    return err(new ValidationError({ field, reason: 'invalid_line_index', lineIndex }));
  }
  return ok(lineIndex);
}

/**
 * Subtract `discount` from `current` without going negative.
 * Exceeding the remaining amount is an error — never silent clamp-to-zero.
 */
function applyFixedToAmount(
  current: bigint,
  discount: bigint,
  field: string,
): Result<bigint, ValidationError> {
  if (discount < 0n) {
    return err(new ValidationError({ field, reason: 'negative_discount' }));
  }
  if (discount > current) {
    return err(
      new ValidationError({
        field,
        reason: 'discount_exceeds_amount',
        discount: discount.toString(),
        amount: current.toString(),
      }),
    );
  }
  return ok(current - discount);
}

function percentOf(
  amount: bigint,
  rate: Rational,
  mode: RoundingMode,
  field: string,
): Result<bigint, ValidationError> {
  const rateOk = validateRational(rate);
  if (!rateOk.ok) return rateOk;
  if (rate.numerator < 0n) {
    return err(new ValidationError({ field: `${field}.rate`, reason: 'negative_rate' }));
  }
  // rate > 100% would exceed amount after rounding in awkward cases; reject early
  // when numerator > denominator (strictly more than 100%).
  if (rate.numerator > rate.denominator) {
    return err(new ValidationError({ field: `${field}.rate`, reason: 'rate_exceeds_100_percent' }));
  }
  return roundDiv(amount * rate.numerator, rate.denominator, mode);
}

type MutableLine = {
  unitPrice: Money;
  quantity: bigint;
  gross: bigint;
  remaining: bigint;
  discount: bigint;
  taxRate: Rational;
};

/**
 * Price an order from lines + discounts.
 * See file-level comment for the mandatory discount application order.
 */
export function priceOrder(
  lines: readonly PricingLineInput[],
  discounts: readonly PricingDiscount[],
  options: PricingOptions,
): Result<PricingBreakdown, ValidationError> {
  if (lines.length === 0) {
    return err(new ValidationError({ field: 'lines', reason: 'empty_lines' }));
  }

  const currencyCode = lines[0]!.unitPrice.currencyCode;
  const working: MutableLine[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const cur = requireCurrency(line.unitPrice, currencyCode, `lines[${i}].unitPrice`);
    if (!cur.ok) return cur;
    if (line.quantity < 0n) {
      return err(new ValidationError({ field: `lines[${i}].quantity`, reason: 'negative_quantity' }));
    }
    const rateOk = validateRational(line.taxRate);
    if (!rateOk.ok) {
      return err(
        new ValidationError({
          field: `lines[${i}].taxRate`,
          reason: rateOk.error.details?.reason ?? 'invalid_rate',
        }),
      );
    }
    if (line.taxRate.numerator < 0n) {
      return err(new ValidationError({ field: `lines[${i}].taxRate`, reason: 'negative_rate' }));
    }

    // bigint × bigint — never number. Zero quantity → zero gross.
    const gross = line.unitPrice.amountMinor * line.quantity;
    working.push({
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      gross,
      remaining: gross,
      discount: 0n,
      taxRate: line.taxRate,
    });
  }

  // ---- Step 2 & 3: discounts in listed order, line scope before using order weights ----
  for (let d = 0; d < discounts.length; d++) {
    const discount = discounts[d]!;
    const field = `discounts[${d}]`;

    if (discount.scope === 'line') {
      const idxResult = requireLineIndex(discount.lineIndex, working.length, `${field}.lineIndex`);
      if (!idxResult.ok) return idxResult;
      const idx = idxResult.value;
      const target = working[idx]!;

      let discountMinor: bigint;
      if (discount.kind === 'fixed') {
        const cur = requireCurrency(discount.amount, currencyCode, `${field}.amount`);
        if (!cur.ok) return cur;
        discountMinor = discount.amount.amountMinor;
      } else if (discount.kind === 'percent') {
        const pct = percentOf(target.remaining, discount.rate, options.roundingMode, field);
        if (!pct.ok) return pct;
        discountMinor = pct.value;
      } else {
        // unit_price
        const cur = requireCurrency(discount.unitPrice, currencyCode, `${field}.unitPrice`);
        if (!cur.ok) return cur;
        if (discount.unitPrice.amountMinor < 0n) {
          return err(new ValidationError({ field: `${field}.unitPrice`, reason: 'negative_unit_price' }));
        }
        if (discount.unitPrice.amountMinor > target.unitPrice.amountMinor) {
          return err(
            new ValidationError({
              field: `${field}.unitPrice`,
              reason: 'unit_price_above_original',
            }),
          );
        }
        const delta = target.unitPrice.amountMinor - discount.unitPrice.amountMinor;
        discountMinor = delta * target.quantity;
      }

      const next = applyFixedToAmount(target.remaining, discountMinor, field);
      if (!next.ok) return next;
      target.remaining = next.value;
      target.discount += discountMinor;
      continue;
    }


    // scope === order (unit_price is typed as line-only)
    const orderSum = working.reduce((acc, l) => acc + l.remaining, 0n);
    let discountMinor: bigint;
    if (discount.kind === 'fixed') {
      const cur = requireCurrency(discount.amount, currencyCode, `${field}.amount`);
      if (!cur.ok) return cur;
      discountMinor = discount.amount.amountMinor;
    } else {
      const pct = percentOf(orderSum, discount.rate, options.roundingMode, field);
      if (!pct.ok) return pct;
      discountMinor = pct.value;
    }

    if (discountMinor < 0n) {
      return err(new ValidationError({ field, reason: 'negative_discount' }));
    }
    if (discountMinor === 0n) {
      continue;
    }
    if (discountMinor > orderSum) {
      return err(
        new ValidationError({
          field,
          reason: 'discount_exceeds_amount',
          discount: discountMinor.toString(),
          amount: orderSum.toString(),
        }),
      );
    }

    const weights = working.map((l) => l.remaining);
    // All-zero weights only possible when orderSum === 0; already rejected above
    // when discountMinor > 0. allocateByWeights still needs a non-zero total weight.
    const parts = allocateByWeights(asMoney(discountMinor, currencyCode), weights);
    if (!parts.ok) return parts;

    let partsSum = 0n;
    for (let i = 0; i < working.length; i++) {
      const share = parts.value[i]!.amountMinor;
      partsSum += share;
      const next = applyFixedToAmount(working[i]!.remaining, share, `${field}.allocated[${i}]`);
      if (!next.ok) return next;
      working[i]!.remaining = next.value;
      working[i]!.discount += share;
    }
    if (partsSum !== discountMinor) {
      // Defensive: allocateByWeights contract; should be unreachable.
      return err(
        new ValidationError({
          field,
          reason: 'allocation_sum_mismatch',
          expected: discountMinor.toString(),
          actual: partsSum.toString(),
        }),
      );
    }
  }

  // ---- Step 4: tax per line ----
  const priced: PricedLine[] = [];
  let subtotalMinor = 0n;
  let discountTotalMinor = 0n;
  let baseTotalMinor = 0n;
  let taxTotalMinor = 0n;
  let totalMinor = 0n;

  for (let i = 0; i < working.length; i++) {
    const w = working[i]!;
    const rate = w.taxRate;
    const postDiscount = asMoney(w.remaining, currencyCode);

    let base: Money;
    let tax: Money;
    let lineTotal: Money;

    if (options.taxMode === 'exclusive') {
      const breakdown = taxExclusive(postDiscount, rate, options.roundingMode);
      if (!breakdown.ok) return breakdown;
      base = breakdown.value.base;
      tax = breakdown.value.tax;
      lineTotal = breakdown.value.gross;
    } else {
      const breakdown = taxInclusive(postDiscount, rate, options.roundingMode);
      if (!breakdown.ok) return breakdown;
      base = breakdown.value.base;
      tax = breakdown.value.tax;
      lineTotal = breakdown.value.gross; // == postDiscount
    }

    priced.push({
      unitPrice: w.unitPrice,
      quantity: w.quantity,
      gross: asMoney(w.gross, currencyCode),
      discount: asMoney(w.discount, currencyCode),
      base,
      tax,
      total: lineTotal,
    });

    subtotalMinor += w.gross;
    discountTotalMinor += w.discount;
    baseTotalMinor += base.amountMinor;
    taxTotalMinor += tax.amountMinor;
    totalMinor += lineTotal.amountMinor;
  }

  return ok({
    currencyCode,
    lines: priced,
    subtotal: asMoney(subtotalMinor, currencyCode),
    discountTotal: asMoney(discountTotalMinor, currencyCode),
    baseTotal: asMoney(baseTotalMinor, currencyCode),
    taxTotal: asMoney(taxTotalMinor, currencyCode),
    total: asMoney(totalMinor, currencyCode),
  });
}
