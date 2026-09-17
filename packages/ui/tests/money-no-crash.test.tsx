import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage, normalizeSpaces } from '@krona/config/i18n';
import {
  DEFAULT_EMPTY_PLACEHOLDER,
  formatMoneyTransport,
  MoneyValue,
  type MoneyErrorHandler,
  type FormatMoneyTransportOptions,
  type MoneyValueProps,
} from '../src/index.js';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

describe('FND-UI-5: Corrupted money amount does not crash display or formatters', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // Corrupted amount inputs mandated by specification
  const corruptedAmounts: Array<{ label: string; value: unknown }> = [
    { label: 'string with dot', value: '123.45' },
    { label: 'string with dot (decimal zero)', value: '0.0' },
    { label: 'string with dot (negative)', value: '-12.34' },
    { label: 'string with comma', value: '123,45' },
    { label: 'string with letters', value: '123abc' },
    { label: 'string with letters only', value: 'foo' },
    { label: 'string with currency letters', value: '100RUB' },
    { label: 'two minus signs at start', value: '--100' },
    { label: 'minus sign inside', value: '-10-0' },
    { label: 'three minus signs', value: '---5' },
    { label: 'space inside string', value: '12 345' },
    { label: 'space inside string (single space)', value: '1 00' },
    { label: 'multiple spaces inside string', value: '10  000' },
    { label: 'number exceeding MAX_SAFE_INTEGER', value: Number.MAX_SAFE_INTEGER + 10 },
    { label: 'number exceeding MAX_SAFE_INTEGER (exact 2^53)', value: 9007199254740992 },
    { label: 'number below MIN_SAFE_INTEGER', value: Number.MIN_SAFE_INTEGER - 10 },
    { label: 'NaN number', value: Number.NaN },
    { label: 'positive infinity', value: Number.POSITIVE_INFINITY },
    { label: 'negative infinity', value: Number.NEGATIVE_INFINITY },
  ];

  // =========================================================================
  // 1. formatMoneyTransport on corrupted amounts
  // =========================================================================
  describe('1. formatMoneyTransport on corrupted amounts', () => {
    it.each(corruptedAmounts)(
      'returns DEFAULT_EMPTY_PLACEHOLDER and does not throw on $label ($value)',
      ({ value }) => {
        let result = '';
        expect(() => {
          result = formatMoneyTransport({
            amount_minor: value as string,
            currency_code: 'RUB',
          });
        }).not.toThrow();

        expect(result).toBe(DEFAULT_EMPTY_PLACEHOLDER);
        expect(result).not.toBe('');
      },
    );

    it('returns DEFAULT_EMPTY_PLACEHOLDER for null, undefined or empty object transport', () => {
      // @ts-expect-error testing invalid argument shapes
      expect(formatMoneyTransport(null)).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      // @ts-expect-error testing invalid argument shapes
      expect(formatMoneyTransport(undefined)).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      // @ts-expect-error testing invalid argument shapes
      expect(formatMoneyTransport({})).toBe(DEFAULT_EMPTY_PLACEHOLDER);
    });

    it('returns DEFAULT_EMPTY_PLACEHOLDER on unknown or empty currency code without crashing', () => {
      // Empty currency code
      let formattedEmpty = '';
      expect(() => {
        formattedEmpty = formatMoneyTransport({
          amount_minor: '1245000',
          currency_code: '',
        });
      }).not.toThrow();
      expect(formattedEmpty).toBeTruthy();
      expect(formattedEmpty).not.toBe('');

      // Unknown currency code
      let formattedUnknown = '';
      expect(() => {
        formattedUnknown = formatMoneyTransport({
          amount_minor: '1245000',
          currency_code: 'XYZ_UNKNOWN',
        });
      }).not.toThrow();
      expect(formattedUnknown).toBeTruthy();
      expect(formattedUnknown).not.toBe('');
    });
  });

  // =========================================================================
  // 2. MoneyValue component on corrupted amounts
  // =========================================================================
  describe('2. MoneyValue component on corrupted amounts', () => {
    it.each(corruptedAmounts)(
      'renders placeholder and does not throw on $label via value prop ($value)',
      ({ value }) => {
        let html = '';
        expect(() => {
          html = renderToStaticMarkup(
            <MoneyValue
              value={{
                amount_minor: value as string,
                currency_code: 'RUB',
              }}
            />,
          );
        }).not.toThrow();

        expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
        expect(html).toContain('krona-empty-value');
        expect(html).not.toContain('krona-money-value');
        expect(html).not.toBe('');
      },
    );

    it.each(corruptedAmounts)(
      'renders placeholder and does not throw on $label via amountMinor prop ($value)',
      ({ value }) => {
        let html = '';
        expect(() => {
          html = renderToStaticMarkup(
            <MoneyValue
              amountMinor={value as string}
              currencyCode="RUB"
            />,
          );
        }).not.toThrow();

        expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
        expect(html).toContain('krona-empty-value');
        expect(html).not.toContain('krona-money-value');
        expect(html).not.toBe('');
      },
    );

    it('renders custom placeholder when corrupted amount is encountered', () => {
      const customNode = <span className="custom-corrupt-fallback">Недоступно</span>;
      const html = renderToStaticMarkup(
        <MoneyValue
          value={{ amount_minor: '123.45', currency_code: 'RUB' }}
          placeholder={customNode}
        />,
      );

      expect(html).toContain('custom-corrupt-fallback');
      expect(html).toContain('Недоступно');
      expect(html).not.toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(html).not.toContain('krona-money-value');
    });

    it('renders default empty placeholder for null or undefined value', () => {
      const htmlNull = renderToStaticMarkup(<MoneyValue value={null} />);
      expect(htmlNull).toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(htmlNull).toContain('krona-empty-value');

      const htmlUndefined = renderToStaticMarkup(<MoneyValue value={undefined} />);
      expect(htmlUndefined).toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(htmlUndefined).toContain('krona-empty-value');
    });
  });

  // =========================================================================
  // 3. Valid amounts preservation & precision guarantees
  // =========================================================================
  describe('3. Valid amounts preservation & arbitrary-precision guarantees', () => {
    it('formats standard valid amounts accurately across locales', async () => {
      // RUB in ru
      const rub = formatMoneyTransport({ amount_minor: '1245000', currency_code: 'RUB' }, { locale: 'ru-RU' });
      expect(normalizeSpaces(rub)).toContain('12 450,00 ₽');

      // USD in en
      await changeLanguage('en');
      const usd = formatMoneyTransport({ amount_minor: '1245000', currency_code: 'USD' }, { locale: 'en-US' });
      expect(normalizeSpaces(usd)).toContain('$12,450.00');

      // JPY in ru
      const jpy = formatMoneyTransport({ amount_minor: '500', currency_code: 'JPY' }, { locale: 'ru-RU' });
      expect(normalizeSpaces(jpy)).toContain('500 ¥');

      // Zero amount
      const zero = formatMoneyTransport({ amount_minor: '0', currency_code: 'RUB' }, { locale: 'ru-RU' });
      expect(normalizeSpaces(zero)).toContain('0,00 ₽');

      // Negative amount
      const neg = formatMoneyTransport({ amount_minor: '-1245000', currency_code: 'RUB' }, { locale: 'ru-RU' });
      expect(normalizeSpaces(neg)).toContain('-12 450,00 ₽');
    });

    it('strictly preserves precision for big integers exceeding Number.MAX_SAFE_INTEGER in formatMoneyTransport', () => {
      // 9_007_199_254_740_992 is 2^53 (exceeds Number.MAX_SAFE_INTEGER = 9007199254740991)
      // With 2 minor units: 900719925474099205 -> 9007199254740992.05
      const bigMinorStr = '900719925474099205';

      const resultStr = formatMoneyTransport(
        { amount_minor: bigMinorStr, currency_code: 'RUB' },
        { locale: 'ru-RU' },
      );
      const textStr = normalizeSpaces(resultStr);

      // Must strictly preserve the exact trailing kopecks (05) and whole part
      expect(textStr).toContain('9 007 199 254 740 992,05 ₽');
      // If converted to Number, precision loss turns it into .00
      expect(textStr).not.toContain('9 007 199 254 740 992,00');

      // Also verify bigint input preservation
      const resultBigInt = formatMoneyTransport(
        { amount_minor: BigInt(bigMinorStr), currency_code: 'RUB' },
        { locale: 'ru-RU' },
      );
      const textBigInt = normalizeSpaces(resultBigInt);
      expect(textBigInt).toContain('9 007 199 254 740 992,05 ₽');
    });

    it('strictly preserves precision for big integers in MoneyValue component', () => {
      const bigMinorStr = '900719925474099205';

      const html = renderToStaticMarkup(
        <MoneyValue
          value={{ amount_minor: bigMinorStr, currency_code: 'RUB' }}
          locale="ru-RU"
        />,
      );
      const text = normalizeSpaces(html);

      expect(text).toContain('9 007 199 254 740 992,05 ₽');
      expect(text).not.toContain('9 007 199 254 740 992,00');
    });
  });

  // =========================================================================
  // 4. Optional error handler callback
  // =========================================================================
  describe('4. Optional error handler callback', () => {
    it.each(corruptedAmounts)(
      'calls onError in formatMoneyTransport exactly once on $label ($value)',
      ({ value }) => {
        const errorHandler = vi.fn<MoneyErrorHandler>();

        const result = formatMoneyTransport(
          { amount_minor: value as string, currency_code: 'RUB' },
          { onError: errorHandler },
        );

        expect(result).toBe(DEFAULT_EMPTY_PLACEHOLDER);
        expect(errorHandler).toHaveBeenCalledTimes(1);

        // Verify handler was called with error and single context object (2 arguments only)
        const firstCallArgs = errorHandler.mock.calls[0];
        expect(firstCallArgs).toBeDefined();
        expect(firstCallArgs.length).toBe(2);
        const [err, ctx] = firstCallArgs;
        expect(err).toBeDefined();
        expect(ctx).toBeDefined();
        expect(ctx?.amount_minor).toBe(value);
        expect(ctx?.currency_code).toBe('RUB');
        const ctxRecord = ctx as Record<string, unknown> | undefined;
        expect(ctxRecord?.amount).toBeUndefined();
        expect(ctxRecord?.amountMinor).toBeUndefined();
        expect(ctxRecord?.currency).toBeUndefined();
      },
    );

    it('calls onError in formatMoneyTransport when passed via options object', () => {
      const errorHandler = vi.fn<MoneyErrorHandler>();
      const options: FormatMoneyTransportOptions = {
        locale: 'ru-RU',
        onError: errorHandler,
      };

      const result = formatMoneyTransport(
        { amount_minor: 'corrupted.123', currency_code: 'RUB' },
        options,
      );

      expect(result).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(errorHandler).toHaveBeenCalledTimes(1);
      const firstCallArgs = errorHandler.mock.calls[0];
      expect(firstCallArgs).toBeDefined();
      expect(firstCallArgs.length).toBe(2);
      expect(firstCallArgs[1]).toEqual({
        amount_minor: 'corrupted.123',
        currency_code: 'RUB',
      });
      const ctxObj = firstCallArgs[1] as Record<string, unknown> | undefined;
      expect(ctxObj?.amount).toBeUndefined();
      expect(ctxObj?.amountMinor).toBeUndefined();
      expect(ctxObj?.currency).toBeUndefined();
    });

    it('does NOT call onError in formatMoneyTransport on valid amounts', () => {
      const errorHandler = vi.fn<MoneyErrorHandler>();

      formatMoneyTransport({ amount_minor: '1245000', currency_code: 'RUB' }, { onError: errorHandler });
      formatMoneyTransport({ amount_minor: '0', currency_code: 'RUB' }, { onError: errorHandler });
      formatMoneyTransport({ amount_minor: '-500', currency_code: 'RUB' }, { onError: errorHandler });
      formatMoneyTransport({ amount_minor: 1245000, currency_code: 'RUB' }, { onError: errorHandler });
      formatMoneyTransport({ amount_minor: 1245000n, currency_code: 'RUB' }, { onError: errorHandler });
      formatMoneyTransport({ amount_minor: '900719925474099205', currency_code: 'RUB' }, { onError: errorHandler });

      expect(errorHandler).not.toHaveBeenCalled();
    });

    it.each(corruptedAmounts)(
      'calls onError in MoneyValue component exactly once on $label ($value)',
      ({ value }) => {
        const errorHandler = vi.fn<MoneyErrorHandler>();

        const html = renderToStaticMarkup(
          <MoneyValue
            value={{ amount_minor: value as string, currency_code: 'RUB' }}
            onError={errorHandler}
          />,
        );

        expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
        expect(errorHandler).toHaveBeenCalledTimes(1);
        const firstCallArgs = errorHandler.mock.calls[0];
        expect(firstCallArgs).toBeDefined();
        expect(firstCallArgs.length).toBe(2);
        expect(firstCallArgs[1]?.amount_minor).toBe(value);
        expect(firstCallArgs[1]?.currency_code).toBe('RUB');
        const ctxObj = firstCallArgs[1] as Record<string, unknown> | undefined;
        expect(ctxObj?.amount).toBeUndefined();
        expect(ctxObj?.amountMinor).toBeUndefined();
        expect(ctxObj?.currency).toBeUndefined();
      },
    );

    it('calls onError in MoneyValue when using amountMinor and currencyCode props', () => {
      const errorHandler = vi.fn<MoneyErrorHandler>();

      const html = renderToStaticMarkup(
        <MoneyValue
          amountMinor="corrupted.value"
          currencyCode="USD"
          onError={errorHandler}
        />,
      );

      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(errorHandler).toHaveBeenCalledTimes(1);
      const firstCallArgs = errorHandler.mock.calls[0];
      expect(firstCallArgs).toBeDefined();
      expect(firstCallArgs.length).toBe(2);
      expect(firstCallArgs[1]?.amount_minor).toBe('corrupted.value');
      expect(firstCallArgs[1]?.currency_code).toBe('USD');
      const ctxObj = firstCallArgs[1] as Record<string, unknown> | undefined;
      expect(ctxObj?.amount).toBeUndefined();
      expect(ctxObj?.amountMinor).toBeUndefined();
      expect(ctxObj?.currency).toBeUndefined();
    });

    it('does not catch or double-invoke when onError itself throws in MoneyValue', () => {
      const throwingHandler = vi.fn(() => {
        throw new Error('user handler threw');
      });

      expect(() => {
        renderToStaticMarkup(
          <MoneyValue
            value={{ amount_minor: 'corrupted', currency_code: 'RUB' }}
            onError={throwingHandler}
          />,
        );
      }).toThrow('user handler threw');

      expect(throwingHandler).toHaveBeenCalledTimes(1);
    });

    it('verifies the caught error object in formatMoneyTransport is not modified with extra properties', () => {
      let capturedError: unknown;
      const errorHandler = vi.fn<MoneyErrorHandler>((err) => {
        capturedError = err;
      });

      formatMoneyTransport(
        { amount_minor: '123.45', currency_code: 'RUB' },
        { onError: errorHandler },
      );

      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(capturedError).toBeDefined();

      const errObj = capturedError as Record<string, unknown>;
      expect(errObj.amount).toBeUndefined();
      expect(errObj.amount_minor).toBeUndefined();
      expect(errObj.amountMinor).toBeUndefined();
      expect(errObj.currency).toBeUndefined();
      expect(errObj.currency_code).toBeUndefined();

      const ownKeys = Object.getOwnPropertyNames(capturedError);
      expect(ownKeys).not.toContain('amount');
      expect(ownKeys).not.toContain('amount_minor');
      expect(ownKeys).not.toContain('amountMinor');
      expect(ownKeys).not.toContain('currency');
      expect(ownKeys).not.toContain('currency_code');
    });

    it('handles frozen error objects without mutating or throwing', () => {
      const frozenError = Object.freeze(new RangeError('custom frozen error'));
      let capturedError: unknown;
      const errorHandler = vi.fn<MoneyErrorHandler>((err) => {
        capturedError = err;
      });

      const badTransport = {
        get amount_minor() {
          throw frozenError;
        },
        currency_code: 'RUB',
      };

      let result = '';
      expect(() => {
        result = formatMoneyTransport(
          badTransport as unknown as { amount_minor: unknown; currency_code?: string },
          { onError: errorHandler },
        );
      }).not.toThrow();

      expect(result).toBe(DEFAULT_EMPTY_PLACEHOLDER);
      expect(errorHandler).toHaveBeenCalledTimes(1);
      expect(capturedError).toBe(frozenError);
    });

    it('allows importing MoneyErrorHandler, FormatMoneyTransportOptions, MoneyValueProps from package entry and passing onError to MoneyValue', () => {
      const errorHandler: MoneyErrorHandler = vi.fn((_error, _context) => {});
      const props: MoneyValueProps = {
        amountMinor: 'corrupted',
        currencyCode: 'RUB',
        onError: errorHandler,
      };

      const html = renderToStaticMarkup(<MoneyValue {...props} />);
      expect(html).toContain(DEFAULT_EMPTY_PLACEHOLDER);
      expect(errorHandler).toHaveBeenCalledTimes(1);
    });

    it('does NOT call onError in MoneyValue on valid amounts', () => {
      const errorHandler = vi.fn<MoneyErrorHandler>();

      renderToStaticMarkup(
        <MoneyValue
          value={{ amount_minor: '1245000', currency_code: 'RUB' }}
          onError={errorHandler}
        />,
      );
      renderToStaticMarkup(
        <MoneyValue
          amountMinor="50000"
          currencyCode="RUB"
          onError={errorHandler}
        />,
      );
      renderToStaticMarkup(
        <MoneyValue
          amountMinor="0"
          currencyCode="RUB"
          onError={errorHandler}
        />,
      );
      renderToStaticMarkup(
        <MoneyValue
          amountMinor={0n}
          currencyCode="RUB"
          onError={errorHandler}
        />,
      );
      renderToStaticMarkup(
        <MoneyValue
          value={{ amount_minor: '900719925474099205', currency_code: 'RUB' }}
          onError={errorHandler}
        />,
      );

      expect(errorHandler).not.toHaveBeenCalled();
    });

    it('does NOT call onError in MoneyValue on absent or intentionally empty values', () => {
      const errorHandler = vi.fn<MoneyErrorHandler>();

      renderToStaticMarkup(<MoneyValue value={null} onError={errorHandler} />);
      renderToStaticMarkup(<MoneyValue value={undefined} onError={errorHandler} />);
      renderToStaticMarkup(<MoneyValue amountMinor="" onError={errorHandler} />);
      renderToStaticMarkup(<MoneyValue amountMinor={null} onError={errorHandler} />);
      renderToStaticMarkup(<MoneyValue amountMinor={undefined} onError={errorHandler} />);

      expect(errorHandler).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 5. Codebase Invariants (No forbidden Number / parseFloat / toFixed)
  // =========================================================================
  describe('5. Codebase Invariants', () => {
    it('verifies toFixed, parseFloat, and Number( are strictly absent in money formatting files', () => {
      const filesToCheck = [
        '../src/value/formatters.ts',
        '../src/components/MoneyValue.tsx',
      ];

      const forbiddenRegex = /toFixed|parseFloat|Number\(/;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = forbiddenRegex.exec(content);
        expect(match, `File ${relPath} must not contain toFixed/parseFloat/Number(`).toBeNull();
      }
    });

    it('verifies onInvalid, onInvalidAmount, and isValidMoneyValue are strictly absent across packages/ui/src', () => {
      const srcDir = resolve(__dirname, '../src');

      function checkDir(dir: string): void {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = resolve(dir, entry.name);
          if (entry.isDirectory()) {
            checkDir(fullPath);
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
            const content = readFileSync(fullPath, 'utf8');
            const forbidden = /\b(onInvalid|onInvalidAmount|isValidMoneyValue)\b/;
            const match = forbidden.exec(content);
            expect(match, `File ${fullPath} must not contain ${match?.[0]}`).toBeNull();
          }
        }
      }

      checkDir(srcDir);
    });

    it('verifies MoneyValueProps is declared exactly once across packages/ui/src', () => {
      const srcDir = resolve(__dirname, '../src');
      let count = 0;

      function scan(dir: string): void {
        const entries = readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = resolve(dir, entry.name);
          if (entry.isDirectory()) {
            scan(fullPath);
          } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
            const content = readFileSync(fullPath, 'utf8');
            const matches = content.match(/\b(?:interface|type)\s+MoneyValueProps\b/g);
            if (matches) {
              count += matches.length;
            }
          }
        }
      }

      scan(srcDir);
      expect(count).toBe(1);
    });

    it('verifies package entry exports MoneyErrorHandler, FormatMoneyTransportOptions, and MoneyValueProps with onError', () => {
      const indexPath = resolve(__dirname, '../src/index.ts');
      const indexContent = readFileSync(indexPath, 'utf8');
      expect(indexContent).toMatch(/\bexport\s+(?:type\s+)?\{[^}]*\bMoneyErrorHandler\b/);
      expect(indexContent).toMatch(/\bexport\s+(?:type\s+)?\{[^}]*\bFormatMoneyTransportOptions\b/);
      expect(indexContent).toMatch(/\bexport\s+(?:type\s+)?\{[^}]*\bMoneyValueProps\b/);

      const typesPath = resolve(__dirname, '../src/value/types.ts');
      const rawTypesContent = readFileSync(typesPath, 'utf8');
      const typesContentWithoutComments = rawTypesContent.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(typesContentWithoutComments).toMatch(/interface\s+MoneyValueProps\b[\s\S]*?\bonError\s*\?:/);
    });
  });
});
