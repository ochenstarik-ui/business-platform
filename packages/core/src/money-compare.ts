/**
 * Money comparison selectors: minMoney, maxMoney, clampMoney.
 * Built strictly on top of compareMoney (bigint minor units, no Number/parseFloat).
 */

import { ValidationError } from './errors.js';
import { compareMoney, type Money } from './money.js';
import { err, ok, type Result } from './result.js';

/**
 * Returns the smaller of two monetary amounts.
 * If amounts are equal, returns an equivalent Money (a).
 * Fails with ValidationError on currency mismatch.
 */
export function minMoney(a: Money, b: Money): Result<Money, ValidationError> {
  const cmp = compareMoney(a, b);
  if (!cmp.ok) {
    return cmp;
  }
  return ok(cmp.value <= 0 ? a : b);
}

/**
 * Returns the larger of two monetary amounts.
 * If amounts are equal, returns an equivalent Money (a).
 * Fails with ValidationError on currency mismatch.
 */
export function maxMoney(a: Money, b: Money): Result<Money, ValidationError> {
  const cmp = compareMoney(a, b);
  if (!cmp.ok) {
    return cmp;
  }
  return ok(cmp.value >= 0 ? a : b);
}

/**
 * Clamps a monetary amount to the range [lo, hi].
 * - Inside range: returns v
 * - Below lo: returns lo
 * - Above hi: returns hi
 * - lo > hi: fails with ValidationError
 * - Currency mismatch: fails with ValidationError
 * Boundaries are inclusive.
 */
export function clampMoney(
  v: Money,
  lo: Money,
  hi: Money,
): Result<Money, ValidationError> {
  const rangeCmp = compareMoney(lo, hi);
  if (!rangeCmp.ok) {
    return rangeCmp;
  }
  if (rangeCmp.value > 0) {
    return err(
      new ValidationError({
        field: 'range',
        reason: 'invalid_range',
        lo,
        hi,
      }),
    );
  }

  const vLo = compareMoney(v, lo);
  if (!vLo.ok) {
    return vLo;
  }
  if (vLo.value < 0) {
    return ok(lo);
  }

  const vHi = compareMoney(v, hi);
  if (!vHi.ok) {
    return vHi;
  }
  if (vHi.value > 0) {
    return ok(hi);
  }

  return ok(v);
}
