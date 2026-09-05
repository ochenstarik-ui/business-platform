/**
 * Money rounding, allocation (largest remainder), tax, and FX conversion.
 * All monetary math uses bigint minor units only — no floating point.
 */

import { ValidationError } from './errors.js';
import { money, type CurrencyCode, type Money } from './money.js';
import { err, ok, type Result } from './result.js';

/** Explicit rounding rule for integer division of monetary quantities. */
export type RoundingMode = 'half_up' | 'half_even' | 'down' | 'up';

/**
 * Rational rate (tax or FX). Denominator must be positive.
 * Example: 20% VAT → { numerator: 20n, denominator: 100n }.
 * FX: multiply source minor by num/den into destination minor.
 */
export type Rational = {
  readonly numerator: bigint;
  readonly denominator: bigint;
};

export type TaxBreakdown = {
  readonly base: Money;
  readonly tax: Money;
  readonly gross: Money;
};

const ROUNDING_MODES: ReadonlySet<string> = new Set(['half_up', 'half_even', 'down', 'up']);

function isRoundingMode(value: string): value is RoundingMode {
  return ROUNDING_MODES.has(value);
}

/**
 * Rounded integer division: round(numerator / denominator) with explicit mode.
 * Negatives are symmetric: apply the absolute rule, then restore the sign of the
 * true quotient (sign(numerator) * sign(denominator)).
 *
 * - down: toward zero
 * - up: away from zero
 * - half_up: ties away from zero
 * - half_even: banker's rounding (ties to even absolute quotient)
 */
export function roundDiv(
  numerator: bigint,
  denominator: bigint,
  mode: RoundingMode,
): Result<bigint, ValidationError> {
  if (denominator === 0n) {
    return err(new ValidationError({ field: 'denominator', reason: 'division_by_zero' }));
  }
  if (!isRoundingMode(mode)) {
    return err(new ValidationError({ field: 'mode', reason: 'invalid_rounding_mode', mode }));
  }

  const resultNegative = (numerator < 0n) !== (denominator < 0n);
  const absN = numerator < 0n ? -numerator : numerator;
  const absD = denominator < 0n ? -denominator : denominator;

  const q = absN / absD;
  const r = absN % absD;
  if (r === 0n) {
    return ok(resultNegative ? -q : q);
  }

  let absRounded: bigint;
  switch (mode) {
    case 'down':
      absRounded = q;
      break;
    case 'up':
      absRounded = q + 1n;
      break;
    case 'half_up': {
      // Tie when 2*r === absD → round away from zero (absRounded = q + 1).
      absRounded = 2n * r >= absD ? q + 1n : q;
      break;
    }
    case 'half_even': {
      const twice = 2n * r;
      if (twice < absD) {
        absRounded = q;
      } else if (twice > absD) {
        absRounded = q + 1n;
      } else {
        // Tie: choose even absolute quotient.
        absRounded = q % 2n === 0n ? q : q + 1n;
      }
      break;
    }
  }

  return ok(resultNegative ? -absRounded : absRounded);
}

export function validateRational(rate: Rational): Result<Rational, ValidationError> {
  if (rate.denominator <= 0n) {
    return err(
      new ValidationError({
        field: 'rate.denominator',
        reason: 'non_positive_denominator',
      }),
    );
  }
  return ok(rate);
}

/**
 * Allocate `total` into `parts` equal shares (weights all 1).
 * Parts always sum exactly to `total` via largest-remainder (Hamilton).
 */
export function allocateMoney(
  total: Money,
  parts: number,
): Result<Money[], ValidationError> {
  if (!Number.isInteger(parts) || parts <= 0) {
    return err(new ValidationError({ field: 'parts', reason: 'invalid_parts_count', parts }));
  }
  const weights = Array.from({ length: parts }, () => 1n);
  return allocateByWeights(total, weights);
}

/**
 * Proportional split by non-negative bigint weights (Hamilton / largest remainder).
 * Rejects empty weights and zero total weight.
 * Guarantee: sum(parts.amountMinor) === total.amountMinor (same currency).
 *
 * Remainder rule: each part gets trunc(totalAbs * w_i / sumW); leftover minor
 * units (totalAbs - sum of truncations) go one each to the parts with the
 * largest remainders (prod % sumW), ties broken by lower index. Sign of total
 * is applied to every part after absolute allocation (symmetric negatives).
 */
