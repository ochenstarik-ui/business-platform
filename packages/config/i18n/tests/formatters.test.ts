import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  getCurrencyMinorUnits,
  getIntlLocale,
  LOCALE_INTL_TAGS,
} from '../index.js';
import {
  formatCurrency,
  minorToDecimalString,
} from '../formatters.js';


describe('i18n formatters (FND-CFG-32)', () => {
  describe('getCurrencyMinorUnits', () => {
    it('returns 0 minor units for zero-decimal currencies: JPY, KRW, VND, CLP', () => {
      expect(getCurrencyMinorUnits('JPY')).toBe(0);
      expect(getCurrencyMinorUnits('KRW')).toBe(0);
      expect(getCurrencyMinorUnits('VND')).toBe(0);
      expect(getCurrencyMinorUnits('CLP')).toBe(0);
    });

    it('returns 3 minor units for three-decimal currencies: BHD, JOD, KWD, OMR, TND', () => {
      expect(getCurrencyMinorUnits('BHD')).toBe(3);
      expect(getCurrencyMinorUnits('JOD')).toBe(3);
      expect(getCurrencyMinorUnits('KWD')).toBe(3);
      expect(getCurrencyMinorUnits('OMR')).toBe(3);
      expect(getCurrencyMinorUnits('TND')).toBe(3);
    });

    it('returns 2 minor units for standard two-decimal currencies: RUB, USD, EUR and others', () => {
      expect(getCurrencyMinorUnits('RUB')).toBe(2);
      expect(getCurrencyMinorUnits('USD')).toBe(2);
      expect(getCurrencyMinorUnits('EUR')).toBe(2);
      expect(getCurrencyMinorUnits('GBP')).toBe(2);
      expect(getCurrencyMinorUnits('CNY')).toBe(2);
      expect(getCurrencyMinorUnits('KZT')).toBe(2);
      expect(getCurrencyMinorUnits('BYN')).toBe(2);
      expect(getCurrencyMinorUnits('AMD')).toBe(2);
      expect(getCurrencyMinorUnits('GEL')).toBe(2);
      expect(getCurrencyMinorUnits('UZS')).toBe(2);
      expect(getCurrencyMinorUnits('AED')).toBe(2);
      expect(getCurrencyMinorUnits('TRY')).toBe(2);
    });

    it('normalizes currency code to uppercase (case-insensitive)', () => {
      expect(getCurrencyMinorUnits('jpy')).toBe(0);
      expect(getCurrencyMinorUnits('krw')).toBe(0);
      expect(getCurrencyMinorUnits('vnd')).toBe(0);
      expect(getCurrencyMinorUnits('clp')).toBe(0);
      expect(getCurrencyMinorUnits('bhd')).toBe(3);
      expect(getCurrencyMinorUnits('jod')).toBe(3);
      expect(getCurrencyMinorUnits('kwd')).toBe(3);
      expect(getCurrencyMinorUnits('omr')).toBe(3);
      expect(getCurrencyMinorUnits('tnd')).toBe(3);
      expect(getCurrencyMinorUnits('rub')).toBe(2);
      expect(getCurrencyMinorUnits('usd')).toBe(2);
      expect(getCurrencyMinorUnits('eur')).toBe(2);
      expect(getCurrencyMinorUnits('Jpy')).toBe(0);
      expect(getCurrencyMinorUnits('Bhd')).toBe(3);
    });

    it('rejects unknown / unlisted currencies instead of defaulting to 2 (FND-CFG-39)', () => {
      expect(() => getCurrencyMinorUnits('XYZ')).toThrow();
      expect(() => getCurrencyMinorUnits('UNKNOWN')).toThrow();
      expect(() => getCurrencyMinorUnits('ABC')).toThrow();
      expect(() => getCurrencyMinorUnits('FOO')).toThrow();
      expect(() => getCurrencyMinorUnits('bar')).toThrow();
    });
  });

  describe('getIntlLocale', () => {
    it('returns default locale BCP 47 tag for empty, undefined, or whitespace-only input', () => {
      expect(getIntlLocale()).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale('')).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale('   ')).toBe(LOCALE_INTL_TAGS[DEFAULT_LOCALE]);
      expect(getIntlLocale(undefined)).toBe('ru-RU');
    });

    it('returns mapped BCP 47 tags for supported basic locales ru and en', () => {
      expect(getIntlLocale('ru')).toBe('ru-RU');
      expect(getIntlLocale('en')).toBe('en-US');
    });

    it('handles supported locales with refinement and converts underscores to hyphens', () => {
      expect(getIntlLocale('ru-RU')).toBe('ru-RU');
      expect(getIntlLocale('ru_RU')).toBe('ru-RU');
      expect(getIntlLocale('en-US')).toBe('en-US');
      expect(getIntlLocale('en_US')).toBe('en-US');
    });

    it('returns unknown locales as-is with underscores replaced by hyphens', () => {
      expect(getIntlLocale('fr_FR')).toBe('fr-FR');
      expect(getIntlLocale('de_DE')).toBe('de-DE');
      expect(getIntlLocale('es_ES')).toBe('es-ES');
      expect(getIntlLocale('zh_CN')).toBe('zh-CN');
      expect(getIntlLocale('pt-BR')).toBe('pt-BR');
      expect(getIntlLocale('custom_tag')).toBe('custom-tag');
    });
  });

  describe('strict minor amount validation (FND-CFG-34)', () => {
    describe('invalid amountMinor inputs reject with RangeError and clear reason', () => {
      it('rejects unsafe integer numbers from the task table', () => {
        // eslint-disable-next-line no-loss-of-precision
        expect(() => minorToDecimalString(9007199254740993, 2)).toThrowError(RangeError);
        // eslint-disable-next-line no-loss-of-precision
        expect(() => minorToDecimalString(9007199254740993, 2)).toThrowError(/safe integer/i);

        expect(() => minorToDecimalString(1e21, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(1e21, 2)).toThrowError(/safe integer|finite/i);
      });

      it('rejects string with decimal point: 12.5', () => {
        expect(() => minorToDecimalString('12.5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('12.5', 2)).toThrowError(/decimal separator/i);
        expect(() => minorToDecimalString('0.00', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('0.00', 2)).toThrowError(/decimal separator/i);
        expect(() => minorToDecimalString('.5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('.5', 2)).toThrowError(/decimal separator/i);
      });

      it('rejects string with letters: abc', () => {
        expect(() => minorToDecimalString('abc', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('abc', 2)).toThrowError(/digits only|optional minus/i);
        expect(() => minorToDecimalString('12a34', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('12a34', 2)).toThrowError(/digits only|optional minus/i);
      });

      it('rejects string with multiple minuses: --5', () => {
        expect(() => minorToDecimalString('--5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('--5', 2)).toThrowError(/digits only|optional minus/i);
        expect(() => minorToDecimalString('-5-5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('-5-5', 2)).toThrowError(/digits only|optional minus/i);
      });

      it('rejects string with internal whitespace: " 12 34 "', () => {
        expect(() => minorToDecimalString(' 12 34 ', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(' 12 34 ', 2)).toThrowError(/internal whitespace/i);
        expect(() => minorToDecimalString('1 2', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('1 2', 2)).toThrowError(/internal whitespace/i);
      });

      it('rejects NaN', () => {
        expect(() => minorToDecimalString(NaN, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(NaN, 2)).toThrowError(/NaN/i);
      });

      it('rejects string with comma, plus, exponent, or empty string', () => {
        expect(() => minorToDecimalString('12,5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('12,5', 2)).toThrowError(/decimal separator/i);

        expect(() => minorToDecimalString('+100', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('+100', 2)).toThrowError(/digits only|optional minus/i);

        expect(() => minorToDecimalString('1e5', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('1e5', 2)).toThrowError(/digits only|optional minus/i);

        expect(() => minorToDecimalString('', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('', 2)).toThrowError(/must not be empty/i);

        expect(() => minorToDecimalString('   ', 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString('   ', 2)).toThrowError(/must not be empty/i);
      });

      it('rejects float numbers and infinities', () => {
        expect(() => minorToDecimalString(12.34, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(12.34, 2)).toThrowError(/safe integer/i);

        expect(() => minorToDecimalString(Infinity, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(Infinity, 2)).toThrowError(/finite|safe integer/i);

        expect(() => minorToDecimalString(-Infinity, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(-Infinity, 2)).toThrowError(/finite|safe integer/i);
      });

      it('rejects non-numeric types', () => {
        expect(() => minorToDecimalString(null as unknown as string, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(undefined as unknown as string, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(true as unknown as string, 2)).toThrowError(RangeError);
      });
    });

    describe('invalid digits parameter rejects with RangeError', () => {
      it('rejects negative digits', () => {
        expect(() => minorToDecimalString(100, -1)).toThrowError(RangeError);
        expect(() => minorToDecimalString(100, -1)).toThrowError(/non-negative integer/i);
        expect(() => minorToDecimalString(100, -5)).toThrowError(RangeError);
        expect(() => minorToDecimalString(100, -5)).toThrowError(/non-negative integer/i);
      });

      it('rejects non-integer or NaN digits', () => {
        expect(() => minorToDecimalString(100, 1.5)).toThrowError(RangeError);
        expect(() => minorToDecimalString(100, 1.5)).toThrowError(/non-negative integer/i);

        expect(() => minorToDecimalString(100, NaN)).toThrowError(RangeError);
        expect(() => minorToDecimalString(100, NaN)).toThrowError(/non-negative integer/i);

        expect(() => minorToDecimalString(100, Infinity)).toThrowError(RangeError);
        expect(() => minorToDecimalString(100, Infinity)).toThrowError(/non-negative integer/i);
      });
    });

    describe('safe integer boundaries (requirement 8)', () => {
      it('accepts 9007199254740991 as number and formats correctly', () => {
        expect(minorToDecimalString(9007199254740991, 2)).toBe('90071992547409.91');
        expect(minorToDecimalString(-9007199254740991, 2)).toBe('-90071992547409.91');
      });

      it('rejects 9007199254740992 as number with RangeError', () => {
        expect(() => minorToDecimalString(9007199254740992, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(9007199254740992, 2)).toThrowError(/safe integer/i);

        expect(() => minorToDecimalString(-9007199254740992, 2)).toThrowError(RangeError);
        expect(() => minorToDecimalString(-9007199254740992, 2)).toThrowError(/safe integer/i);
      });

      it('accepts 9007199254740992 and larger as string and bigint without precision loss', () => {
        expect(minorToDecimalString('9007199254740992', 2)).toBe('90071992547409.92');
        expect(minorToDecimalString(9007199254740992n, 2)).toBe('90071992547409.92');

        expect(minorToDecimalString('-9007199254740992', 2)).toBe('-90071992547409.92');
        expect(minorToDecimalString(-9007199254740992n, 2)).toBe('-90071992547409.92');

        expect(minorToDecimalString('9007199254740993', 2)).toBe('90071992547409.93');
        expect(minorToDecimalString(9007199254740993n, 2)).toBe('90071992547409.93');
      });
    });

    describe('valid inputs preserve correct formatting (requirement 7)', () => {
      it('formats valid bigint amounts', () => {
        expect(minorToDecimalString(12345n, 2)).toBe('123.45');
        expect(minorToDecimalString(-12345n, 2)).toBe('-123.45');
        expect(minorToDecimalString(0n, 2)).toBe('0.00');
        expect(minorToDecimalString(5n, 2)).toBe('0.05');
        expect(minorToDecimalString(-5n, 2)).toBe('-0.05');
        expect(minorToDecimalString(12345n, 0)).toBe('12345');
      });

      it('formats valid safe integer number amounts', () => {
        expect(minorToDecimalString(12345, 2)).toBe('123.45');
        expect(minorToDecimalString(-12345, 2)).toBe('-123.45');
        expect(minorToDecimalString(0, 2)).toBe('0.00');
        expect(minorToDecimalString(5, 2)).toBe('0.05');
        expect(minorToDecimalString(-5, 2)).toBe('-0.05');
        expect(minorToDecimalString(12345, 0)).toBe('12345');
      });

      it('formats valid digit strings including leading zeroes and edge whitespace', () => {
        expect(minorToDecimalString('12345', 2)).toBe('123.45');
        expect(minorToDecimalString('-12345', 2)).toBe('-123.45');
        expect(minorToDecimalString('0', 2)).toBe('0.00');
        expect(minorToDecimalString('5', 2)).toBe('0.05');
        expect(minorToDecimalString('-5', 2)).toBe('-0.05');
        expect(minorToDecimalString('12345', 0)).toBe('12345');

        expect(minorToDecimalString('0012345', 2)).toBe('123.45');
        expect(minorToDecimalString('005', 2)).toBe('0.05');
        expect(minorToDecimalString('-005', 2)).toBe('-0.05');

        expect(minorToDecimalString('  12345  ', 2)).toBe('123.45');
        expect(minorToDecimalString('  -500  ', 2)).toBe('-5.00');
        expect(minorToDecimalString(' 0 ', 2)).toBe('0.00');
      });
    });

    describe('formatCurrency propagates exceptions without swallowing (requirement 4)', () => {
      it('propagates RangeError for invalid inputs', () => {
        expect(() => formatCurrency('12.5', 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency('12.5', 'RUB')).toThrowError(/decimal separator/i);

        expect(() => formatCurrency('abc', 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency('abc', 'RUB')).toThrowError(/digits only|optional minus/i);

        expect(() => formatCurrency(1e21, 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency(1e21, 'RUB')).toThrowError(/safe integer|finite/i);

        // eslint-disable-next-line no-loss-of-precision
        expect(() => formatCurrency(9007199254740993, 'RUB')).toThrowError(RangeError);
        // eslint-disable-next-line no-loss-of-precision
        expect(() => formatCurrency(9007199254740993, 'RUB')).toThrowError(/safe integer/i);

        expect(() => formatCurrency('--5', 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency('--5', 'RUB')).toThrowError(/digits only|optional minus/i);

        expect(() => formatCurrency(' 12 34 ', 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency(' 12 34 ', 'RUB')).toThrowError(/internal whitespace/i);

        expect(() => formatCurrency(NaN, 'RUB')).toThrowError(RangeError);
        expect(() => formatCurrency(NaN, 'RUB')).toThrowError(/NaN/i);
      });

      it('successfully formats valid amounts across types', () => {
        expect(formatCurrency(1245000n, 'RUB', {}, 'ru')).toMatch(/12\s*450,00\s*₽/);
        expect(formatCurrency('1245000', 'USD', {}, 'en')).toBe('$12,450.00');
        expect(formatCurrency(1245000, 'USD', {}, 'en')).toBe('$12,450.00');
      });
    });
  });
});

