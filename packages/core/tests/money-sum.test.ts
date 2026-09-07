import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  isOk,
  isErr,
  sumMoney,
  type MoneyTransport,
} from '../src/index';

function getErrorReason(error: ValidationError): string | undefined {
  if (typeof error.details?.reason === 'string') {
    return error.details.reason;
  }
  const issues = error.details?.issues;
  if (Array.isArray(issues) && issues.length > 0) {
    const first = issues[0] as { reason?: unknown };
    if (typeof first?.reason === 'string') return first.reason;
  }
  if (error.message.includes('currency_mismatch')) {
    return 'currency_mismatch';
  }
  if (error.message.includes('empty_list')) {
    return 'empty_list';
  }
  if (error.message.includes('invalid_money_transport')) {
    return 'invalid_money_transport';
  }
  return error.message;
}

describe('sumMoney specification requirements', () => {
  describe('basic summation and exactness', () => {
    it('returns the same amount for a single item list', () => {
      const items: MoneyTransport[] = [{ amount_minor: '1000', currency_code: 'RUB' }];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('1000');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('returns zero for a single zero item', () => {
      const items: MoneyTransport[] = [{ amount_minor: '0', currency_code: 'USD' }];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('0');
        expect(res.value.currency_code).toBe('USD');
      }
    });

    it('correctly sums multiple positive items without precision loss', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '10000', currency_code: 'RUB' }, // 100.00
        { amount_minor: '20050', currency_code: 'RUB' }, // 200.50
        { amount_minor: '25', currency_code: 'RUB' },    // 0.25
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('30075');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('handles zeroes mixed with positive numbers', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '0', currency_code: 'EUR' },
        { amount_minor: '500', currency_code: 'EUR' },
        { amount_minor: '0', currency_code: 'EUR' },
        { amount_minor: '250', currency_code: 'EUR' },
        { amount_minor: '0', currency_code: 'EUR' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('750');
        expect(res.value.currency_code).toBe('EUR');
      }
    });

    it('sums a list of multiple zero items to zero', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '0', currency_code: 'GBP' },
        { amount_minor: '0', currency_code: 'GBP' },
        { amount_minor: '0', currency_code: 'GBP' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('0');
        expect(res.value.currency_code).toBe('GBP');
      }
    });
  });

  describe('negative amounts and sign handling', () => {
    it('handles single negative item', () => {
      const items: MoneyTransport[] = [{ amount_minor: '-500', currency_code: 'EUR' }];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('-500');
        expect(res.value.currency_code).toBe('EUR');
      }
    });

    it('correctly handles mixed positive and negative items resulting in positive sum', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '1000', currency_code: 'USD' },
        { amount_minor: '-400', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('600');
        expect(res.value.currency_code).toBe('USD');
      }
    });

    it('correctly handles mixed positive and negative items resulting in negative sum', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '400', currency_code: 'USD' },
        { amount_minor: '-1000', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('-600');
        expect(res.value.currency_code).toBe('USD');
      }
    });

    it('correctly sums all negative items', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '-500', currency_code: 'RUB' },
        { amount_minor: '-250', currency_code: 'RUB' },
        { amount_minor: '-100', currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('-850');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('handles exact cancellation to zero', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '1000', currency_code: 'RUB' },
        { amount_minor: '-1000', currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('0');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('handles alternating positive and negative items cancelling out', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '-100', currency_code: 'KZT' },
        { amount_minor: '50', currency_code: 'KZT' },
        { amount_minor: '-200', currency_code: 'KZT' },
        { amount_minor: '300', currency_code: 'KZT' },
        { amount_minor: '-50', currency_code: 'KZT' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('0');
        expect(res.value.currency_code).toBe('KZT');
      }
    });
  });

  describe('bigint precision beyond Number.MAX_SAFE_INTEGER', () => {
    it('correctly sums amounts exceeding Number.MAX_SAFE_INTEGER', () => {
      // 9007199254740992 + 1 = 9007199254740993
      const items: MoneyTransport[] = [
        { amount_minor: '9007199254740992', currency_code: 'RUB' },
        { amount_minor: '1', currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('9007199254740993');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('correctly sums two numbers larger than Number.MAX_SAFE_INTEGER', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '9007199254740993', currency_code: 'USD' },
        { amount_minor: '9007199254740993', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('18014398509481986');
      }
    });

    it('handles negative amounts beyond Number.MIN_SAFE_INTEGER', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '-9007199254740992', currency_code: 'EUR' },
        { amount_minor: '-1', currency_code: 'EUR' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('-9007199254740993');
      }
    });

    it('correctly sums massive 30-digit and 40-digit numbers', () => {
      const a = '1234567890123456789012345678901234567890';
      const b = '9876543210987654321098765432109876543210';
      const expected = (BigInt(a) + BigInt(b)).toString();
      const items: MoneyTransport[] = [
        { amount_minor: a, currency_code: 'USD' },
        { amount_minor: b, currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe(expected);
      }
    });

    it('handles massive cancellation beyond safe integer limits', () => {
      const huge = '1000000000000000000000000000000000000000';
      const negHuge = '-1000000000000000000000000000000000000000';
      const items: MoneyTransport[] = [
        { amount_minor: huge, currency_code: 'RUB' },
        { amount_minor: negHuge, currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('0');
      }
    });
  });

  describe('currency preservation across supported currencies', () => {
    const currencies = ['RUB', 'USD', 'EUR', 'KZT', 'GBP', 'JPY', 'CNY'];
    for (const cur of currencies) {
      it(`preserves currency ${cur} in output`, () => {
        const items: MoneyTransport[] = [
          { amount_minor: '100', currency_code: cur },
          { amount_minor: '200', currency_code: cur },
        ];
        const res = sumMoney(items);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.currency_code).toBe(cur);
          expect(res.value.amount_minor).toBe('300');
        }
      });
    }
  });

  describe('property-based testing (200 random lists)', () => {
    it('sums N random items with identical currency exactly matching BigInt sum', () => {
      let seed = 12345;
      function nextRandom(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      for (let i = 0; i < 200; i++) {
        const count = Math.floor(nextRandom() * 30) + 1; // 1 to 30 items
        const currency = i % 2 === 0 ? 'RUB' : 'USD';
        const items: MoneyTransport[] = [];
        let expectedSum = 0n;

        for (let j = 0; j < count; j++) {
          const sign = nextRandom() > 0.4 ? 1n : -1n;
          const scale = Math.floor(nextRandom() * 4);
          let amount: bigint;
          if (scale === 0) {
            amount = sign * BigInt(Math.floor(nextRandom() * 1000));
          } else if (scale === 1) {
            amount = sign * BigInt(Math.floor(nextRandom() * 10_000_000));
          } else if (scale === 2) {
            // Over MAX_SAFE_INTEGER
            amount = sign * (BigInt(Math.floor(nextRandom() * 100_000_000)) + 9007199254740992n);
          } else {
            // Massive 25-digit number
            amount = sign * (BigInt(Math.floor(nextRandom() * 100_000_000)) * 100000000000000000n + 123456789n);
          }

          items.push({
            amount_minor: amount.toString(),
            currency_code: currency,
          });
          expectedSum += amount;
        }

        const res = sumMoney(items);
        expect(isOk(res), `Failed for iteration ${i} with count ${count}`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(expectedSum.toString());
          expect(res.value.currency_code).toBe(currency);
        }
      }
    });
  });

  describe('validation: single currency enforcement (currency_mismatch)', () => {
    it('rejects list with two different currencies', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'RUB' },
        { amount_minor: '200', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(getErrorReason(res.error)).toBe('currency_mismatch');
      }
    });

    it('rejects list where first two items match but third differs', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'EUR' },
        { amount_minor: '200', currency_code: 'EUR' },
        { amount_minor: '300', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(getErrorReason(res.error)).toBe('currency_mismatch');
      }
    });

    it('rejects list where middle item differs', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'GBP' },
        { amount_minor: '200', currency_code: 'EUR' },
        { amount_minor: '300', currency_code: 'GBP' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(getErrorReason(res.error)).toBe('currency_mismatch');
      }
    });

    it('rejects list where all items have distinct currencies', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'RUB' },
        { amount_minor: '100', currency_code: 'USD' },
        { amount_minor: '100', currency_code: 'EUR' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(getErrorReason(res.error)).toBe('currency_mismatch');
      }
    });
  });

  describe('validation: empty list (empty_list)', () => {
    it('rejects empty array with empty_list error', () => {
      const items: MoneyTransport[] = [];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(getErrorReason(res.error)).toBe('empty_list');
      }
    });
  });

  describe('validation: invalid transport in elements (fromTransport propagation)', () => {
    it('rejects invalid currency code in element', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'RUB' },
        { amount_minor: '200', currency_code: 'INVALID' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects lowercase currency code in element', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '100', currency_code: 'rub' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects float / decimal string in amount_minor', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '10.5', currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects scientific notation string in amount_minor', () => {
      const items: MoneyTransport[] = [
        { amount_minor: '1e5', currency_code: 'USD' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects non-numeric string in amount_minor', () => {
      const items: MoneyTransport[] = [
        { amount_minor: 'not-a-number', currency_code: 'RUB' },
      ];
      const res = sumMoney(items);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects malformed elements without throwing unhandled exceptions', () => {
      const invalidElements = [
        null,
        undefined,
        'string-instead-of-object',
        123,
        true,
        {},
        { amount_minor: '100' },
        { currency_code: 'RUB' },
      ];

      for (const invalid of invalidElements) {
        expect(() => sumMoney([invalid as unknown as MoneyTransport])).not.toThrow();
        const res = sumMoney([invalid as unknown as MoneyTransport]);
        expect(isErr(res), `Expected invalid element (${String(invalid)}) to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('validation: non-array input boundary handling', () => {
    it('handles non-array inputs safely without throwing', () => {
      const nonArrays = [
        null,
        undefined,
        'not-an-array',
        123,
        {},
      ];

      for (const val of nonArrays) {
        expect(() => sumMoney(val as unknown as readonly MoneyTransport[])).not.toThrow();
        const res = sumMoney(val as unknown as readonly MoneyTransport[]);
        expect(isErr(res), `Expected non-array input (${String(val)}) to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });
});