export function allocateByWeights(
  total: Money,
  weights: readonly bigint[],
): Result<Money[], ValidationError> {
  const n = weights.length;
  if (n === 0) {
    return err(new ValidationError({ field: 'weights', reason: 'empty_weights' }));
  }

  let sumW = 0n;
  for (let i = 0; i < n; i++) {
    const w = weights[i]!;
    if (w < 0n) {
      return err(new ValidationError({ field: 'weights', reason: 'negative_weight', index: i }));
    }
    sumW += w;
  }
  if (sumW === 0n) {
    return err(new ValidationError({ field: 'weights', reason: 'zero_total_weights' }));
  }

  const signed = total.amountMinor;
  const negative = signed < 0n;
  const absTotal = negative ? -signed : signed;

  const floors: bigint[] = new Array(n);
  const remEntries: { index: number; rem: bigint }[] = new Array(n);
  let floorSum = 0n;

  for (let i = 0; i < n; i++) {
    const prod = absTotal * weights[i]!;
    const q = prod / sumW;
    const r = prod % sumW;
    floors[i] = q;
    floorSum += q;
    remEntries[i] = { index: i, rem: r };
  }

  let leftover = absTotal - floorSum;
  remEntries.sort((a, b) => {
    if (a.rem > b.rem) return -1;
    if (a.rem < b.rem) return 1;
    return a.index - b.index;
  });

  let k = 0;
  while (leftover > 0n) {
    floors[remEntries[k]!.index]! += 1n;
    leftover -= 1n;
    k += 1;
  }

  const currencyCode = total.currencyCode;
  const result: Money[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const minor = negative ? -floors[i]! : floors[i]!;
    result[i] = { amountMinor: minor, currencyCode };
  }
  return ok(result);
}

/** Tax add-on: tax = round(base * rate), gross = base + tax. */
export function taxExclusive(
  base: Money,
  rate: Rational,
  mode: RoundingMode,
): Result<TaxBreakdown, ValidationError> {
  const rateOk = validateRational(rate);
  if (!rateOk.ok) return rateOk;
  if (rate.numerator < 0n) {
    return err(new ValidationError({ field: 'rate.numerator', reason: 'negative_rate' }));
  }

  const taxMinor = roundDiv(base.amountMinor * rate.numerator, rate.denominator, mode);
  if (!taxMinor.ok) return taxMinor;

  const tax: Money = { amountMinor: taxMinor.value, currencyCode: base.currencyCode };
  const gross: Money = {
    amountMinor: base.amountMinor + tax.amountMinor,
    currencyCode: base.currencyCode,
  };
  return ok({ base, tax, gross });
}

/**
 * Inclusive tax extract: base = round(gross / (1 + rate)), tax = gross - base.
 * Exact identity: gross.amountMinor === base.amountMinor + tax.amountMinor.
 */
export function taxInclusive(
  gross: Money,
  rate: Rational,
  mode: RoundingMode,
): Result<TaxBreakdown, ValidationError> {
  const rateOk = validateRational(rate);
  if (!rateOk.ok) return rateOk;
  if (rate.numerator < 0n) {
    return err(new ValidationError({ field: 'rate.numerator', reason: 'negative_rate' }));
  }

  // base = round(gross * den / (den + num))
  const denom = rate.denominator + rate.numerator;
  const baseMinor = roundDiv(gross.amountMinor * rate.denominator, denom, mode);
  if (!baseMinor.ok) return baseMinor;

  const base: Money = { amountMinor: baseMinor.value, currencyCode: gross.currencyCode };
  const tax: Money = {
    amountMinor: gross.amountMinor - base.amountMinor,
    currencyCode: gross.currencyCode,
  };
  return ok({ base, tax, gross });
}

/**
 * FX convert with explicit rational rate and rounding mode.
 * result_minor = round(source_minor * rate.num / rate.den); currency = target.
 * Does not store or fetch rates. Different currencies still cannot be added.
 */
export function convertMoney(
  source: Money,
  targetCurrency: string,
  rate: Rational,
  mode: RoundingMode,
): Result<Money, ValidationError> {
  const rateOk = validateRational(rate);
  if (!rateOk.ok) return rateOk;
  if (rate.numerator < 0n) {
    return err(new ValidationError({ field: 'rate.numerator', reason: 'negative_rate' }));
  }

  const converted = roundDiv(source.amountMinor * rate.numerator, rate.denominator, mode);
  if (!converted.ok) return converted;
  return money(converted.value, targetCurrency);
}

/** Round a Money amount by dividing its minor units by `factorDenom` (e.g. 100n → major). */
export function roundMoney(
  amount: Money,
  factorDenom: bigint,
  mode: RoundingMode,
): Result<Money, ValidationError> {
  if (factorDenom <= 0n) {
    return err(
      new ValidationError({ field: 'factorDenom', reason: 'non_positive_factor', factorDenom }),
    );
  }
  const rounded = roundDiv(amount.amountMinor, factorDenom, mode);
  if (!rounded.ok) return rounded;
  return ok({ amountMinor: rounded.value, currencyCode: amount.currencyCode as CurrencyCode });
}
