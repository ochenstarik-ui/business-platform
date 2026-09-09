import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  money,
  unwrap,
  isOk,
  isErr,
  minMoney,
  maxMoney,
  clampMoney,
  type Money,
} from '../src/index';

function rub(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'RUB'));
}

function usd(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'USD'));
}

function eur(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'EUR'));
}

function kzt(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'KZT'));
}

function gbp(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'GBP'));
}

function jpy(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'JPY'));
}

function cny(amountMinor: bigint): Money {
  return unwrap(money(amountMinor, 'CNY'));
}

describe('minMoney / maxMoney / clampMoney (PILOT-6)', () => {
  describe('minMoney', () => {
    describe('basic comparisons', () => {
      it('returns smaller amount when a < b', () => {
        const a = rub(100n);
        const b = rub(200n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns smaller amount when a > b', () => {
        const a = rub(500n);
        const b = rub(250n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(250n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('correctly distinguishes amounts differing by exactly 1 minor unit', () => {
        const a = rub(1000n);
        const b = rub(1001n);
        const res1 = minMoney(a, b);
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value.amountMinor).toBe(1000n);
        }

        const res2 = minMoney(b, a);
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value.amountMinor).toBe(1000n);
        }
      });
    });

    describe('equal amounts (Requirement 4)', () => {
      it('returns equivalent money when amounts are equal positive', () => {
        const a = rub(1000n);
        const b = rub(1000n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(1000n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns equivalent money when amounts are both zero', () => {
        const a = rub(0n);
        const b = rub(0n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(0n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns equivalent money when amounts are equal negative', () => {
        const a = rub(-500n);
        const b = rub(-500n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-500n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });
    });

    describe('negative amounts and zero', () => {
      it('selects more negative amount when comparing two negative amounts', () => {
        const a = rub(-200n);
        const b = rub(-100n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-200n);
        }
      });

      it('selects negative amount over positive amount', () => {
        const a = rub(-100n);
        const b = rub(100n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-100n);
        }
      });

      it('selects negative amount over zero', () => {
        const a = rub(-1n);
        const b = rub(0n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-1n);
        }
      });

      it('selects zero over positive amount', () => {
        const a = rub(0n);
        const b = rub(500n);
        const res = minMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(0n);
        }
      });
    });

    describe('bigint precision beyond 2^53 (Requirement 1 & 5)', () => {
      it('compares amounts exceeding Number.MAX_SAFE_INTEGER with 1 unit difference without precision loss', () => {
        const safeLimit = 9_007_199_254_740_991n;
        const overLimit1 = 9_007_199_254_740_992n;
        const overLimit2 = 9_007_199_254_740_993n;

        const a = rub(overLimit1);
        const b = rub(overLimit2);

        const res1 = minMoney(a, b);
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value.amountMinor).toBe(overLimit1);
        }

        const res2 = minMoney(b, a);
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value.amountMinor).toBe(overLimit1);
        }

        const res3 = minMoney(rub(safeLimit), rub(overLimit1));
        expect(isOk(res3)).toBe(true);
        if (res3.ok) {
          expect(res3.value.amountMinor).toBe(safeLimit);
        }
      });

      it('handles massive 30-digit and 40-digit integers', () => {
        const huge1 = 1000000000000000000000000000000000000001n;
        const huge2 = 1000000000000000000000000000000000000002n;

        const res = minMoney(rub(huge1), rub(huge2));
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(huge1);
        }
      });

      it('handles massive negative integers beyond -2^53', () => {
        const neg1 = -9_007_199_254_740_993n;
        const neg2 = -9_007_199_254_740_992n;

        const res = minMoney(rub(neg1), rub(neg2));
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(neg1);
        }
      });
    });

    describe('currency preservation across supported currencies', () => {
      const currencies: [string, (m: bigint) => Money][] = [
        ['RUB', rub],
        ['USD', usd],
        ['EUR', eur],
        ['KZT', kzt],
        ['GBP', gbp],
        ['JPY', jpy],
        ['CNY', cny],
      ];

      for (const [code, factory] of currencies) {
        it(`preserves currency ${code}`, () => {
          const a = factory(100n);
          const b = factory(200n);
          const res = minMoney(a, b);
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.currencyCode).toBe(code);
            expect(res.value.amountMinor).toBe(100n);
          }
        });
      }
    });

    describe('currency mismatch error handling (Requirement 2)', () => {
      it('returns ValidationError when comparing different currencies without throwing', () => {
        const a = rub(100n);
        const b = usd(100n);

        expect(() => minMoney(a, b)).not.toThrow();

        const res = minMoney(a, b);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects various mismatched currency pairs', () => {
        const pairs: [Money, Money][] = [
          [rub(500n), eur(500n)],
          [kzt(1000n), gbp(1000n)],
          [jpy(200n), cny(200n)],
          [usd(0n), rub(0n)],
        ];

        for (const [x, y] of pairs) {
          const res = minMoney(x, y);
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
          }
        }
      });
    });
  });

  describe('maxMoney', () => {
    describe('basic comparisons', () => {
      it('returns larger amount when a < b', () => {
        const a = rub(100n);
        const b = rub(200n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(200n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns larger amount when a > b', () => {
        const a = rub(500n);
        const b = rub(250n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(500n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('correctly distinguishes amounts differing by exactly 1 minor unit', () => {
        const a = rub(1000n);
        const b = rub(1001n);
        const res1 = maxMoney(a, b);
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value.amountMinor).toBe(1001n);
        }

        const res2 = maxMoney(b, a);
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value.amountMinor).toBe(1001n);
        }
      });
    });

    describe('equal amounts (Requirement 4)', () => {
      it('returns equivalent money when amounts are equal positive', () => {
        const a = rub(1000n);
        const b = rub(1000n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(1000n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns equivalent money when amounts are both zero', () => {
        const a = rub(0n);
        const b = rub(0n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(0n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns equivalent money when amounts are equal negative', () => {
        const a = rub(-500n);
        const b = rub(-500n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-500n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });
    });

    describe('negative amounts and zero', () => {
      it('selects less negative amount when comparing two negative amounts', () => {
        const a = rub(-200n);
        const b = rub(-100n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(-100n);
        }
      });

      it('selects positive amount over negative amount', () => {
        const a = rub(-100n);
        const b = rub(100n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });

      it('selects zero over negative amount', () => {
        const a = rub(-1n);
        const b = rub(0n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(0n);
        }
      });

      it('selects positive amount over zero', () => {
        const a = rub(0n);
        const b = rub(500n);
        const res = maxMoney(a, b);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(500n);
        }
      });
    });

    describe('bigint precision beyond 2^53 (Requirement 1 & 5)', () => {
      it('compares amounts exceeding Number.MAX_SAFE_INTEGER with 1 unit difference without precision loss', () => {
        const safeLimit = 9_007_199_254_740_991n;
        const overLimit1 = 9_007_199_254_740_992n;
        const overLimit2 = 9_007_199_254_740_993n;

        const a = rub(overLimit1);
        const b = rub(overLimit2);

        const res1 = maxMoney(a, b);
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value.amountMinor).toBe(overLimit2);
        }

        const res2 = maxMoney(b, a);
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value.amountMinor).toBe(overLimit2);
        }

        const res3 = maxMoney(rub(safeLimit), rub(overLimit1));
        expect(isOk(res3)).toBe(true);
        if (res3.ok) {
          expect(res3.value.amountMinor).toBe(overLimit1);
        }
      });

      it('handles massive 30-digit and 40-digit integers', () => {
        const huge1 = 1000000000000000000000000000000000000001n;
        const huge2 = 1000000000000000000000000000000000000002n;

        const res = maxMoney(rub(huge1), rub(huge2));
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(huge2);
        }
      });

      it('handles massive negative integers beyond -2^53', () => {
        const neg1 = -9_007_199_254_740_993n;
        const neg2 = -9_007_199_254_740_992n;

        const res = maxMoney(rub(neg1), rub(neg2));
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(neg2);
        }
      });
    });

    describe('currency preservation across supported currencies', () => {
      const currencies: [string, (m: bigint) => Money][] = [
        ['RUB', rub],
        ['USD', usd],
        ['EUR', eur],
        ['KZT', kzt],
        ['GBP', gbp],
        ['JPY', jpy],
        ['CNY', cny],
      ];

      for (const [code, factory] of currencies) {
        it(`preserves currency ${code}`, () => {
          const a = factory(100n);
          const b = factory(200n);
          const res = maxMoney(a, b);
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.currencyCode).toBe(code);
            expect(res.value.amountMinor).toBe(200n);
          }
        });
      }
    });

    describe('currency mismatch error handling (Requirement 2)', () => {
      it('returns ValidationError when comparing different currencies without throwing', () => {
        const a = rub(100n);
        const b = usd(100n);

        expect(() => maxMoney(a, b)).not.toThrow();

        const res = maxMoney(a, b);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects various mismatched currency pairs', () => {
        const pairs: [Money, Money][] = [
          [rub(500n), eur(500n)],
          [kzt(1000n), gbp(1000n)],
          [jpy(200n), cny(200n)],
          [usd(0n), rub(0n)],
        ];

        for (const [x, y] of pairs) {
          const res = maxMoney(x, y);
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
          }
        }
      });
    });
  });

  describe('clampMoney', () => {
    describe('value within range [lo, hi] (inclusive boundaries)', () => {
      it('returns v when strictly inside range', () => {
        const v = rub(150n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(150n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('returns lo when v equals lower boundary (inclusive)', () => {
        const v = rub(100n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });

      it('returns hi when v equals upper boundary (inclusive)', () => {
        const v = rub(200n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(200n);
        }
      });

      it('returns v when lo == hi and v == lo', () => {
        const v = rub(100n);
        const lo = rub(100n);
        const hi = rub(100n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });
    });

    describe('value below range (v < lo)', () => {
      it('clamps to lo when v is strictly below lo', () => {
        const v = rub(50n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('clamps to lo when v is 1 minor unit below lo', () => {
        const v = rub(99n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });

      it('clamps to lo when v is far below lo (e.g. negative)', () => {
        const v = rub(-5000n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });

      it('clamps to lo when lo == hi and v < lo', () => {
        const v = rub(50n);
        const lo = rub(100n);
        const hi = rub(100n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });
    });

    describe('value above range (v > hi)', () => {
      it('clamps to hi when v is strictly above hi', () => {
        const v = rub(350n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(200n);
          expect(res.value.currencyCode).toBe('RUB');
        }
      });

      it('clamps to hi when v is 1 minor unit above hi', () => {
        const v = rub(201n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(200n);
        }
      });

      it('clamps to hi when v is far above hi', () => {
        const v = rub(100_000n);
        const lo = rub(100n);
        const hi = rub(200n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(200n);
        }
      });

      it('clamps to hi when lo == hi and v > hi', () => {
        const v = rub(150n);
        const lo = rub(100n);
        const hi = rub(100n);

        const res = clampMoney(v, lo, hi);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amountMinor).toBe(100n);
        }
      });
    });

    describe('negative and zero spanning ranges', () => {
      it('handles strictly negative ranges [lo=-300, hi=-100]', () => {
        const lo = rub(-300n);
        const hi = rub(-100n);

        // inside
        const rInside = clampMoney(rub(-200n), lo, hi);
        expect(isOk(rInside)).toBe(true);
        if (rInside.ok) expect(rInside.value.amountMinor).toBe(-200n);

        // boundary lo
        const rLo = clampMoney(rub(-300n), lo, hi);
        expect(isOk(rLo)).toBe(true);
        if (rLo.ok) expect(rLo.value.amountMinor).toBe(-300n);

        // boundary hi
        const rHi = clampMoney(rub(-100n), lo, hi);
        expect(isOk(rHi)).toBe(true);
        if (rHi.ok) expect(rHi.value.amountMinor).toBe(-100n);

        // below lo
        const rBelow = clampMoney(rub(-500n), lo, hi);
        expect(isOk(rBelow)).toBe(true);
        if (rBelow.ok) expect(rBelow.value.amountMinor).toBe(-300n);

        // above hi
        const rAbove = clampMoney(rub(-50n), lo, hi);
        expect(isOk(rAbove)).toBe(true);
        if (rAbove.ok) expect(rAbove.value.amountMinor).toBe(-100n);
      });

      it('handles range spanning across zero [lo=-100, hi=100]', () => {
        const lo = rub(-100n);
        const hi = rub(100n);

        const rZero = clampMoney(rub(0n), lo, hi);
        expect(isOk(rZero)).toBe(true);
        if (rZero.ok) expect(rZero.value.amountMinor).toBe(0n);

        const rNeg = clampMoney(rub(-250n), lo, hi);
        expect(isOk(rNeg)).toBe(true);
        if (rNeg.ok) expect(rNeg.value.amountMinor).toBe(-100n);

        const rPos = clampMoney(rub(250n), lo, hi);
        expect(isOk(rPos)).toBe(true);
        if (rPos.ok) expect(rPos.value.amountMinor).toBe(100n);
      });
    });

    describe('invalid range (lo > hi) validation (Requirement 3)', () => {
      it('returns ValidationError when lo > hi without throwing', () => {
        const v = rub(150n);
        const lo = rub(200n);
        const hi = rub(100n);

        expect(() => clampMoney(v, lo, hi)).not.toThrow();

        const res = clampMoney(v, lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects lo > hi differing by exactly 1 minor unit', () => {
        const res = clampMoney(rub(100n), rub(101n), rub(100n));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects lo > hi in negative numbers (e.g. lo=-50, hi=-100)', () => {
        const res = clampMoney(rub(-75n), rub(-50n), rub(-100n));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects lo > hi where lo is positive and hi is negative', () => {
        const res = clampMoney(rub(0n), rub(10n), rub(-10n));
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('rejects lo > hi beyond Number.MAX_SAFE_INTEGER', () => {
        const lo = rub(9_007_199_254_740_994n);
        const hi = rub(9_007_199_254_740_993n);
        const res = clampMoney(rub(9_007_199_254_740_993n), lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('currency mismatch error handling across 3 arguments (Requirement 2)', () => {
      it('returns ValidationError when v currency differs from lo/hi without throwing', () => {
        const v = usd(150n);
        const lo = rub(100n);
        const hi = rub(200n);

        expect(() => clampMoney(v, lo, hi)).not.toThrow();

        const res = clampMoney(v, lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('returns ValidationError when lo currency differs from v/hi without throwing', () => {
        const v = rub(150n);
        const lo = usd(100n);
        const hi = rub(200n);

        expect(() => clampMoney(v, lo, hi)).not.toThrow();

        const res = clampMoney(v, lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('returns ValidationError when hi currency differs from v/lo without throwing', () => {
        const v = rub(150n);
        const lo = rub(100n);
        const hi = usd(200n);

        expect(() => clampMoney(v, lo, hi)).not.toThrow();

        const res = clampMoney(v, lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });

      it('returns ValidationError when all three currencies differ without throwing', () => {
        const v = rub(150n);
        const lo = usd(100n);
        const hi = eur(200n);

        expect(() => clampMoney(v, lo, hi)).not.toThrow();

        const res = clampMoney(v, lo, hi);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('bigint precision beyond 2^53 (Requirement 1 & 5)', () => {
      it('clamps accurately with numbers beyond Number.MAX_SAFE_INTEGER with 1 unit differences', () => {
        const lo = rub(9_007_199_254_740_992n);
        const hi = rub(9_007_199_254_740_995n);

        // inside
        const rInside = clampMoney(rub(9_007_199_254_740_993n), lo, hi);
        expect(isOk(rInside)).toBe(true);
        if (rInside.ok) expect(rInside.value.amountMinor).toBe(9_007_199_254_740_993n);

        // below
        const rBelow = clampMoney(rub(9_007_199_254_740_991n), lo, hi);
        expect(isOk(rBelow)).toBe(true);
        if (rBelow.ok) expect(rBelow.value.amountMinor).toBe(9_007_199_254_740_992n);

        // above
        const rAbove = clampMoney(rub(9_007_199_254_740_996n), lo, hi);
        expect(isOk(rAbove)).toBe(true);
        if (rAbove.ok) expect(rAbove.value.amountMinor).toBe(9_007_199_254_740_995n);
      });

      it('handles massive 35-digit range limits', () => {
        const loVal = 10000000000000000000000000000000000n;
        const hiVal = 20000000000000000000000000000000000n;
        const lo = usd(loVal);
        const hi = usd(hiVal);

        const rInside = clampMoney(usd(15000000000000000000000000000000000n), lo, hi);
        expect(isOk(rInside)).toBe(true);
        if (rInside.ok) expect(rInside.value.amountMinor).toBe(15000000000000000000000000000000000n);

        const rBelow = clampMoney(usd(5000000000000000000000000000000000n), lo, hi);
        expect(isOk(rBelow)).toBe(true);
        if (rBelow.ok) expect(rBelow.value.amountMinor).toBe(loVal);

        const rAbove = clampMoney(usd(30000000000000000000000000000000000n), lo, hi);
        expect(isOk(rAbove)).toBe(true);
        if (rAbove.ok) expect(rAbove.value.amountMinor).toBe(hiVal);
      });
    });

    describe('currency preservation across supported currencies', () => {
      const currencies: [string, (m: bigint) => Money][] = [
        ['RUB', rub],
        ['USD', usd],
        ['EUR', eur],
        ['KZT', kzt],
        ['GBP', gbp],
        ['JPY', jpy],
        ['CNY', cny],
      ];

      for (const [code, factory] of currencies) {
        it(`preserves currency ${code}`, () => {
          const v = factory(150n);
          const lo = factory(100n);
          const hi = factory(200n);
          const res = clampMoney(v, lo, hi);
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.currencyCode).toBe(code);
            expect(res.value.amountMinor).toBe(150n);
          }
        });
      }
    });
  });

  describe('algebraic properties and invariants (mutation testing resilience)', () => {
    it('satisfies commutativity: minMoney(a, b) == minMoney(b, a)', () => {
      const testPairs: [bigint, bigint][] = [
        [100n, 200n],
        [200n, 100n],
        [-50n, 50n],
        [-100n, -200n],
        [0n, 0n],
        [9_007_199_254_740_992n, 9_007_199_254_740_993n],
      ];

      for (const [valA, valB] of testPairs) {
        const a = rub(valA);
        const b = rub(valB);
        const minAB = unwrap(minMoney(a, b));
        const minBA = unwrap(minMoney(b, a));
        expect(minAB.amountMinor).toBe(minBA.amountMinor);
      }
    });

    it('satisfies commutativity: maxMoney(a, b) == maxMoney(b, a)', () => {
      const testPairs: [bigint, bigint][] = [
        [100n, 200n],
        [200n, 100n],
        [-50n, 50n],
        [-100n, -200n],
        [0n, 0n],
        [9_007_199_254_740_992n, 9_007_199_254_740_993n],
      ];

      for (const [valA, valB] of testPairs) {
        const a = rub(valA);
        const b = rub(valB);
        const maxAB = unwrap(maxMoney(a, b));
        const maxBA = unwrap(maxMoney(b, a));
        expect(maxAB.amountMinor).toBe(maxBA.amountMinor);
      }
    });

    it('satisfies ordering: minMoney(a, b) <= maxMoney(a, b)', () => {
      const testPairs: [bigint, bigint][] = [
        [100n, 200n],
        [500n, 100n],
        [-500n, -100n],
        [0n, 100n],
        [-100n, 0n],
        [1000n, 1000n],
        [9_007_199_254_740_993n, 9_007_199_254_740_994n],
      ];

      for (const [valA, valB] of testPairs) {
        const a = rub(valA);
        const b = rub(valB);
        const minVal = unwrap(minMoney(a, b)).amountMinor;
        const maxVal = unwrap(maxMoney(a, b)).amountMinor;
        expect(minVal <= maxVal).toBe(true);
      }
    });

    it('satisfies sum conservation: minMoney(a, b) + maxMoney(a, b) == a + b', () => {
      const testPairs: [bigint, bigint][] = [
        [100n, 200n],
        [500n, 100n],
        [-500n, -100n],
        [-200n, 300n],
        [0n, 0n],
        [9_007_199_254_740_992n, 9_007_199_254_740_993n],
        [123456789012345678901234567890n, 987654321098765432109876543210n],
      ];

      for (const [valA, valB] of testPairs) {
        const a = rub(valA);
        const b = rub(valB);
        const minVal = unwrap(minMoney(a, b)).amountMinor;
        const maxVal = unwrap(maxMoney(a, b)).amountMinor;
        expect(minVal + maxVal).toBe(valA + valB);
      }
    });

    it('satisfies clamp composition: clampMoney(v, lo, hi) == minMoney(maxMoney(v, lo), hi) when lo <= hi', () => {
      const triples: [bigint, bigint, bigint][] = [
        [150n, 100n, 200n],
        [50n, 100n, 200n],
        [250n, 100n, 200n],
        [100n, 100n, 200n],
        [200n, 100n, 200n],
        [-150n, -200n, -100n],
        [-250n, -200n, -100n],
        [-50n, -200n, -100n],
        [0n, -100n, 100n],
        [100n, 100n, 100n],
        [9_007_199_254_740_993n, 9_007_199_254_740_992n, 9_007_199_254_740_995n],
      ];

      for (const [vVal, loVal, hiVal] of triples) {
        const v = rub(vVal);
        const lo = rub(loVal);
        const hi = rub(hiVal);

        const clamped = unwrap(clampMoney(v, lo, hi));
        const composed = unwrap(minMoney(unwrap(maxMoney(v, lo)), hi));
        expect(clamped.amountMinor).toBe(composed.amountMinor);
      }
    });
  });

  describe('property-based randomized testing (200 cases)', () => {
    it('accurately evaluates minMoney, maxMoney, and clampMoney across 200 random cases', () => {
      let seed = 424242;
      function nextRandom(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      for (let i = 0; i < 200; i++) {
        const signA = nextRandom() > 0.4 ? 1n : -1n;
        const signB = nextRandom() > 0.4 ? 1n : -1n;
        const scale = Math.floor(nextRandom() * 4);

        let valA: bigint;
        let valB: bigint;

        if (scale === 0) {
          valA = signA * BigInt(Math.floor(nextRandom() * 1000));
          valB = signB * BigInt(Math.floor(nextRandom() * 1000));
        } else if (scale === 1) {
          valA = signA * BigInt(Math.floor(nextRandom() * 10_000_000));
          valB = signB * BigInt(Math.floor(nextRandom() * 10_000_000));
        } else if (scale === 2) {
          // Beyond MAX_SAFE_INTEGER
          valA = signA * (BigInt(Math.floor(nextRandom() * 100_000_000)) + 9_007_199_254_740_992n);
          valB = signB * (BigInt(Math.floor(nextRandom() * 100_000_000)) + 9_007_199_254_740_992n);
        } else {
          // Massive 25-digit integers
          valA = signA * (BigInt(Math.floor(nextRandom() * 100_000_000)) * 100000000000000000n + BigInt(i));
          valB = signB * (BigInt(Math.floor(nextRandom() * 100_000_000)) * 100000000000000000n + BigInt(i + 1));
        }

        const a = rub(valA);
        const b = rub(valB);

        // minMoney
        const expectedMin = valA < valB ? valA : valB;
        const resMin = minMoney(a, b);
        expect(isOk(resMin), `minMoney failed on iter ${i}`).toBe(true);
        if (resMin.ok) {
          expect(resMin.value.amountMinor).toBe(expectedMin);
          expect(resMin.value.currencyCode).toBe('RUB');
        }

        // maxMoney
        const expectedMax = valA > valB ? valA : valB;
        const resMax = maxMoney(a, b);
        expect(isOk(resMax), `maxMoney failed on iter ${i}`).toBe(true);
        if (resMax.ok) {
          expect(resMax.value.amountMinor).toBe(expectedMax);
          expect(resMax.value.currencyCode).toBe('RUB');
        }

        // clampMoney: define lo and hi such that lo <= hi
        const loVal = expectedMin;
        const hiVal = expectedMax;
        const lo = rub(loVal);
        const hi = rub(hiVal);

        // test with v below lo
        const vBelow = rub(loVal - 100n);
        const resBelow = clampMoney(vBelow, lo, hi);
        expect(isOk(resBelow)).toBe(true);
        if (resBelow.ok) expect(resBelow.value.amountMinor).toBe(loVal);

        // test with v above hi
        const vAbove = rub(hiVal + 100n);
        const resAbove = clampMoney(vAbove, lo, hi);
        expect(isOk(resAbove)).toBe(true);
        if (resAbove.ok) expect(resAbove.value.amountMinor).toBe(hiVal);

        // test with v at boundary
        const resBoundaryLo = clampMoney(lo, lo, hi);
        expect(isOk(resBoundaryLo)).toBe(true);
        if (resBoundaryLo.ok) expect(resBoundaryLo.value.amountMinor).toBe(loVal);

        // test invalid range where lo > hi (swap them if not equal)
        if (loVal < hiVal) {
          const resInvalid = clampMoney(rub(loVal), hi, lo);
          expect(isErr(resInvalid), `clampMoney should return Err when lo > hi on iter ${i}`).toBe(true);
          if (!resInvalid.ok) {
            expect(resInvalid.error).toBeInstanceOf(ValidationError);
          }
        }
      }
    });
  });
});
