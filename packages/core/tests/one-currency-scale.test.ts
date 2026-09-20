import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CURRENCY_MINOR_UNITS,
  isKnownCurrency,
  getCurrencyDecimals,
  parseMoney,
  formatMoney,
  parseCurrencyCode,
  money,
  ValidationError,
  isOk,
  isErr,
  type MoneyTransport,
} from '../src/index';

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// All 34 required currencies: 18 platform baseline + 16 unified from formatMoney
const EXPECTED_CURRENCY_SCALES: Record<string, number> = {
  // Baseline 18 currencies (FND-CORE-47)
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
  // 16 transferred from formatMoney (FND-CORE-73)
  BIF: 0,
  CLF: 4,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  JOD: 3,
  KMF: 0,
  LYD: 3,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
};

describe('FND-CORE-73: Single currency scale source of truth (one table)', () => {
  describe('Unified CURRENCY_MINOR_UNITS registry', () => {
    it('is deeply frozen and immutable against runtime tampering', () => {
      expect(Object.isFrozen(CURRENCY_MINOR_UNITS)).toBe(true);
      expect(() => {
        // @ts-expect-error mutating frozen object
        CURRENCY_MINOR_UNITS.USD = 4;
      }).toThrow();
    });

    it('contains all 34 required platform currencies with precise scales', () => {
      for (const [code, expectedScale] of Object.entries(EXPECTED_CURRENCY_SCALES)) {
        expect(code in CURRENCY_MINOR_UNITS, `Currency ${code} missing from CURRENCY_MINOR_UNITS`).toBe(true);
        expect(
          CURRENCY_MINOR_UNITS[code as keyof typeof CURRENCY_MINOR_UNITS],
          `Currency ${code} scale mismatch`
        ).toBe(expectedScale);
        expect(isKnownCurrency(code), `isKnownCurrency('${code}') must be true`).toBe(true);

        const decRes = getCurrencyDecimals(code);
        expect(isOk(decRes), `getCurrencyDecimals('${code}') must return ok`).toBe(true);
        if (isOk(decRes)) {
          expect(decRes.value).toBe(expectedScale);
        }
      }
    });

    it('has scale 4 specifically for CLF (mutation check: must not be 2 or 3)', () => {
      expect(CURRENCY_MINOR_UNITS.CLF).toBe(4);
      expect(CURRENCY_MINOR_UNITS.CLF).not.toBe(2);
      expect(CURRENCY_MINOR_UNITS.CLF).not.toBe(3);

      const clfDec = getCurrencyDecimals('CLF');
      expect(isOk(clfDec)).toBe(true);
      if (isOk(clfDec)) {
        expect(clfDec.value).toBe(4);
      }
    });

    it('has scale 0 for VND and other 0-decimal currencies (mutation check)', () => {
      const zeroDecCodes = [
        'VND', 'BIF', 'DJF', 'GNF', 'KMF', 'PYG', 'RWF', 'UGX', 'VUV', 'XAF', 'XOF', 'XPF',
        'JPY', 'KRW', 'CLP', 'ISK',
      ];
      for (const code of zeroDecCodes) {
        expect(CURRENCY_MINOR_UNITS[code as keyof typeof CURRENCY_MINOR_UNITS]).toBe(0);
        const dec = getCurrencyDecimals(code);
        expect(isOk(dec)).toBe(true);
        if (isOk(dec)) {
          expect(dec.value).toBe(0);
        }
      }
    });

    it('has scale 3 for IQD, JOD, LYD and other 3-decimal currencies', () => {
      const threeDecCodes = ['IQD', 'JOD', 'LYD', 'BHD', 'KWD', 'OMR', 'TND'];
      for (const code of threeDecCodes) {
        expect(CURRENCY_MINOR_UNITS[code as keyof typeof CURRENCY_MINOR_UNITS]).toBe(3);
        const dec = getCurrencyDecimals(code);
        expect(isOk(dec)).toBe(true);
        if (isOk(dec)) {
          expect(dec.value).toBe(3);
        }
      }
    });

    it('fails if any mandatory currency is deleted from the list (mutation check a)', () => {
      const requiredCodes = Object.keys(EXPECTED_CURRENCY_SCALES);
      for (const code of requiredCodes) {
        expect(code in CURRENCY_MINOR_UNITS, `Mandatory currency ${code} was removed`).toBe(true);
      }
      expect(Object.keys(CURRENCY_MINOR_UNITS).length).toBeGreaterThanOrEqual(34);
    });
  });

  describe('К1. Показатель один на всех (round-trip agreement across entire registry)', () => {
    it('iterates through EVERY currency in CURRENCY_MINOR_UNITS to ensure formatMoney and parseMoney agree', () => {
      const allRegisteredCurrencies = Object.keys(CURRENCY_MINOR_UNITS);
      expect(allRegisteredCurrencies.length).toBeGreaterThanOrEqual(34);

      for (const code of allRegisteredCurrencies) {
        const scale = CURRENCY_MINOR_UNITS[code as keyof typeof CURRENCY_MINOR_UNITS];
        expect(typeof scale).toBe('number');

        // Test amounts adapted per scale to ensure clean round-tripping across zero, 1 minor unit, and typical amounts
        const nonTrivialMinor = scale === 0 ? '500' : scale === 2 ? '25050' : scale === 3 ? '250125' : '2501234';
        const negativeMinor = scale === 0 ? '-500' : scale === 2 ? '-25050' : scale === 3 ? '-250125' : '-2501234';
        const testAmounts = ['0', '1', nonTrivialMinor, negativeMinor];

        for (const amountMinor of testAmounts) {
          const transport: MoneyTransport = {
            amount_minor: amountMinor,
            currency_code: code,
          };

          const formatResult = formatMoney(transport, {
            locale: 'en-US',
            currencyDisplay: 'code',
          });

          expect(
            isOk(formatResult),
            `formatMoney must succeed for currency ${code} with amount ${amountMinor}`
          ).toBe(true);
          if (!isOk(formatResult)) continue;

          const parseResult = parseMoney(formatResult.value, code);
          expect(
            isOk(parseResult),
            `parseMoney must round-trip formatted string "${formatResult.value}" for currency ${code}`
          ).toBe(true);
          if (!isOk(parseResult)) continue;

          expect(
            parseResult.value.amount_minor,
            `amount_minor mismatch after round-trip for ${code}`
          ).toBe(amountMinor);
          expect(
            parseResult.value.currency_code,
            `currency_code mismatch after round-trip for ${code}`
          ).toBe(code);
        }
      }
    });

    it('enforces CLF 4-decimal precision on format and parse (mutation check b)', () => {
      const clfVal: MoneyTransport = {
        amount_minor: '12345', // 1.2345 CLF
        currency_code: 'CLF',
      };
      const formatted = formatMoney(clfVal, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(formatted)).toBe(true);
      if (isOk(formatted)) {
        // Must contain 1.2345 and not 123.45 (which would happen if scale was 2)
        expect(formatted.value).toContain('1.2345');
        expect(formatted.value).not.toContain('123.45');
      }

      // Parsing with 4 decimals must succeed for CLF
      const parse4 = parseMoney('1.2345', 'CLF');
      expect(isOk(parse4)).toBe(true);
      if (isOk(parse4)) {
        expect(parse4.value.amount_minor).toBe('12345');
      }

      // Parsing with 5 decimals must fail for CLF (maxDecimals: 4)
      const parse5 = parseMoney('1.23456', 'CLF');
      expect(isErr(parse5)).toBe(true);
      if (isErr(parse5)) {
        expect(parse5.error).toBeInstanceOf(ValidationError);
        expect(parse5.error.details).toEqual({
          field: 'amount',
          reason: 'fraction_too_long',
          maxDecimals: 4,
          actualDecimals: 5,
        });
      }
    });

    it('enforces 0-decimal precision on VND format and parse', () => {
      const vndVal: MoneyTransport = {
        amount_minor: '500',
        currency_code: 'VND',
      };
      const formatted = formatMoney(vndVal, { locale: 'en-US', currencyDisplay: 'code' });
      expect(isOk(formatted)).toBe(true);
      if (isOk(formatted)) {
        expect(formatted.value).toContain('500');
        expect(formatted.value).not.toMatch(/\.00/);
      }

      // Fractional VND input must be rejected
      const parseFraction = parseMoney('500.5', 'VND');
      expect(isErr(parseFraction)).toBe(true);
      if (isErr(parseFraction)) {
        expect(parseFraction.error).toBeInstanceOf(ValidationError);
        expect(parseFraction.error.details).toEqual({
          field: 'amount',
          reason: 'fraction_too_long',
          maxDecimals: 0,
          actualDecimals: 1,
        });
      }
    });
  });

  describe('К2. Неизвестная валюта — один ответ (consistent across parse, format, money creation)', () => {
    const unknownCurrencies = ['MGA', 'MRU', 'UYW', 'XYZ', 'ZZZ', 'QQQ'];

    it('rejects unknown currencies identically across parseMoney, formatMoney, money, and parseCurrencyCode', () => {
      for (const cur of unknownCurrencies) {
        // 1. isKnownCurrency must be false
        expect(isKnownCurrency(cur), `isKnownCurrency('${cur}') must be false`).toBe(false);

        // 2. getCurrencyDecimals must return unknown_currency
        const decRes = getCurrencyDecimals(cur);
        expect(isErr(decRes), `getCurrencyDecimals('${cur}') must return Err`).toBe(true);
        if (isErr(decRes)) {
          expect(decRes.error).toBeInstanceOf(ValidationError);
          expect(decRes.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
        }

        // 3. parseMoney must return unknown_currency
        const parseRes = parseMoney('10.00', cur);
        expect(isErr(parseRes), `parseMoney('10.00', '${cur}') must return Err`).toBe(true);
        if (isErr(parseRes)) {
          expect(parseRes.error).toBeInstanceOf(ValidationError);
          expect(parseRes.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
        }

        // 4. formatMoney must return unknown_currency (mutation check c: must not fall back to 2 decimals)
        const formatRes = formatMoney(
          { amount_minor: '1000', currency_code: cur },
          { locale: 'en-US' }
        );
        expect(isErr(formatRes), `formatMoney for unknown '${cur}' must return Err`).toBe(true);
        if (isErr(formatRes)) {
          expect(formatRes.error).toBeInstanceOf(ValidationError);
          expect(formatRes.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
        }

        // 5. parseCurrencyCode must reject unknown currency
        const codeRes = parseCurrencyCode(cur);
        expect(isErr(codeRes), `parseCurrencyCode('${cur}') must return Err`).toBe(true);

        // 6. money constructor must reject unknown currency
        const moneyRes = money(1000n, cur);
        expect(isErr(moneyRes), `money(1000n, '${cur}') must return Err`).toBe(true);
      }
    });

    it('answers identically for host-known MGA and host-unknown XYZ', () => {
      // Comparison between MGA (in ICU) and XYZ (in neither)
      expect(isKnownCurrency('MGA')).toBe(isKnownCurrency('XYZ'));
      expect(isOk(getCurrencyDecimals('MGA'))).toBe(isOk(getCurrencyDecimals('XYZ')));
      expect(isOk(parseMoney('10.00', 'MGA'))).toBe(isOk(parseMoney('10.00', 'XYZ')));
      expect(
        isOk(formatMoney({ amount_minor: '1000', currency_code: 'MGA' }, { locale: 'en-US' }))
      ).toBe(
        isOk(formatMoney({ amount_minor: '1000', currency_code: 'XYZ' }, { locale: 'en-US' }))
      );
      expect(isOk(parseCurrencyCode('MGA'))).toBe(isOk(parseCurrencyCode('XYZ')));
      expect(isOk(money(1000n, 'MGA'))).toBe(isOk(money(1000n, 'XYZ')));
    });
  });

  describe('К3. Показатель не зависит от машины (host-independence proof)', () => {
    it('refuses to take currency decimals from host Intl for unregistered currencies', () => {
      // Host ICU knows MGA -> 0, MRU -> 2, UYW -> 4
      // But platform registry does not know them; all must fail with unknown_currency
      for (const cur of ['MGA', 'MRU', 'UYW']) {
        const decRes = getCurrencyDecimals(cur);
        expect(isErr(decRes)).toBe(true);
        if (isErr(decRes)) {
          expect(decRes.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
        }

        const fmtRes = formatMoney(
          { amount_minor: '100', currency_code: cur },
          { locale: 'en-US' }
        );
        expect(isErr(fmtRes)).toBe(true);
        if (isErr(fmtRes)) {
          expect(fmtRes.error.details).toEqual({ field: 'currency', reason: 'unknown_currency' });
        }
      }
    });

    it('does not invoke Intl.NumberFormat to resolve decimal scale in getCurrencyDecimals', () => {
      const spy = vi.spyOn(Intl, 'NumberFormat');
      try {
        getCurrencyDecimals('USD');
        getCurrencyDecimals('CLF');
        getCurrencyDecimals('VND');
        getCurrencyDecimals('MGA');
        getCurrencyDecimals('XYZ');
        expect(spy).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('К4. Второй таблицы нет (no secondary dictionary in packages/core/src)', () => {
    it('verifies that only currency-registry.ts defines a currency scale dictionary', () => {
      const srcDir = path.resolve(__dirname, '../src');
      const files = fs.readdirSync(srcDir);

      for (const file of files) {
        const fullPath = toPosixPath(path.join(srcDir, file));
        if (!fullPath.endsWith('.ts')) continue;

        const content = fs.readFileSync(fullPath, 'utf-8');

        // currency-registry.ts is the ONLY allowed place for CURRENCY_MINOR_UNITS
        if (fullPath.endsWith('/currency-registry.ts')) {
          expect(content).toContain('CURRENCY_MINOR_UNITS');
          continue;
        }

        // All other files in packages/core/src must NOT contain CURRENCY_DECIMALS or duplicate dictionaries
        expect(content, `${file} must not define CURRENCY_DECIMALS`).not.toContain('CURRENCY_DECIMALS');

        // Must not contain local currency decimal dictionary patterns (e.g. 'USD': 2, 'JPY': 0, 'CLF': 4)
        const currencyMapPattern = /(?:['"]?(?:USD|EUR|RUB|JPY|CLF|BIF|KWD|VND)['"]?\s*:\s*[0-4]\s*,?\s*){2,}/;
        expect(
          content,
          `${file} must not define a private currency-to-decimals dictionary`
        ).not.toMatch(currencyMapPattern);
      }
    });

    it('verifies money-format.ts does not define a private getCurrencyDecimals or query Intl for scale', () => {
      const formatPath = toPosixPath(path.resolve(__dirname, '../src/money-format.ts'));
      const content = fs.readFileSync(formatPath, 'utf-8');

      // Must not define private getCurrencyDecimals
      expect(content).not.toMatch(/function\s+getCurrencyDecimals\b/);
      expect(content).not.toMatch(/const\s+getCurrencyDecimals\s*=/);

      // Must not use resolvedOptions to extract decimals from host Intl
      expect(content).not.toContain('resolvedOptions');

      // Must import getCurrencyDecimals from currency-registry
      expect(content).toMatch(/import\s+.*getCurrencyDecimals.*from\s+['"].*currency-registry/);
    });
  });
});
