import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  isOk,
  isErr,
  formatMoney,
  type FormatMoneyOptions,
  type MoneyTransport,
} from '../src/index';

function normalizeSpaces(str: string): string {
  // Replace non-breaking spaces (\u00A0, \u202F) with standard space
  return str.replace(/[\u00A0\u202F]/g, ' ');
}

describe('formatMoney specification requirements (PILOT-4)', () => {
  describe('exactness and precision beyond float limit (2^53)', () => {
    it('formats amounts larger than Number.MAX_SAFE_INTEGER without losing precision in cents', () => {
      // 900719925474099255 minor units = 9,007,199,254,740,992.55 USD
      // In double float: Number(900719925474099255n) loses the 55 cents (becomes .00)
      const val: MoneyTransport = {
        amount_minor: '900719925474099255',
        currency_code: 'USD',
      };
      const res = formatMoney(val, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const normalized = normalizeSpaces(res.value);
        expect(normalized).toContain('9,007,199,254,740,992.55');
        expect(normalized).toContain('USD');
      }
    });

    it('formats a massive 26-digit amount without float rounding or scientific notation', () => {
      // 12345678901234567890123456 minor units = 123456789012345678901234.56 RUB
      const val: MoneyTransport = {
        amount_minor: '12345678901234567890123456',
        currency_code: 'RUB',
      };
      const res = formatMoney(val, { locale: 'ru-RU', currencyDisplay: 'symbol' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const normalized = normalizeSpaces(res.value);
        // Decimal part must be exact ,56
        expect(normalized).toContain(',56');
        // Major digits sequence must not have scientific notation like e+
        expect(normalized).not.toMatch(/e\+/i);
        // Ensure the digits of the major part are preserved
        const digitsOnly = normalized.replace(/\D/g, '');
        expect(digitsOnly).toBe('12345678901234567890123456');
      }
    });

    it('preserves single-digit minor units in large numbers without truncation', () => {
      // 900719925474099201 minor units -> .01
      const val: MoneyTransport = {
        amount_minor: '900719925474099201',
        currency_code: 'USD',
      };
      const res = formatMoney(val, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const normalized = normalizeSpaces(res.value);
        expect(normalized).toContain('9,007,199,254,740,992.01');
      }
    });
  });

  describe('explicit locale and host independence', () => {
    it('produces different formatting for ru-RU and en-US with the same amount and currency', () => {
      const val: MoneyTransport = {
        amount_minor: '123456789', // 1,234,567.89
        currency_code: 'USD',
      };
      const resRu = formatMoney(val, { locale: 'ru-RU' });
      const resEn = formatMoney(val, { locale: 'en-US' });

      expect(isOk(resRu)).toBe(true);
      expect(isOk(resEn)).toBe(true);
      if (resRu.ok && resEn.ok) {
        expect(resRu.value).not.toBe(resEn.value);

        const normRu = normalizeSpaces(resRu.value);
        const normEn = normalizeSpaces(resEn.value);

        // en-US uses period as decimal separator and comma as group separator
        expect(normEn).toContain('1,234,567.89');
        // ru-RU uses comma as decimal separator
        expect(normRu).toContain(',89');
        expect(normRu).toContain('1 234 567');
      }
    });

    it('formats correctly with European locale (de-DE)', () => {
      const val: MoneyTransport = {
        amount_minor: '123456789', // 1.234.567,89 €
        currency_code: 'EUR',
      };
      const res = formatMoney(val, { locale: 'de-DE', currencyDisplay: 'symbol' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const norm = normalizeSpaces(res.value);
        expect(norm).toContain('1.234.567,89');
        expect(norm).toContain('€');
      }
    });
  });

  describe('currency minor unit scale / decimal places', () => {
    it('uses 2 decimals for standard currencies (RUB, USD, EUR, GBP)', () => {
      const rub: MoneyTransport = { amount_minor: '1500', currency_code: 'RUB' };
      const usd: MoneyTransport = { amount_minor: '1500', currency_code: 'USD' };
      const eur: MoneyTransport = { amount_minor: '1500', currency_code: 'EUR' };
      const gbp: MoneyTransport = { amount_minor: '1500', currency_code: 'GBP' };

      const resRub = formatMoney(rub, { locale: 'ru-RU' });
      const resUsd = formatMoney(usd, { locale: 'en-US' });
      const resEur = formatMoney(eur, { locale: 'en-US' });
      const resGbp = formatMoney(gbp, { locale: 'en-GB' });

      expect(isOk(resRub)).toBe(true);
      expect(isOk(resUsd)).toBe(true);
      expect(isOk(resEur)).toBe(true);
      expect(isOk(resGbp)).toBe(true);

      if (resRub.ok) expect(normalizeSpaces(resRub.value)).toContain('15,00');
      if (resUsd.ok) expect(normalizeSpaces(resUsd.value)).toContain('15.00');
      if (resEur.ok) expect(normalizeSpaces(resEur.value)).toContain('15.00');
      if (resGbp.ok) expect(normalizeSpaces(resGbp.value)).toContain('15.00');
    });

    it('uses 0 decimals for currencies without minor units (JPY, KRW, CLP)', () => {
      const jpy: MoneyTransport = { amount_minor: '1500', currency_code: 'JPY' };
      const krw: MoneyTransport = { amount_minor: '50000', currency_code: 'KRW' };

      const resJpy = formatMoney(jpy, { locale: 'ja-JP', currencyDisplay: 'symbol' });
      const resKrw = formatMoney(krw, { locale: 'ko-KR', currencyDisplay: 'symbol' });

      expect(isOk(resJpy)).toBe(true);
      expect(isOk(resKrw)).toBe(true);

      if (resJpy.ok) {
        const norm = normalizeSpaces(resJpy.value);
        expect(norm).toContain('1,500');
        expect(norm).not.toMatch(/[.,]\d{2}(?:\s|$)/);
        expect(norm).toMatch(/[¥￥]/);
      }

      if (!isOk(resKrw)) throw new Error('ожидался ok');
      const normKrw = normalizeSpaces(resKrw.value);
      expect(normKrw).toContain('50,000');
      expect(normKrw).not.toMatch(/[.,]\d{2}(?:\s|$)/);
      expect(normKrw).toContain('₩');
    });

    it('uses 3 decimals for 3-decimal currencies (KWD, BHD, OMR)', () => {
      const kwd: MoneyTransport = { amount_minor: '1234', currency_code: 'KWD' }; // 1.234 KWD
      const bhd: MoneyTransport = { amount_minor: '5', currency_code: 'BHD' };    // 0.005 BHD

      const resKwd = formatMoney(kwd, { locale: 'en-US', currencyDisplay: 'code' });
      const resBhd = formatMoney(bhd, { locale: 'en-US', currencyDisplay: 'code' });

      expect(isOk(resKwd)).toBe(true);
      expect(isOk(resBhd)).toBe(true);

      if (resKwd.ok) {
        expect(normalizeSpaces(resKwd.value)).toContain('1.234');
      }
      if (resBhd.ok) {
        expect(normalizeSpaces(resBhd.value)).toContain('0.005');
      }
    });
  });

  describe('currencyDisplay option (symbol vs code)', () => {
    it('displays symbol when currencyDisplay is "symbol"', () => {
      const rub: MoneyTransport = { amount_minor: '1000', currency_code: 'RUB' };
      const usd: MoneyTransport = { amount_minor: '1000', currency_code: 'USD' };
      const eur: MoneyTransport = { amount_minor: '1000', currency_code: 'EUR' };

      const resRub = formatMoney(rub, { locale: 'ru-RU', currencyDisplay: 'symbol' });
      const resUsd = formatMoney(usd, { locale: 'en-US', currencyDisplay: 'symbol' });
      const resEur = formatMoney(eur, { locale: 'en-US', currencyDisplay: 'symbol' });

      expect(isOk(resRub)).toBe(true);
      expect(isOk(resUsd)).toBe(true);
      expect(isOk(resEur)).toBe(true);

      if (resRub.ok) expect(resRub.value).toContain('₽');
      if (resUsd.ok) expect(resUsd.value).toContain('$');
      if (resEur.ok) expect(resEur.value).toContain('€');
    });

    it('displays ISO code when currencyDisplay is "code"', () => {
      const rub: MoneyTransport = { amount_minor: '1000', currency_code: 'RUB' };
      const usd: MoneyTransport = { amount_minor: '1000', currency_code: 'USD' };
      const eur: MoneyTransport = { amount_minor: '1000', currency_code: 'EUR' };

      const resRub = formatMoney(rub, { locale: 'ru-RU', currencyDisplay: 'code' });
      const resUsd = formatMoney(usd, { locale: 'en-US', currencyDisplay: 'code' });
      const resEur = formatMoney(eur, { locale: 'en-US', currencyDisplay: 'code' });

      expect(isOk(resRub)).toBe(true);
      expect(isOk(resUsd)).toBe(true);
      expect(isOk(resEur)).toBe(true);

      if (resRub.ok) {
        expect(resRub.value).toContain('RUB');
        expect(resRub.value).not.toContain('₽');
      }
      if (resUsd.ok) {
        expect(resUsd.value).toContain('USD');
        expect(resUsd.value).not.toContain('$');
      }
      if (!isOk(resEur)) throw new Error('ожидался ok');
      expect(resEur.value).toContain('EUR');
      expect(resEur.value).not.toContain('€');
    });

    it('defaults to "symbol" when currencyDisplay is omitted', () => {
      const usd: MoneyTransport = { amount_minor: '2500', currency_code: 'USD' };

      const resOmitted = formatMoney(usd, { locale: 'en-US' });
      const resSymbol = formatMoney(usd, { locale: 'en-US', currencyDisplay: 'symbol' });

      expect(isOk(resOmitted)).toBe(true);
      expect(isOk(resSymbol)).toBe(true);
      if (resOmitted.ok && resSymbol.ok) {
        expect(resOmitted.value).toBe(resSymbol.value);
        expect(resOmitted.value).toContain('$');
      }
    });
  });

  describe('negative amounts, zero, and boundary values', () => {
    it('formats negative amounts with negative sign', () => {
      const val: MoneyTransport = {
        amount_minor: '-123450', // -1,234.50
        currency_code: 'USD',
      };
      const res = formatMoney(val, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const norm = normalizeSpaces(res.value);
        // Should contain minus sign (- or \u2212)
        expect(norm).toMatch(/[-−]/);
        expect(norm).toContain('1,234.50');
      }
    });

    it('formats negative amounts smaller than 1 major unit (-0.xx)', () => {
      const val: MoneyTransport = {
        amount_minor: '-5', // -0.05 RUB
        currency_code: 'RUB',
      };
      const res = formatMoney(val, { locale: 'ru-RU', currencyDisplay: 'symbol' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const norm = normalizeSpaces(res.value);
        expect(norm).toMatch(/[-−]/);
        expect(norm).toContain('0,05');
      }
    });

    it('formats zero correctly', () => {
      const val: MoneyTransport = {
        amount_minor: '0',
        currency_code: 'RUB',
      };
      const res = formatMoney(val, { locale: 'ru-RU', currencyDisplay: 'symbol' });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const norm = normalizeSpaces(res.value);
        expect(norm).toContain('0,00');
        expect(norm).toContain('₽');
      }
    });

    it('formats fractional amounts less than 1 major unit (0.01 .. 0.99)', () => {
      const val1: MoneyTransport = { amount_minor: '1', currency_code: 'USD' };
      const val10: MoneyTransport = { amount_minor: '10', currency_code: 'USD' };
      const val99: MoneyTransport = { amount_minor: '99', currency_code: 'USD' };

      const res1 = formatMoney(val1, { locale: 'en-US' });
      const res10 = formatMoney(val10, { locale: 'en-US' });
      const res99 = formatMoney(val99, { locale: 'en-US' });

      expect(isOk(res1)).toBe(true);
      expect(isOk(res10)).toBe(true);
      expect(isOk(res99)).toBe(true);

      if (res1.ok) expect(normalizeSpaces(res1.value)).toContain('0.01');
      if (res10.ok) expect(normalizeSpaces(res10.value)).toContain('0.10');
      if (res99.ok) expect(normalizeSpaces(res99.value)).toContain('0.99');
    });
  });

  describe('validation and error handling (never throws, returns ValidationError)', () => {
    it('returns ValidationError for malformed transport (null, undefined, non-object, array)', () => {
      const opts: FormatMoneyOptions = { locale: 'en-US' };
      const invalidInputs = [
        null,
        undefined,
        'not-an-object',
        12345,
        [],
        [1, 2, 3],
      ];

      for (const input of invalidInputs) {
        expect(() => formatMoney(input as unknown as MoneyTransport, opts)).not.toThrow();
        const res = formatMoney(input as unknown as MoneyTransport, opts);
        expect(isErr(res), `Expected input ${String(input)} to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for invalid amount_minor (floats, scientific, letters, empty)', () => {
      const opts: FormatMoneyOptions = { locale: 'en-US' };
      const invalidAmounts = [
        '10.50',
        '1e5',
        'abc',
        '',
        '   ',
        '1,000',
        '0x10',
      ];

      for (const amt of invalidAmounts) {
        const val: MoneyTransport = { amount_minor: amt, currency_code: 'USD' };
        expect(() => formatMoney(val, opts)).not.toThrow();
        const res = formatMoney(val, opts);
        expect(isErr(res), `Expected amount ${amt} to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for invalid currency code (lowercase, symbols, wrong length)', () => {
      const opts: FormatMoneyOptions = { locale: 'en-US' };
      const invalidCurrencies = [
        'usd',
        'US',
        'USDD',
        '123',
        'U$D',
        '',
      ];

      for (const cur of invalidCurrencies) {
        const val: MoneyTransport = { amount_minor: '100', currency_code: cur };
        expect(() => formatMoney(val, opts)).not.toThrow();
        const res = formatMoney(val, opts);
        expect(isErr(res), `Expected currency ${cur} to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for invalid opts (null, non-object, missing or invalid locale)', () => {
      const val: MoneyTransport = { amount_minor: '100', currency_code: 'USD' };
      const invalidOpts = [
        null,
        undefined,
        'en-US',
        123,
        {},
        { locale: '' },
        { locale: '   ' },
        { locale: 'invalid-tag-!@#$' },
        { locale: 123 as unknown as string },
      ];

      for (const opt of invalidOpts) {
        expect(() => formatMoney(val, opt as unknown as FormatMoneyOptions)).not.toThrow();
        const res = formatMoney(val, opt as unknown as FormatMoneyOptions);
        expect(isErr(res), `Expected opt ${String(opt)} to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for invalid currencyDisplay option', () => {
      const val: MoneyTransport = { amount_minor: '100', currency_code: 'USD' };
      const invalidDisplay = [
        'name',
        'narrowSymbol',
        'unknown',
        123,
      ];

      for (const d of invalidDisplay) {
        const opt = { locale: 'en-US', currencyDisplay: d as unknown as 'symbol' };
        expect(() => formatMoney(val, opt)).not.toThrow();
        const res = formatMoney(val, opt);
        expect(isErr(res), `Expected currencyDisplay ${String(d)} to return Err`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });
});
