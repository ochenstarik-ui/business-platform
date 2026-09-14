import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  isOk,
  isErr,
  parseMoney,
  formatMoney,
  parseCurrencyCode,
  type MoneyTransport,
} from '../src/index';

describe('parseMoney specification requirements (PILOT-5)', () => {
  describe('exactness and precision beyond float limit (2^53, no float math)', () => {
    it('parses standard decimal amounts for 2-decimal currency (USD, RUB, EUR)', () => {
      const cases: Array<{ input: string; currency: string; expected: string }> = [
        { input: '10.00', currency: 'USD', expected: '1000' },
        { input: '10.50', currency: 'USD', expected: '1050' },
        { input: '10.5', currency: 'USD', expected: '1050' },
        { input: '0.05', currency: 'USD', expected: '5' },
        { input: '0.50', currency: 'USD', expected: '50' },
        { input: '0.01', currency: 'USD', expected: '1' },
        { input: '100', currency: 'USD', expected: '10000' },
        { input: '0', currency: 'USD', expected: '0' },
        { input: '0.00', currency: 'USD', expected: '0' },
        { input: '123.45', currency: 'RUB', expected: '12345' },
        { input: '999.99', currency: 'EUR', expected: '99999' },
      ];

      for (const tc of cases) {
        const res = parseMoney(tc.input, tc.currency);
        expect(isOk(res), `Expected "${tc.input}" ${tc.currency} to parse successfully`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(tc.expected);
          expect(res.value.currency_code).toBe(tc.currency);
        }
      }
    });

    it('parses amounts larger than Number.MAX_SAFE_INTEGER without losing cents precision', () => {
      // 9007199254740992.55 USD -> 900719925474099255 minor units
      // In double float math: parseFloat("9007199254740992.55") * 100 = 900719925474099200 (loses the 55 cents)
      const input = '9007199254740992.55';
      const res = parseMoney(input, 'USD');

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('900719925474099255');
        expect(res.value.currency_code).toBe('USD');
        // Explicitly assert that float precision was not lost
        expect(res.value.amount_minor).not.toBe('900719925474099200');
      }
    });

    it('parses another large amount near 2^53 boundary', () => {
      // 9007199254740991.01 USD -> 900719925474099101
      const input = '9007199254740991.01';
      const res = parseMoney(input, 'USD');

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('900719925474099101');
      }
    });

    it('parses massive 26+ digit amounts without float conversion or scientific notation', () => {
      // 123456789012345678901234.56 RUB -> 12345678901234567890123456 minor units
      const input = '123456789012345678901234.56';
      const res = parseMoney(input, 'RUB');

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('12345678901234567890123456');
        expect(res.value.currency_code).toBe('RUB');
      }
    });

    it('parses large 30-digit integer amount for 0-decimal currency (JPY)', () => {
      const input = '999999999999999999999999999999';
      const res = parseMoney(input, 'JPY');

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.amount_minor).toBe('999999999999999999999999999999');
        expect(res.value.currency_code).toBe('JPY');
      }
    });

    it('property test: exact parsing across 50 pseudo-random large bigint values', () => {
      for (let i = 0; i < 50; i++) {
        // Generate integer part with up to 25 digits
        const intStr = String(BigInt(Math.floor(Math.random() * 1_000_000_000)) + 10n ** 20n);
        const cents = Math.floor(Math.random() * 100);
        const centsStr = cents.toString().padStart(2, '0');
        const input = `${intStr}.${centsStr}`;
        const expectedMinor = `${intStr}${centsStr}`;

        const res = parseMoney(input, 'USD');
        expect(isOk(res), `Failed on property test input ${input}`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(expectedMinor);
          expect(res.value.currency_code).toBe('USD');
        }
      }
    });
  });

  describe('currency decimal places and scale logic (table matching money-format.ts)', () => {
    it('handles 2-decimal currencies (RUB, USD, EUR, GBP) and rejects excess decimals', () => {
      const currencies = ['RUB', 'USD', 'EUR', 'GBP'];

      for (const cur of currencies) {
        // Valid 2 decimals
        const okRes = parseMoney('15.55', cur);
        expect(isOk(okRes)).toBe(true);
        if (okRes.ok) {
          expect(okRes.value.amount_minor).toBe('1555');
          expect(okRes.value.currency_code).toBe(cur);
        }

        // Excess decimals: 3 digits when scale is 2 -> ValidationError
        const errRes = parseMoney('15.555', cur);
        expect(isErr(errRes), `Expected 15.555 with ${cur} to return ValidationError`).toBe(true);
        if (!errRes.ok) {
          expect(errRes.error).toBeInstanceOf(ValidationError);
        }

        // 4 decimals
        const err4 = parseMoney('0.1234', cur);
        expect(isErr(err4)).toBe(true);
        if (!err4.ok) {
          expect(err4.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('handles 0-decimal currencies (JPY, KRW, CLP) and rejects any fractional part', () => {
      const zeroDecimalCurrencies = ['JPY', 'KRW', 'CLP'];

      for (const cur of zeroDecimalCurrencies) {
        // Valid integers
        const okRes = parseMoney('1500', cur);
        expect(isOk(okRes), `Expected 1500 with ${cur} to succeed`).toBe(true);
        if (okRes.ok) {
          expect(okRes.value.amount_minor).toBe('1500');
          expect(okRes.value.currency_code).toBe(cur);
        }

        const zeroRes = parseMoney('0', cur);
        expect(isOk(zeroRes)).toBe(true);
        if (zeroRes.ok) {
          expect(zeroRes.value.amount_minor).toBe('0');
        }

        // Fractional part not allowed for 0-decimal currencies -> ValidationError
        const errRes = parseMoney('1500.5', cur);
        expect(isErr(errRes), `Expected 1500.5 with ${cur} to return ValidationError`).toBe(true);
        if (!errRes.ok) {
          expect(errRes.error).toBeInstanceOf(ValidationError);
        }

        const errZeroDot = parseMoney('1500.0', cur);
        expect(isErr(errZeroDot), `Expected 1500.0 with ${cur} to return ValidationError`).toBe(true);
        if (!errZeroDot.ok) {
          expect(errZeroDot.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('handles 3-decimal currencies (BHD, KWD, OMR) and rejects excess decimals', () => {
      const threeDecimalCurrencies = ['BHD', 'KWD', 'OMR'];

      for (const cur of threeDecimalCurrencies) {
        // Exactly 3 decimals
        const res3 = parseMoney('1.234', cur);
        expect(isOk(res3)).toBe(true);
        if (res3.ok) {
          expect(res3.value.amount_minor).toBe('1234');
          expect(res3.value.currency_code).toBe(cur);
        }

        // Small fraction
        const resSmall = parseMoney('0.005', cur);
        expect(isOk(resSmall)).toBe(true);
        if (resSmall.ok) {
          expect(resSmall.value.amount_minor).toBe('5');
        }

        // 1 decimal padded to 3
        const res1 = parseMoney('1.2', cur);
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value.amount_minor).toBe('1200');
        }

        // 2 decimals padded to 3
        const res2 = parseMoney('1.23', cur);
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value.amount_minor).toBe('1230');
        }

        // Integer padded to 3
        const resInt = parseMoney('1', cur);
        expect(isOk(resInt)).toBe(true);
        if (resInt.ok) {
          expect(resInt.value.amount_minor).toBe('1000');
        }

        // Excess decimals: 4 digits when scale is 3 -> ValidationError
        const errRes = parseMoney('1.2345', cur);
        expect(isErr(errRes), `Expected 1.2345 with ${cur} to return ValidationError`).toBe(true);
        if (!errRes.ok) {
          expect(errRes.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('formatting nuances (dot separator, negative amounts, trimming, group separators)', () => {
    it('trims leading and trailing whitespace properly', () => {
      const cases = [
        { input: '   100.50   ', cur: 'USD', expected: '10050' },
        { input: '\t 25.00 \n', cur: 'EUR', expected: '2500' },
        { input: '   500   ', cur: 'JPY', expected: '500' },
        { input: ' \r\n -42.00 \t ', cur: 'RUB', expected: '-4200' },
      ];

      for (const tc of cases) {
        const res = parseMoney(tc.input, tc.cur);
        expect(isOk(res), `Failed on whitespace trim test: "${tc.input}"`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(tc.expected);
        }
      }
    });

    it('parses negative amounts correctly with leading minus', () => {
      const cases = [
        { input: '-100.50', cur: 'USD', expected: '-10050' },
        { input: '-0.05', cur: 'USD', expected: '-5' },
        { input: '-0.50', cur: 'USD', expected: '-50' },
        { input: '-1', cur: 'USD', expected: '-100' },
        { input: '-500', cur: 'JPY', expected: '-500' },
        { input: '-1.234', cur: 'BHD', expected: '-1234' },
      ];

      for (const tc of cases) {
        const res = parseMoney(tc.input, tc.cur);
        expect(isOk(res), `Expected "${tc.input}" to parse successfully`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(tc.expected);
          expect(res.value.currency_code).toBe(tc.cur);
        }
      }
    });

    it('normalizes negative zero to positive zero ("0")', () => {
      const zeroCases = ['-0', '-0.00', '-0.0', '0.00', '0'];

      for (const z of zeroCases) {
        const res = parseMoney(z, 'USD');
        expect(isOk(res), `Expected "${z}" to parse to 0`).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe('0');
        }
      }
    });

    it('parses numbers with leading zeros correctly', () => {
      const cases = [
        { input: '05.50', cur: 'USD', expected: '550' },
        { input: '007', cur: 'JPY', expected: '7' },
        { input: '-05.50', cur: 'USD', expected: '-550' },
        { input: '-00.05', cur: 'USD', expected: '-5' },
        { input: '000.00', cur: 'USD', expected: '0' },
      ];

      for (const tc of cases) {
        const res = parseMoney(tc.input, tc.cur);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.amount_minor).toBe(tc.expected);
        }
      }
    });

    it('rejects comma as decimal separator since dot is required', () => {
      // Decimal separator must be dot '.'. Comma "100,50" is not a valid dot-separated decimal.
      const res = parseMoney('100,50', 'USD');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('safely handles group separators without producing garbage data', () => {
      // Group separators can be unsupported (ValidationError) or supported (exact minor units).
      // They must NEVER produce garbage like truncated digits '1' or '50'.
      const res = parseMoney('1,000.50', 'USD');
      if (res.ok) {
        expect(res.value.amount_minor).toBe('100050');
      } else {
        expect(res.error).toBeInstanceOf(ValidationError);
      }

      const resSpace = parseMoney('1 000.50', 'USD');
      if (resSpace.ok) {
        expect(resSpace.value.amount_minor).toBe('100050');
      } else {
        expect(resSpace.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('validation and error handling (never throws, returns ValidationError)', () => {
    it('returns ValidationError for empty or whitespace-only strings', () => {
      const blanks = ['', ' ', '   ', '\t', '\n', '\r\n'];

      for (const b of blanks) {
        expect(() => parseMoney(b, 'USD')).not.toThrow();
        const res = parseMoney(b, 'USD');
        expect(isErr(res), `Expected blank string "${b}" to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for malformed numeric strings', () => {
      const malformed = [
        'abc',
        '123a',
        'a123',
        '.',
        '-.',
        '..',
        '--5',
        '- 5',
        '+100',
        '-+100',
        '12.34.56',
        '12..34',
        '1e5',
        '1.5e3',
        '0x10',
        '0b10',
        '0o10',
        'NaN',
        'Infinity',
        '-Infinity',
        '10.-5',
        '-10.-5',
        '-',
        '$-100',
        '100$',
      ];

      for (const input of malformed) {
        expect(() => parseMoney(input, 'USD')).not.toThrow();
        const res = parseMoney(input, 'USD');
        expect(isErr(res), `Expected malformed input "${input}" to return ValidationError`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for invalid or unknown currency codes', () => {
      const invalidCurrencies = [
        '',
        '   ',
        'INVALID',
        'UNKNOWN',
        'XXX',
        'usd', // lowercase not allowed
        'US',  // length 2
        'USDD', // length 4
        '123',
        'U$D',
        'ZZZ',
      ];

      for (const cur of invalidCurrencies) {
        expect(() => parseMoney('100.00', cur)).not.toThrow();
        const res = parseMoney('100.00', cur);
        expect(isErr(res), `Expected invalid currency "${cur}" to return ValidationError`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for non-string runtime inputs without throwing', () => {
      const invalidInputs: unknown[] = [
        null,
        undefined,
        12345,
        {},
        [],
        true,
      ];

      for (const input of invalidInputs) {
        expect(() => parseMoney(input as unknown as string, 'USD')).not.toThrow();
        const resInput = parseMoney(input as unknown as string, 'USD');
        expect(isErr(resInput)).toBe(true);
        if (!resInput.ok) {
          expect(resInput.error).toBeInstanceOf(ValidationError);
        }

        expect(() => parseMoney('100.00', input as unknown as string)).not.toThrow();
        const resCur = parseMoney('100.00', input as unknown as string);
        expect(isErr(resCur)).toBe(true);
        if (!resCur.ok) {
          expect(resCur.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('round-trip compatibility with formatMoney(en-US, code)', () => {
    it('round-trips correctly for RUB amounts', () => {
      const testCases: MoneyTransport[] = [
        { amount_minor: '0', currency_code: 'RUB' },
        { amount_minor: '1', currency_code: 'RUB' },
        { amount_minor: '50', currency_code: 'RUB' },
        { amount_minor: '100', currency_code: 'RUB' },
        { amount_minor: '12345', currency_code: 'RUB' },
        { amount_minor: '-12345', currency_code: 'RUB' },
        { amount_minor: '-5', currency_code: 'RUB' },
        { amount_minor: '99999', currency_code: 'RUB' },
      ];

      for (const original of testCases) {
        const formatted = formatMoney(original, { locale: 'en-US', currencyDisplay: 'code' });
        expect(isOk(formatted), `formatMoney failed for ${original.amount_minor} ${original.currency_code}`).toBe(true);
        if (formatted.ok) {
          const parsed = parseMoney(formatted.value, original.currency_code);
          expect(isOk(parsed), `parseMoney failed to round-trip "${formatted.value}"`).toBe(true);
          if (parsed.ok) {
            expect(parsed.value.amount_minor).toBe(original.amount_minor);
            expect(parsed.value.currency_code).toBe(original.currency_code);
          }
        }
      }
    });

    it('round-trips correctly for USD amounts', () => {
      const testCases: MoneyTransport[] = [
        { amount_minor: '0', currency_code: 'USD' },
        { amount_minor: '1', currency_code: 'USD' },
        { amount_minor: '99', currency_code: 'USD' },
        { amount_minor: '10000', currency_code: 'USD' },
        { amount_minor: '25050', currency_code: 'USD' },
        { amount_minor: '-25050', currency_code: 'USD' },
        { amount_minor: '-1', currency_code: 'USD' },
      ];

      for (const original of testCases) {
        const formatted = formatMoney(original, { locale: 'en-US', currencyDisplay: 'code' });
        expect(isOk(formatted), `formatMoney failed for ${original.amount_minor} ${original.currency_code}`).toBe(true);
        if (formatted.ok) {
          const parsed = parseMoney(formatted.value, original.currency_code);
          expect(isOk(parsed), `parseMoney failed to round-trip "${formatted.value}"`).toBe(true);
          if (parsed.ok) {
            expect(parsed.value.amount_minor).toBe(original.amount_minor);
            expect(parsed.value.currency_code).toBe(original.currency_code);
          }
        }
      }
    });

    it('round-trips correctly for JPY amounts (0-decimals)', () => {
      const testCases: MoneyTransport[] = [
        { amount_minor: '0', currency_code: 'JPY' },
        { amount_minor: '1', currency_code: 'JPY' },
        { amount_minor: '50', currency_code: 'JPY' },
        { amount_minor: '500', currency_code: 'JPY' },
        { amount_minor: '999', currency_code: 'JPY' },
        { amount_minor: '-500', currency_code: 'JPY' },
        { amount_minor: '-1', currency_code: 'JPY' },
      ];

      for (const original of testCases) {
        const formatted = formatMoney(original, { locale: 'en-US', currencyDisplay: 'code' });
        expect(isOk(formatted), `formatMoney failed for ${original.amount_minor} ${original.currency_code}`).toBe(true);
        if (formatted.ok) {
          const parsed = parseMoney(formatted.value, original.currency_code);
          expect(isOk(parsed), `parseMoney failed to round-trip "${formatted.value}"`).toBe(true);
          if (parsed.ok) {
            expect(parsed.value.amount_minor).toBe(original.amount_minor);
            expect(parsed.value.currency_code).toBe(original.currency_code);
          }
        }
      }
    });

    it('round-trips correctly for EUR and GBP', () => {
      const testCases: MoneyTransport[] = [
        { amount_minor: '4250', currency_code: 'EUR' },
        { amount_minor: '9900', currency_code: 'GBP' },
        { amount_minor: '-1525', currency_code: 'EUR' },
      ];

      for (const original of testCases) {
        const formatted = formatMoney(original, { locale: 'en-US', currencyDisplay: 'code' });
        expect(isOk(formatted)).toBe(true);
        if (formatted.ok) {
          const parsed = parseMoney(formatted.value, original.currency_code);
          expect(isOk(parsed), `parseMoney failed to round-trip "${formatted.value}"`).toBe(true);
          if (parsed.ok) {
            expect(parsed.value.amount_minor).toBe(original.amount_minor);
            expect(parsed.value.currency_code).toBe(original.currency_code);
          }
        }
      }
    });

    it('returns ValidationError if formatted string contains a conflicting currency code', () => {
      // Formatted as EUR, but passed with expected currency USD
      const eur: MoneyTransport = { amount_minor: '10000', currency_code: 'EUR' };
      const formatted = formatMoney(eur, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(formatted)).toBe(true);
      if (formatted.ok) {
        const res = parseMoney(formatted.value, 'USD');
        expect(isErr(res), `Expected conflicting currency to return ValidationError`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });
});


describe('parseCurrencyCode (FND-CORE-11)', () => {
  it('accepts ISO-4217 alphabetic codes (exactly 3 uppercase A-Z)', () => {
    expect(parseCurrencyCode('USD')).toEqual({ ok: true, value: 'USD' });
    expect(parseCurrencyCode('RUB')).toEqual({ ok: true, value: 'RUB' });
    expect(parseCurrencyCode('EUR')).toEqual({ ok: true, value: 'EUR' });
    expect(parseCurrencyCode('JPY')).toEqual({ ok: true, value: 'JPY' });
  });

  it('rejects empty, whitespace, wrong case, non-Latin, too long, and short codes', () => {
    const cases: Array<{ input: string; note: string }> = [
      { input: '', note: 'empty' },
      { input: '   ', note: 'whitespace' },
      { input: 'usd', note: 'lowercase' },
      { input: 'Usd', note: 'mixed case' },
      { input: 'US', note: 'too short' },
      { input: 'USDD', note: 'too long' },
      { input: 'РУБ', note: 'non-Latin' },
      { input: 'US1', note: 'digit' },
      { input: 'US$', note: 'symbol' },
    ];
    for (const tc of cases) {
      const r = parseCurrencyCode(tc.input);
      expect(isErr(r), tc.note).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details?.field).toBe('currency_code');
        expect(r.error.details?.reason).toBe('invalid_iso4217');
      }
    }
  });

  it('rejects __proto__ string from JSON.parse (untrusted input)', () => {
    const payload = JSON.parse('{"code":"__proto__"}') as { code: string };
    const r = parseCurrencyCode(payload.code);
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.field).toBe('currency_code');
      expect(r.error.details?.reason).toBe('invalid_iso4217');
    }
  });

  it('does not coerce via Number — currency remains a string brand only', () => {
    // Contract: no numeric parsing path; only /^[A-Z]{3}$/
    const r = parseCurrencyCode('USD');
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(typeof r.value).toBe('string');
    expect(r.value).toBe('USD');
  });
});
