import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  money,
  addMoney,
  unwrap,
  isOk,
  isErr,
  roundDiv,
  allocateMoney,
  allocateByWeights,
  taxExclusive,
  taxInclusive,
  convertMoney,
  type Money,
} from '../src/index';

function rub(minor: bigint): Money {
  return unwrap(money(minor, 'RUB'));
}

function sumMinors(parts: readonly Money[]): bigint {
  return parts.reduce((acc, p) => acc + p.amountMinor, 0n);
}

describe('roundDiv', () => {
  it('half_up ties away from zero (positive and negative)', () => {
    // 5/2 = 2.5 → 3; -5/2 = -2.5 → -3
    expect(roundDiv(5n, 2n, 'half_up')).toEqual({ ok: true, value: 3n });
    expect(roundDiv(-5n, 2n, 'half_up')).toEqual({ ok: true, value: -3n });
    // 1/2 = 0.5 → 1; -1/2 → -1
    expect(roundDiv(1n, 2n, 'half_up')).toEqual({ ok: true, value: 1n });
    expect(roundDiv(-1n, 2n, 'half_up')).toEqual({ ok: true, value: -1n });
  });

  it('half_even ties to even absolute quotient', () => {
    // 5/2 = 2.5, q=2 even → 2; 3/2 = 1.5, q=1 odd → 2
    expect(roundDiv(5n, 2n, 'half_even')).toEqual({ ok: true, value: 2n });
    expect(roundDiv(3n, 2n, 'half_even')).toEqual({ ok: true, value: 2n });
    // negatives: -5/2 → -2; -3/2 → -2
    expect(roundDiv(-5n, 2n, 'half_even')).toEqual({ ok: true, value: -2n });
    expect(roundDiv(-3n, 2n, 'half_even')).toEqual({ ok: true, value: -2n });
  });

  it('down toward zero and up away from zero', () => {
    expect(roundDiv(5n, 3n, 'down')).toEqual({ ok: true, value: 1n });
    expect(roundDiv(-5n, 3n, 'down')).toEqual({ ok: true, value: -1n });
    expect(roundDiv(5n, 3n, 'up')).toEqual({ ok: true, value: 2n });
    expect(roundDiv(-5n, 3n, 'up')).toEqual({ ok: true, value: -2n });
  });

  it('rejects division by zero', () => {
    const r = roundDiv(1n, 0n, 'down');
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.reason).toBe('division_by_zero');
    }
  });
});

describe('allocateMoney / allocateByWeights', () => {
  it('allocates 100.00 into 3 parts that sum exactly', () => {
    const total = rub(10_000n);
    const parts = unwrap(allocateMoney(total, 3));
    expect(parts).toHaveLength(3);
    expect(sumMinors(parts)).toBe(10_000n);
    // Hamilton: 3333+3333+3334 (one remainder unit)
    const sorted = [...parts.map((p) => p.amountMinor)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(sorted).toEqual([3333n, 3333n, 3334n]);
    expect(parts.every((p) => p.currencyCode === 'RUB')).toBe(true);
  });

  it('rejects zero total weights', () => {
    const r = allocateByWeights(rub(100n), [0n, 0n, 0n]);
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.reason).toBe('zero_total_weights');
    }
  });

  it('rejects empty and negative weights; invalid parts count', () => {
    expect(isErr(allocateByWeights(rub(1n), []))).toBe(true);
    expect(isErr(allocateByWeights(rub(1n), [1n, -1n]))).toBe(true);
    expect(isErr(allocateMoney(rub(1n), 0))).toBe(true);
    expect(isErr(allocateMoney(rub(1n), 1.5))).toBe(true);
  });

  it('allocates negative totals symmetrically and preserves exact sum', () => {
    const total = rub(-10_000n);
    const parts = unwrap(allocateMoney(total, 3));
    expect(sumMinors(parts)).toBe(-10_000n);
    const absSorted = [...parts.map((p) => -p.amountMinor)].sort((a, b) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    expect(absSorted).toEqual([3333n, 3333n, 3334n]);
  });

  it('proportional weights preserve exact sum', () => {
    const total = rub(100n);
    const parts = unwrap(allocateByWeights(total, [1n, 2n, 3n]));
    expect(sumMinors(parts)).toBe(100n);
    // 100*1/6=16 rem4; 100*2/6=33 rem2; 100*3/6=50 rem0 → leftover 100-99=1 → first by rem → index0
    expect(parts.map((p) => p.amountMinor)).toEqual([17n, 33n, 50n]);
  });

  it('handles amounts beyond Number.MAX_SAFE_INTEGER', () => {
    const huge = 9_007_199_254_740_993n; // > MAX_SAFE_INTEGER
    const total = rub(huge);
    const parts = unwrap(allocateMoney(total, 3));
    expect(sumMinors(parts)).toBe(huge);
    // also tax/fx path with large base
    const exclusive = unwrap(
      taxExclusive(total, { numerator: 20n, denominator: 100n }, 'half_up'),
    );
    expect(exclusive.gross.amountMinor).toBe(exclusive.base.amountMinor + exclusive.tax.amountMinor);
    const fx = unwrap(
      convertMoney(total, 'USD', { numerator: 1n, denominator: 100n }, 'down'),
    );
    expect(fx.currencyCode).toBe('USD');
    expect(fx.amountMinor).toBe(huge / 100n);
  });
});

describe('taxExclusive / taxInclusive', () => {
  const vat20 = { numerator: 20n, denominator: 100n } as const;

  it('exclusive add-on', () => {
    const base = rub(10_000n);
    const r = unwrap(taxExclusive(base, vat20, 'half_up'));
    expect(r.tax.amountMinor).toBe(2_000n);
    expect(r.gross.amountMinor).toBe(12_000n);
  });

  it('inclusive extract guarantees gross = base + tax exactly', () => {
    const gross = rub(12_000n);
    const r = unwrap(taxInclusive(gross, vat20, 'half_up'));
    expect(r.base.amountMinor + r.tax.amountMinor).toBe(r.gross.amountMinor);
    expect(r.gross.amountMinor).toBe(12_000n);
    expect(r.base.amountMinor).toBe(10_000n);
    expect(r.tax.amountMinor).toBe(2_000n);
  });

  it('inclusive extract exact equality on awkward amounts', () => {
    // 100.00 gross @ 20%: base = round(10000*100/120)
    const gross = rub(10_000n);
    for (const mode of ['half_up', 'half_even', 'down', 'up'] as const) {
      const r = unwrap(taxInclusive(gross, vat20, mode));
      expect(r.base.amountMinor + r.tax.amountMinor).toBe(10_000n);
    }
  });
});

describe('convertMoney', () => {
  it('converts with explicit rate and destination currency', () => {
    const src = rub(10_000n);
    // 1 RUB minor → 0.011 USD minor-ish: rate 11/1000
    const dst = unwrap(convertMoney(src, 'USD', { numerator: 11n, denominator: 1000n }, 'half_up'));
    expect(dst.currencyCode).toBe('USD');
    expect(dst.amountMinor).toBe(110n); // 10000*11/1000 = 110
  });

  it('still forbids adding different currencies after FX', () => {
    const src = rub(100n);
    const usd = unwrap(convertMoney(src, 'USD', { numerator: 1n, denominator: 1n }, 'down'));
    const add = addMoney(src, usd);
    expect(isOk(add)).toBe(false);
  });

  it('rejects non-positive rate denominator', () => {
    const r = convertMoney(rub(1n), 'USD', { numerator: 1n, denominator: 0n }, 'down');
    expect(isErr(r)).toBe(true);
  });
});
