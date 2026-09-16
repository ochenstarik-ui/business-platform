import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENCY_MINOR_UNITS,
  isKnownCurrency,
  getCurrencyDecimals,
  parseMoney,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

describe('FND-CORE-47: currency-registry specification requirements', () => {
  const EXPECTED_CURRENCY_SCALES: Record<string, number> = {
    RUB: 2,
    USD: 2,
    EUR: 2,
    GBP: 2,
    CNY: 2,
    KZT: 2,
    BYN: 2,
    TRY: 2,
    AED: 2,
    INR: 2,
    JPY: 0,
    KRW: 0,
    BHD: 3,
    KWD: 3,
    OMR: 3,
    TND: 3,
    CLP: 0,
    ISK: 0,
  };

  describe('CURRENCY_MINOR_UNITS composition and immutability', () => {
    it('is deeply frozen and immutable against runtime tampering', () => {
      expect(Object.isFrozen(CURRENCY_MINOR_UNITS)).toBe(true);
      expect(() => {
        // @ts-expect-error mutating frozen object
        CURRENCY_MINOR_UNITS.USD = 4;
      }).toThrow();
    });

    it('contains all mandatory platform currencies with ISO-4217 scales', () => {
      for (const [code, expectedScale] of Object.entries(EXPECTED_CURRENCY_SCALES)) {
        expect(Object.prototype.hasOwnProperty.call(CURRENCY_MINOR_UNITS, code)).toBe(true);
        expect(CURRENCY_MINOR_UNITS[code]).toBe(expectedScale);
      }
    });

    it('fails if JPY scale is changed from 0 to 2 (mutation check)', () => {
      expect(CURRENCY_MINOR_UNITS.JPY).toBe(0);
      expect(CURRENCY_MINOR_UNITS.JPY).not.toBe(2);
    });

    it('fails if BHD scale is changed from 3 to 2 (mutation check)', () => {
      expect(CURRENCY_MINOR_UNITS.BHD).toBe(3);
      expect(CURRENCY_MINOR_UNITS.BHD).not.toBe(2);
    });

    it('preserves 0-decimal scale for KRW, CLP, ISK', () => {
      expect(CURRENCY_MINOR_UNITS.KRW).toBe(0);
      expect(CURRENCY_MINOR_UNITS.CLP).toBe(0);
      expect(CURRENCY_MINOR_UNITS.ISK).toBe(0);
    });

    it('preserves 3-decimal scale for KWD, OMR, TND', () => {
      expect(CURRENCY_MINOR_UNITS.KWD).toBe(3);
      expect(CURRENCY_MINOR_UNITS.OMR).toBe(3);
      expect(CURRENCY_MINOR_UNITS.TND).toBe(3);
    });

    it('fails if any mandatory currency is deleted from the list', () => {
      const requiredCodes = Object.keys(EXPECTED_CURRENCY_SCALES);
      for (const code of requiredCodes) {
        expect(code in CURRENCY_MINOR_UNITS).toBe(true);
      }
    });
  });

  describe('isKnownCurrency validation rules', () => {
    it('returns true for all registered uppercase currency codes', () => {
      for (const code of Object.keys(EXPECTED_CURRENCY_SCALES)) {
        expect(isKnownCurrency(code)).toBe(true);
      }
    });

    it('strictly rejects lowercase currency codes (mutation check)', () => {
      const lowerCodes = [
        'rub',
        'usd',
        'eur',
        'gbp',
        'cny',
        'kzt',
        'byn',
        'try',
        'aed',
        'inr',
        'jpy',
        'krw',
        'bhd',
        'kwd',
        'omr',
        'tnd',
        'clp',
        'isk',
      ];
      for (const code of lowerCodes) {
        expect(isKnownCurrency(code)).toBe(false);
      }
    });

    it('strictly rejects mixed case codes without case coercion', () => {
      const mixedCodes = ['Usd', 'uSd', 'usD', 'Rub', 'rUb', 'Jpy', 'Bhd'];
      for (const code of mixedCodes) {
        expect(isKnownCurrency(code)).toBe(false);
      }
    });

    it('strictly rejects case variants rub, Usd, jPy without case coercion', () => {
      expect(isKnownCurrency('rub')).toBe(false);
      expect(isKnownCurrency('Usd')).toBe(false);
      expect(isKnownCurrency('jPy')).toBe(false);
    });

    it('rejects unknown or invalid 3-letter codes', () => {
      const unknownCodes = ['ZZZ', 'QQQ', 'XYZ', 'ABC', 'FOO', 'BAR', 'NON'];
      for (const code of unknownCodes) {
        expect(isKnownCurrency(code)).toBe(false);
      }
    });

    it('rejects malformed inputs, whitespace, Cyrillic and symbols', () => {
      const malformed = [
        '',
        '   ',
        'USD ',
        ' USD',
        'U SD',
        'US',
        'USDD',
        '123',
        'U$D',
        'RUБ',
      ];
      for (const val of malformed) {
        expect(isKnownCurrency(val)).toBe(false);
      }
    });

    it('rejects non-string runtime values without throwing', () => {
      const nonStrings = [
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        () => 'USD',
        Symbol('USD'),
        BigInt(100),
      ];
      for (const val of nonStrings) {
        expect(isKnownCurrency(val)).toBe(false);
      }
    });

    it('rejects object prototype property names', () => {
      const protoProps = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty'];
      for (const prop of protoProps) {
        expect(isKnownCurrency(prop)).toBe(false);
      }
    });
  });

  describe('getCurrencyDecimals specification rules', () => {
    it('returns ok(scale) for all registered currencies', () => {
      for (const [code, expectedScale] of Object.entries(EXPECTED_CURRENCY_SCALES)) {
        const res = getCurrencyDecimals(code);
        if (!isOk(res)) {
          throw new Error(`Expected ok for known currency ${code}`);
        }
        expect(res.value).toBe(expectedScale);
      }
    });

    it('returns exact decimal scale for 0-decimal and 3-decimal currencies', () => {
      const jpyRes = getCurrencyDecimals('JPY');
      if (!isOk(jpyRes)) {
        throw new Error('Expected ok for JPY');
      }
      expect(jpyRes.value).toBe(0);

      const bhdRes = getCurrencyDecimals('BHD');
      if (!isOk(bhdRes)) {
        throw new Error('Expected ok for BHD');
      }
      expect(bhdRes.value).toBe(3);
    });

    it('returns ValidationError with field currency and reason unknown_currency for unknown code (mutation check: must not return 2)', () => {
      const res = getCurrencyDecimals('ZZZ');
      if (!isErr(res)) {
        throw new Error('Expected err for unknown currency ZZZ');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.code).toBe('VALIDATION_ERROR');
      expect(res.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
    });

    it('returns ValidationError for lowercase currency code without falling back to 2', () => {
      const res = getCurrencyDecimals('usd');
      if (!isErr(res)) {
        throw new Error('Expected err for lowercase currency usd');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
    });

    it('returns ValidationError for lowercase currency code rub with reason unknown_currency', () => {
      const res = getCurrencyDecimals('rub');
      if (!isErr(res)) {
        throw new Error('Expected err for lowercase currency rub');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
    });

    it('returns ValidationError for non-currency strings and prototype injection attempts', () => {
      const badInputs = ['QQQ', 'XYZ', '', '   ', 'USD ', '__proto__', 'constructor', 'toString'];
      for (const input of badInputs) {
        const res = getCurrencyDecimals(input);
        if (!isErr(res)) {
          throw new Error(`Expected err for input ${input}`);
        }
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
      }
    });
  });

  describe('Integration with parseMoney (FND-CORE-47 requirements)', () => {
    it('parseMoney rejects unknown currency ZZZ with field currency and reason unknown_currency', () => {
      const res = parseMoney('10.00', 'ZZZ');
      if (!isErr(res)) {
        throw new Error('Expected parseMoney to fail for unknown currency ZZZ');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details?.field).toBe('currency');
      expect(res.error.details?.reason).toBe('unknown_currency');
    });

    it('parseMoney rejects lowercase currency code rub with field currency and reason unknown_currency', () => {
      const res = parseMoney('10.00', 'rub');
      if (!isErr(res)) {
        throw new Error('Expected parseMoney to fail for lowercase rub');
      }
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(res.error.details?.field).toBe('currency');
      expect(res.error.details?.reason).toBe('unknown_currency');
    });

    it('parseMoney rejects other unknown currencies QQQ and XYZ with unknown_currency', () => {
      for (const cur of ['QQQ', 'XYZ']) {
        const res = parseMoney('50.00', cur);
        if (!isErr(res)) {
          throw new Error(`Expected parseMoney to fail for ${cur}`);
        }
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details?.field).toBe('currency');
        expect(res.error.details?.reason).toBe('unknown_currency');
      }
    });

    it('parseMoney correctly parses 0-decimal currencies (JPY, KRW, CLP, ISK)', () => {
      // JPY
      const jpyRes = parseMoney('1500', 'JPY');
      if (!isOk(jpyRes)) {
        throw new Error('Expected ok for parseMoney 1500 JPY');
      }
      expect(jpyRes.value.amount_minor).toBe('1500');
      expect(jpyRes.value.currency_code).toBe('JPY');

      const jpyZero = parseMoney('0', 'JPY');
      if (!isOk(jpyZero)) {
        throw new Error('Expected ok for parseMoney 0 JPY');
      }
      expect(jpyZero.value.amount_minor).toBe('0');

      const jpyNeg = parseMoney('-500', 'JPY');
      if (!isOk(jpyNeg)) {
        throw new Error('Expected ok for parseMoney -500 JPY');
      }
      expect(jpyNeg.value.amount_minor).toBe('-500');

      // Fractional part strictly rejected for 0-decimal currency
      const jpyErr = parseMoney('1500.5', 'JPY');
      if (!isErr(jpyErr)) {
        throw new Error('Expected parseMoney to reject fractional part for JPY');
      }
      expect(jpyErr.error).toBeInstanceOf(ValidationError);

      // KRW
      const krwRes = parseMoney('25000', 'KRW');
      if (!isOk(krwRes)) {
        throw new Error('Expected ok for parseMoney 25000 KRW');
      }
      expect(krwRes.value.amount_minor).toBe('25000');
      expect(krwRes.value.currency_code).toBe('KRW');

      // CLP
      const clpRes = parseMoney('3000', 'CLP');
      if (!isOk(clpRes)) {
        throw new Error('Expected ok for parseMoney 3000 CLP');
      }
      expect(clpRes.value.amount_minor).toBe('3000');
      expect(clpRes.value.currency_code).toBe('CLP');

      // ISK
      const iskRes = parseMoney('750', 'ISK');
      if (!isOk(iskRes)) {
        throw new Error('Expected ok for parseMoney 750 ISK');
      }
      expect(iskRes.value.amount_minor).toBe('750');
      expect(iskRes.value.currency_code).toBe('ISK');
    });

    it('parseMoney correctly parses 3-decimal currencies (BHD, KWD, OMR, TND)', () => {
      // BHD
      const bhdRes = parseMoney('1.234', 'BHD');
      if (!isOk(bhdRes)) {
        throw new Error('Expected ok for parseMoney 1.234 BHD');
      }
      expect(bhdRes.value.amount_minor).toBe('1234');
      expect(bhdRes.value.currency_code).toBe('BHD');

      const bhdInt = parseMoney('1', 'BHD');
      if (!isOk(bhdInt)) {
        throw new Error('Expected ok for parseMoney 1 BHD');
      }
      expect(bhdInt.value.amount_minor).toBe('1000');

      const bhdOneDec = parseMoney('1.2', 'BHD');
      if (!isOk(bhdOneDec)) {
        throw new Error('Expected ok for parseMoney 1.2 BHD');
      }
      expect(bhdOneDec.value.amount_minor).toBe('1200');

      const bhdTwoDec = parseMoney('1.23', 'BHD');
      if (!isOk(bhdTwoDec)) {
        throw new Error('Expected ok for parseMoney 1.23 BHD');
      }
      expect(bhdTwoDec.value.amount_minor).toBe('1230');

      // 4 decimals rejected for 3-decimal currency
      const bhdErr = parseMoney('1.2345', 'BHD');
      if (!isErr(bhdErr)) {
        throw new Error('Expected parseMoney to reject 4 decimals for BHD');
      }
      expect(bhdErr.error).toBeInstanceOf(ValidationError);

      // KWD
      const kwdRes = parseMoney('5.500', 'KWD');
      if (!isOk(kwdRes)) {
        throw new Error('Expected ok for parseMoney 5.500 KWD');
      }
      expect(kwdRes.value.amount_minor).toBe('5500');
      expect(kwdRes.value.currency_code).toBe('KWD');

      // OMR
      const omrRes = parseMoney('10.125', 'OMR');
      if (!isOk(omrRes)) {
        throw new Error('Expected ok for parseMoney 10.125 OMR');
      }
      expect(omrRes.value.amount_minor).toBe('10125');
      expect(omrRes.value.currency_code).toBe('OMR');

      // TND
      const tndRes = parseMoney('2.750', 'TND');
      if (!isOk(tndRes)) {
        throw new Error('Expected ok for parseMoney 2.750 TND');
      }
      expect(tndRes.value.amount_minor).toBe('2750');
      expect(tndRes.value.currency_code).toBe('TND');
    });

    it('parseMoney correctly parses 2-decimal currencies across platform list', () => {
      const twoDecCurrencies = ['RUB', 'USD', 'EUR', 'GBP', 'CNY', 'KZT', 'BYN', 'TRY', 'AED', 'INR'];
      for (const cur of twoDecCurrencies) {
        const res = parseMoney('100.50', cur);
        if (!isOk(res)) {
          throw new Error(`Expected ok for parseMoney 100.50 with ${cur}`);
        }
        expect(res.value.amount_minor).toBe('10050');
        expect(res.value.currency_code).toBe(cur);
      }
    });
  });

  describe('Acceptance Criterion 2: money-parse.ts source contains no Intl mentions', () => {
    it('verifies money-parse.ts does not reference Intl API anywhere in source', () => {
      const srcPath = path.resolve(__dirname, '../src/money-parse.ts');
      const source = fs.readFileSync(srcPath, 'utf-8');

      // Search for Intl identifiers (avoid matching 'Uint16Array' or comments if any, but test criteria specifies no Intl at all)
      expect(source).not.toMatch(/\bIntl\b/);
      expect(source).not.toContain('supportedValuesOf');
      expect(source).not.toContain('NumberFormat');
      expect(source).not.toContain('resolvedOptions');
    });
  });

  describe('Acceptance Criterion: currency code format strictness (mutation check)', () => {
    it('verifies currency registry source enforces strict uppercase regex without case-insensitive flag /i', () => {
      const srcPath = path.resolve(__dirname, '../src/currency-registry.ts');
      const source = fs.readFileSync(srcPath, 'utf-8');

      expect(source).toContain('/^[A-Z]{3}$/');
      expect(source).not.toContain('/^[A-Z]{3}$/i');
    });
  });
});
