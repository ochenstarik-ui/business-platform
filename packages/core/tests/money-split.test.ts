import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  isOk,
  isErr,
  splitMoney,
  type MoneyTransport,
} from '../src/index';

function sumMinors(parts: readonly MoneyTransport[]): bigint {
  return parts.reduce((acc, p) => acc + BigInt(p.amount_minor), 0n);
}

function getErrorReason(error: ValidationError): string | undefined {
  if (typeof error.details?.reason === 'string') {
    return error.details.reason;
  }
  const issues = error.details?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    const first = issues[0] as { reason?: unknown };
    if (typeof first?.reason === 'string') return first.reason;
  }
  if (error.message.includes('invalid_parts')) {
    return 'invalid_parts';
  }
  if (error.message.includes('invalid_money_transport')) {
    return 'invalid_money_transport';
  }
  return error.message;
}

describe('splitMoney specification requirements', () => {
  describe('exact sum invariant and remainder distribution', () => {
    it('splits 100.00 into 3 parts without losing a kopeck (33.34 + 33.33 + 33.33)', () => {
      const total: MoneyTransport = { amount_minor: '10000', currency_code: 'RUB' };
      const res = splitMoney(total, 3);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(3);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['3334', '3333', '3333']);
        expect(sumMinors(res.value)).toBe(10000n);
        expect(res.value.every((p) => p.currency_code === 'RUB')).toBe(true);
      }
    });

    it('allocates remainder larger than 1 to the first (total mod parts) parts', () => {
      // 1004 / 5: base 200, rem 4 -> first 4 parts are 201, 5th is 200
      const total: MoneyTransport = { amount_minor: '1004', currency_code: 'USD' };
      const res = splitMoney(total, 5);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(5);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['201', '201', '201', '201', '200']);
        expect(sumMinors(res.value)).toBe(1004n);
        expect(res.value.every((p) => p.currency_code === 'USD')).toBe(true);
      }
    });

    it('splits evenly when total is divisible by parts without remainder', () => {
      const total: MoneyTransport = { amount_minor: '10000', currency_code: 'EUR' };
      const res = splitMoney(total, 4);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(4);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['2500', '2500', '2500', '2500']);
        expect(sumMinors(res.value)).toBe(10000n);
      }
    });

    it('spread between any two parts never exceeds 1 minor unit', () => {
      const total: MoneyTransport = { amount_minor: '10007', currency_code: 'RUB' };
      const res = splitMoney(total, 6);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(6);
        const minors = res.value.map((p) => BigInt(p.amount_minor));
        const min = minors.reduce((m, v) => (v < m ? v : m), minors[0]!);
        const max = minors.reduce((m, v) => (v > m ? v : m), minors[0]!);
        expect(max - min <= 1n).toBe(true);
        expect(sumMinors(res.value)).toBe(10007n);
      }
    });
  });

  describe('currency preservation', () => {
    it('preserves the currency of the input for every part', () => {
      for (const cur of ['RUB', 'USD', 'EUR', 'KZT', 'GBP', 'JPY']) {
        const total: MoneyTransport = { amount_minor: '999', currency_code: cur };
        const res = splitMoney(total, 3);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.every((p) => p.currency_code === cur)).toBe(true);
        }
      }
    });
  });

  describe('negative amounts', () => {
    it('divides negative amounts symmetrically and preserves exact sum', () => {
      // -100.00 into 3 parts -> -33.34, -33.33, -33.33
      const total: MoneyTransport = { amount_minor: '-10000', currency_code: 'RUB' };
      const res = splitMoney(total, 3);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(3);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['-3334', '-3333', '-3333']);
        expect(sumMinors(res.value)).toBe(-10000n);
        expect(res.value.every((p) => p.currency_code === 'RUB')).toBe(true);
      }
    });

    it('divides negative amounts with remainder larger than 1', () => {
      // -1004 / 5 -> [-201, -201, -201, -201, -200]
      const total: MoneyTransport = { amount_minor: '-1004', currency_code: 'USD' };
      const res = splitMoney(total, 5);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(5);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['-201', '-201', '-201', '-201', '-200']);
        expect(sumMinors(res.value)).toBe(-1004n);
      }
    });

    it('divides negative amounts evenly when remainder is 0', () => {
      const total: MoneyTransport = { amount_minor: '-10000', currency_code: 'EUR' };
      const res = splitMoney(total, 4);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(4);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['-2500', '-2500', '-2500', '-2500']);
        expect(sumMinors(res.value)).toBe(-10000n);
      }
    });
  });

  describe('boundary and special cases', () => {
    it('handles parts = 1 correctly', () => {
      const total: MoneyTransport = { amount_minor: '12345', currency_code: 'RUB' };
      const res = splitMoney(total, 1);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(1);
        expect(res.value[0]?.amount_minor).toBe('12345');
        expect(res.value[0]?.currency_code).toBe('RUB');
      }
    });

    it('handles zero total correctly', () => {
      const total: MoneyTransport = { amount_minor: '0', currency_code: 'RUB' };
      const res = splitMoney(total, 5);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(5);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['0', '0', '0', '0', '0']);
        expect(sumMinors(res.value)).toBe(0n);
      }
    });

    it('allows parts greater than total minor units, resulting in trailing zeroes', () => {
      // positive: 2 minor units into 5 parts -> [1, 1, 0, 0, 0]
      const total: MoneyTransport = { amount_minor: '2', currency_code: 'RUB' };
      const res = splitMoney(total, 5);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(5);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['1', '1', '0', '0', '0']);
        expect(sumMinors(res.value)).toBe(2n);
      }
    });

    it('allows parts greater than total minor units for negative amounts', () => {
      // negative: -2 minor units into 5 parts -> [-1, -1, 0, 0, 0]
      const total: MoneyTransport = { amount_minor: '-2', currency_code: 'RUB' };
      const res = splitMoney(total, 5);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(5);
        expect(res.value.map((p) => p.amount_minor)).toEqual(['-1', '-1', '0', '0', '0']);
        expect(sumMinors(res.value)).toBe(-2n);
      }
    });
  });

  describe('bigint support beyond Number.MAX_SAFE_INTEGER', () => {
    it('accurately splits amounts larger than Number.MAX_SAFE_INTEGER', () => {
      // 9007199254740993 = 3002399751580331 * 3, rem 0
      const total: MoneyTransport = {
        amount_minor: '9007199254740993',
        currency_code: 'RUB',
      };
      const res = splitMoney(total, 3);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(3);
        expect(res.value.map((p) => p.amount_minor)).toEqual([
          '3002399751580331',
          '3002399751580331',
          '3002399751580331',
        ]);
        expect(sumMinors(res.value)).toBe(9007199254740993n);
      }
    });

    it('accurately distributes remainder for amounts beyond Number.MAX_SAFE_INTEGER', () => {
      // 9007199254740994 = 3002399751580331 * 3 + 1
      const total: MoneyTransport = {
        amount_minor: '9007199254740994',
        currency_code: 'RUB',
      };
      const res = splitMoney(total, 3);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(3);
        expect(res.value.map((p) => p.amount_minor)).toEqual([
          '3002399751580332',
          '3002399751580331',
          '3002399751580331',
        ]);
        expect(sumMinors(res.value)).toBe(9007199254740994n);
      }
    });

    it('accurately handles massive 30-digit sums', () => {
      const massive = '123456789012345678901234567890';
      const total: MoneyTransport = {
        amount_minor: massive,
        currency_code: 'USD',
      };
      const res = splitMoney(total, 7);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toHaveLength(7);
        expect(sumMinors(res.value)).toBe(BigInt(massive));
      }
    });
  });

  describe('property test (200 random cases)', () => {
    it('preserves exact sum, spread <= 1, and remainder precedence across 200 random cases', () => {
      let seed = 42;
      function nextRandom(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      const testAmounts: bigint[] = [
        0n,
        1n,
        -1n,
        2n,
        -2n,
        9007199254740991n,
        9007199254740993n,
        -9007199254740993n,
        9007199254740993n * 10n,
        -9007199254740993n * 10n,
        123456789012345678901234567890n,
        -123456789012345678901234567890n,
      ];

      for (let i = 0; i < 200; i++) {
        let amount: bigint;
        if (i < testAmounts.length) {
          amount = testAmounts[i]!;
        } else {
          const sign = nextRandom() > 0.5 ? 1n : -1n;
          const scale = Math.floor(nextRandom() * 4);
          if (scale === 0) {
            amount = sign * BigInt(Math.floor(nextRandom() * 100));
          } else if (scale === 1) {
            amount = sign * BigInt(Math.floor(nextRandom() * 100_000));
          } else if (scale === 2) {
            amount = sign * (BigInt(Math.floor(nextRandom() * 1_000_000)) + 9007199254740993n);
          } else {
            amount = sign * (BigInt(Math.floor(nextRandom() * 1_000_000)) * 10000000000000000000n + 123456789n);
          }
        }

        let parts: number;
        if (i % 10 === 0 && amount !== 0n) {
          const absVal = amount < 0n ? -amount : amount;
          parts = absVal < 50n ? Number(absVal) + 5 : Math.floor(nextRandom() * 50) + 1;
        } else {
          parts = Math.floor(nextRandom() * 50) + 1;
        }

        const currency = i % 2 === 0 ? 'RUB' : 'USD';
        const total: MoneyTransport = {
          amount_minor: amount.toString(),
          currency_code: currency,
        };

        const res = splitMoney(total, parts);
        expect(isOk(res), `Failed for amount=${amount} parts=${parts}`).toBe(true);
        if (res.ok) {
          expect(res.value).toHaveLength(parts);

          // Invariant 1: Sum of parts strictly equals total amount
          expect(sumMinors(res.value)).toBe(amount);

          // Invariant 2: Spread between any two parts <= 1 minor unit
          const minors = res.value.map((p) => BigInt(p.amount_minor));
          let minVal = minors[0]!;
          let maxVal = minors[0]!;
          for (const m of minors) {
            if (m < minVal) minVal = m;
            if (m > maxVal) maxVal = m;
          }
          expect(maxVal - minVal <= 1n).toBe(true);

          // Invariant 3: Larger remainder units go to first (abs(amount) mod parts) parts
          const bigParts = BigInt(parts);
          const absAmount = amount < 0n ? -amount : amount;
          const remainder = absAmount % bigParts;
          const baseQuotient = absAmount / bigParts;

          for (let idx = 0; idx < parts; idx++) {
            const expectedAbs = BigInt(idx) < remainder ? baseQuotient + 1n : baseQuotient;
            const actualAbs = minors[idx]! < 0n ? -minors[idx]! : minors[idx]!;
            expect(actualAbs).toBe(expectedAbs);

            if (expectedAbs > 0n) {
              if (amount < 0n) {
                expect(minors[idx]! < 0n).toBe(true);
              } else {
                expect(minors[idx]! > 0n).toBe(true);
              }
            } else {
              expect(minors[idx]!).toBe(0n);
            }
          }

          // Invariant 4: Currency matches
          expect(res.value.every((p) => p.currency_code === currency)).toBe(true);
        }
      }
    });
  });

  describe('error handling and validation', () => {
    const validTotal: MoneyTransport = { amount_minor: '1000', currency_code: 'RUB' };

    it('rejects non-positive parts (parts <= 0) with invalid_parts', () => {
      for (const p of [0, -1, -50]) {
        const res = splitMoney(validTotal, p);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(getErrorReason(res.error)).toBe('invalid_parts');
        }
      }
    });

    it('rejects non-integer parts with invalid_parts', () => {
      for (const p of [1.5, 0.1, 2.99, NaN, Infinity, -Infinity]) {
        const res = splitMoney(validTotal, p);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(getErrorReason(res.error)).toBe('invalid_parts');
        }
      }
    });

    it('rejects invalid currency code in total', () => {
      const badCurrency: MoneyTransport = { amount_minor: '1000', currency_code: 'INVALID' };
      const res = splitMoney(badCurrency, 3);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects malformed amount_minor in total', () => {
      const nonInt: MoneyTransport = { amount_minor: '12.34', currency_code: 'RUB' };
      expect(isErr(splitMoney(nonInt, 3))).toBe(true);

      const nonNum: MoneyTransport = { amount_minor: 'hello', currency_code: 'RUB' };
      expect(isErr(splitMoney(nonNum, 3))).toBe(true);
    });

    it('rejects parts exceeding upper boundary or non-safe-integer without throwing', () => {
      const boundaryCases = [
        1_000_001,
        2_000_000,
        2 ** 31,
        Number.MAX_SAFE_INTEGER + 1,
        Number.MAX_SAFE_INTEGER + 2,
        1e20,
      ];

      for (const p of boundaryCases) {
        expect(() => splitMoney(validTotal, p)).not.toThrow();
        const res = splitMoney(validTotal, p);
        expect(isErr(res), `Expected parts=${p} to return Err Result`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(getErrorReason(res.error)).toBe('invalid_parts');
        }
      }
    });

    it('rejects invalid total (null, non-object, array) with invalid_money_transport without throwing', () => {
      const invalidTotals = [
        null,
        undefined,
        'not-an-object',
        123,
        true,
        Symbol('invalid'),
        [],
        [{ amount_minor: '1000', currency_code: 'RUB' }],
      ];

      for (const invalidTotal of invalidTotals) {
        expect(() => splitMoney(invalidTotal as unknown as MoneyTransport, 3)).not.toThrow();
        const res = splitMoney(invalidTotal as unknown as MoneyTransport, 3);
        expect(isErr(res), `Expected invalid total (${String(invalidTotal)}) to return Err Result`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(getErrorReason(res.error)).toBe('invalid_money_transport');
        }
      }
    });
  });
});
