import { describe, it, expect, afterEach } from 'vitest';
import { ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { readEnvInt, readEnvBool, readEnvList } from '../src/index.js';

describe('CFG-3: Typed env getters (readEnvInt, readEnvBool, readEnvList)', () => {
  const MANAGED_KEYS: string[] = [];

  function setEnv(key: string, value: string): void {
    process.env[key] = value;
    if (!MANAGED_KEYS.includes(key)) {
      MANAGED_KEYS.push(key);
    }
  }

  function clearEnv(key: string): void {
    delete process.env[key];
  }

  afterEach(() => {
    for (const key of MANAGED_KEYS) {
      delete process.env[key];
    }
    MANAGED_KEYS.length = 0;
  });

  // Helper type guard
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error(`Expected ok result, got error: ${result.error}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error(`Expected error result, got value: ${result.value}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  describe('readEnvInt', () => {
    const KEY = 'TEST_CFG3_INT_VAR';

    describe('integer parsing', () => {
      it('parses positive integers', () => {
        setEnv(KEY, '42');
        const res = readEnvInt(KEY);
        expect(expectOk(res)).toBe(42);

        setEnv(KEY, '8080');
        expect(expectOk(readEnvInt(KEY))).toBe(8080);

        setEnv(KEY, '+123');
        expect(expectOk(readEnvInt(KEY))).toBe(123);
      });

      it('parses zero', () => {
        setEnv(KEY, '0');
        expect(expectOk(readEnvInt(KEY))).toBe(0);

        setEnv(KEY, '-0');
        expect(expectOk(readEnvInt(KEY))).toBe(0);
      });

      it('parses negative integers', () => {
        setEnv(KEY, '-1');
        expect(expectOk(readEnvInt(KEY))).toBe(-1);

        setEnv(KEY, '-999');
        expect(expectOk(readEnvInt(KEY))).toBe(-999);
      });

      it('parses integers with surrounding whitespace', () => {
        setEnv(KEY, '  100  ');
        expect(expectOk(readEnvInt(KEY))).toBe(100);

        setEnv(KEY, '\t-50\n');
        expect(expectOk(readEnvInt(KEY))).toBe(-50);
      });

      it('handles safe integer boundaries', () => {
        setEnv(KEY, String(Number.MAX_SAFE_INTEGER));
        expect(expectOk(readEnvInt(KEY))).toBe(Number.MAX_SAFE_INTEGER);

        setEnv(KEY, String(Number.MIN_SAFE_INTEGER));
        expect(expectOk(readEnvInt(KEY))).toBe(Number.MIN_SAFE_INTEGER);
      });
    });

    describe('non-integer and non-numeric validation', () => {
      it('rejects floating point numbers with ValidationError', () => {
        const floatCases = ['1.5', '0.1', '-3.14', '42.0', '.5', '10.'];
        for (const val of floatCases) {
          setEnv(KEY, val);
          const res = readEnvInt(KEY);
          const err = expectError(res);
          expect(err.name).toBe('ValidationError');
        }
      });

      it('rejects alphanumeric and string garbage with ValidationError', () => {
        const garbageCases = ['abc', '42px', '123abc', '0x10', 'foo', 'NaN', 'Infinity', '-Infinity', 'true', 'null'];
        for (const val of garbageCases) {
          setEnv(KEY, val);
          const res = readEnvInt(KEY);
          const err = expectError(res);
          expect(err.name).toBe('ValidationError');
        }
      });

      it('rejects empty string and whitespace-only string with ValidationError', () => {
        setEnv(KEY, '');
        expectError(readEnvInt(KEY));

        setEnv(KEY, '   ');
        expectError(readEnvInt(KEY));
      });
    });

    describe('min and max bounds (no clamping)', () => {
      it('accepts values within min bound', () => {
        setEnv(KEY, '10');
        expect(expectOk(readEnvInt(KEY, { min: 10 }))).toBe(10);

        setEnv(KEY, '11');
        expect(expectOk(readEnvInt(KEY, { min: 10 }))).toBe(11);
      });

      it('rejects values below min bound with ValidationError (does not clamp)', () => {
        setEnv(KEY, '9');
        const res = readEnvInt(KEY, { min: 10 });
        expectError(res);
      });

      it('accepts values within max bound', () => {
        setEnv(KEY, '100');
        expect(expectOk(readEnvInt(KEY, { max: 100 }))).toBe(100);

        setEnv(KEY, '99');
        expect(expectOk(readEnvInt(KEY, { max: 100 }))).toBe(99);
      });

      it('rejects values above max bound with ValidationError (does not clamp)', () => {
        setEnv(KEY, '101');
        const res = readEnvInt(KEY, { max: 100 });
        expectError(res);
      });

      it('respects combined min and max bounds', () => {
        const opts = { min: 1024, max: 65535 };

        setEnv(KEY, '1024');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(1024);

        setEnv(KEY, '3000');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(3000);

        setEnv(KEY, '65535');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(65535);

        setEnv(KEY, '1023');
        expectError(readEnvInt(KEY, opts));

        setEnv(KEY, '65536');
        expectError(readEnvInt(KEY, opts));
      });

      it('works with negative bounds', () => {
        const opts = { min: -100, max: -10 };

        setEnv(KEY, '-50');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(-50);

        setEnv(KEY, '-100');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(-100);

        setEnv(KEY, '-10');
        expect(expectOk(readEnvInt(KEY, opts))).toBe(-10);

        setEnv(KEY, '-101');
        expectError(readEnvInt(KEY, opts));

        setEnv(KEY, '-9');
        expectError(readEnvInt(KEY, opts));

        setEnv(KEY, '0');
        expectError(readEnvInt(KEY, opts));
      });
    });

    describe('missing variable and default fallback', () => {
      it('returns ValidationError when variable is absent and no default provided', () => {
        clearEnv(KEY);
        const res = readEnvInt(KEY);
        expectError(res);
      });

      it('returns default value when variable is absent', () => {
        clearEnv(KEY);
        const res = readEnvInt(KEY, { default: 3000 });
        expect(expectOk(res)).toBe(3000);
      });

      it('correctly handles zero as default value', () => {
        clearEnv(KEY);
        const res = readEnvInt(KEY, { default: 0 });
        expect(expectOk(res)).toBe(0);
      });

      it('correctly handles negative default value', () => {
        clearEnv(KEY);
        const res = readEnvInt(KEY, { default: -5 });
        expect(expectOk(res)).toBe(-5);
      });

      it('prefers existing env value over default', () => {
        setEnv(KEY, '8080');
        const res = readEnvInt(KEY, { default: 3000 });
        expect(expectOk(res)).toBe(8080);
      });

      it('returns error when env value is invalid even if default is provided', () => {
        setEnv(KEY, 'invalid');
        const res = readEnvInt(KEY, { default: 3000 });
        expectError(res);
      });

      it('returns default value when variable is empty string or whitespace-only (FND-CFG-12)', () => {
        setEnv(KEY, '');
        const resEmpty = readEnvInt(KEY, { default: 3000 });
        expect(expectOk(resEmpty)).toBe(3000);

        setEnv(KEY, '   ');
        const resWs = readEnvInt(KEY, { default: 3000 });
        expect(expectOk(resWs)).toBe(3000);

        setEnv(KEY, String.fromCharCode(9));
        const resTab = readEnvInt(KEY, { default: 3000 });
        expect(expectOk(resTab)).toBe(3000);
      });
    });

    describe('safety', () => {
      it('never throws exceptions', () => {
        clearEnv(KEY);
        expect(() => readEnvInt(KEY)).not.toThrow();

        setEnv(KEY, 'not-a-number');
        expect(() => readEnvInt(KEY)).not.toThrow();

        setEnv(KEY, '999999');
        expect(() => readEnvInt(KEY, { max: 100 })).not.toThrow();
      });
    });
  });

  describe('readEnvBool', () => {
    const KEY = 'TEST_CFG3_BOOL_VAR';

    describe('truthy values (case-insensitive)', () => {
      const truthyCases = [
        'true', 'True', 'TRUE', 'tRuE',
        '1',
        'yes', 'Yes', 'YES', 'yEs',
        'on', 'On', 'ON', 'oN',
      ];

      for (const val of truthyCases) {
        it(`parses "${val}" as true`, () => {
          setEnv(KEY, val);
          const res = readEnvBool(KEY);
          expect(expectOk(res)).toBe(true);
        });
      }
    });

    describe('falsy values (case-insensitive)', () => {
      const falsyCases = [
        'false', 'False', 'FALSE', 'fAlSe',
        '0',
        'no', 'No', 'NO', 'nO',
        'off', 'Off', 'OFF', 'oFf',
      ];

      for (const val of falsyCases) {
        it(`parses "${val}" as false`, () => {
          setEnv(KEY, val);
          const res = readEnvBool(KEY);
          expect(expectOk(res)).toBe(false);
        });
      }
    });

    describe('whitespace trimming for booleans', () => {
      it('parses values with surrounding whitespace', () => {
        setEnv(KEY, '  true  ');
        expect(expectOk(readEnvBool(KEY))).toBe(true);

        setEnv(KEY, '\t0\n');
        expect(expectOk(readEnvBool(KEY))).toBe(false);

        setEnv(KEY, '  yes  ');
        expect(expectOk(readEnvBool(KEY))).toBe(true);

        setEnv(KEY, '  off  ');
        expect(expectOk(readEnvBool(KEY))).toBe(false);
      });
    });

    describe('invalid boolean strings', () => {
      const invalidCases = [
        '2', '-1', '10', 'enable', 'enabled', 'disable', 'disabled',
        'y', 'n', 't', 'f', 'true1', 'false0', 'yes please',
        'abc', 'null', 'undefined', '', '   ',
      ];

      for (const val of invalidCases) {
        it(`rejects "${val}" with ValidationError`, () => {
          setEnv(KEY, val);
          const res = readEnvBool(KEY);
          const err = expectError(res);
          expect(err.name).toBe('ValidationError');
        });
      }
    });

    describe('missing variable and default fallback', () => {
      it('returns ValidationError when variable is absent and no default provided', () => {
        clearEnv(KEY);
        const res = readEnvBool(KEY);
        expectError(res);
      });

      it('returns default true when variable is absent', () => {
        clearEnv(KEY);
        const res = readEnvBool(KEY, { default: true });
        expect(expectOk(res)).toBe(true);
      });

      it('returns default false when variable is absent', () => {
        clearEnv(KEY);
        const res = readEnvBool(KEY, { default: false });
        expect(expectOk(res)).toBe(false);
      });

      it('prefers existing env value over default', () => {
        setEnv(KEY, 'false');
        const res = readEnvBool(KEY, { default: true });
        expect(expectOk(res)).toBe(false);

        setEnv(KEY, 'yes');
        const res2 = readEnvBool(KEY, { default: false });
        expect(expectOk(res2)).toBe(true);
      });

      it('returns error when env value is invalid even if default is provided', () => {
        setEnv(KEY, 'invalid');
        const res = readEnvBool(KEY, { default: true });
        expectError(res);
      });
    });

    describe('safety', () => {
      it('never throws exceptions', () => {
        clearEnv(KEY);
        expect(() => readEnvBool(KEY)).not.toThrow();

        setEnv(KEY, 'not-a-bool');
        expect(() => readEnvBool(KEY)).not.toThrow();
      });
    });
  });

  describe('readEnvList', () => {
    const KEY = 'TEST_CFG3_LIST_VAR';

    describe('default separator (comma)', () => {
      it('splits values by comma', () => {
        setEnv(KEY, 'a,b,c');
        const res = readEnvList(KEY);
        expect(expectOk(res)).toEqual(['a', 'b', 'c']);
      });

      it('handles single item without separator', () => {
        setEnv(KEY, 'single');
        const res = readEnvList(KEY);
        expect(expectOk(res)).toEqual(['single']);
      });

      it('trims whitespace around elements', () => {
        setEnv(KEY, ' a , b , c ');
        const res = readEnvList(KEY);
        expect(expectOk(res)).toEqual(['a', 'b', 'c']);

        setEnv(KEY, '  alpha  ,  beta  ');
        expect(expectOk(readEnvList(KEY))).toEqual(['alpha', 'beta']);
      });

      it('discards empty elements', () => {
        setEnv(KEY, 'a,,b,,,c');
        const res = readEnvList(KEY);
        expect(expectOk(res)).toEqual(['a', 'b', 'c']);

        setEnv(KEY, ',a,b,');
        expect(expectOk(readEnvList(KEY))).toEqual(['a', 'b']);

        setEnv(KEY, ' , a ,  , b , ');
        expect(expectOk(readEnvList(KEY))).toEqual(['a', 'b']);
      });
    });

    describe('custom separator', () => {
      it('splits by custom single character separator', () => {
        setEnv(KEY, 'host1:host2:host3');
        const res = readEnvList(KEY, { separator: ':' });
        expect(expectOk(res)).toEqual(['host1', 'host2', 'host3']);

        setEnv(KEY, 'tag1; tag2; tag3');
        const res2 = readEnvList(KEY, { separator: ';' });
        expect(expectOk(res2)).toEqual(['tag1', 'tag2', 'tag3']);

        setEnv(KEY, 'one|two|three');
        const res3 = readEnvList(KEY, { separator: '|' });
        expect(expectOk(res3)).toEqual(['one', 'two', 'three']);
      });

      it('splits by multi-character separator', () => {
        setEnv(KEY, 'alpha::beta::gamma');
        const res = readEnvList(KEY, { separator: '::' });
        expect(expectOk(res)).toEqual(['alpha', 'beta', 'gamma']);

        setEnv(KEY, 'a -- b -- c');
        const res2 = readEnvList(KEY, { separator: '--' });
        expect(expectOk(res2)).toEqual(['a', 'b', 'c']);
      });

      it('discards empty elements with custom separator', () => {
        setEnv(KEY, ':host1::host2:');
        const res = readEnvList(KEY, { separator: ':' });
        expect(expectOk(res)).toEqual(['host1', 'host2']);
      });
    });

    describe('empty string behavior', () => {
      it('returns ValidationError for empty string without default (FND-CFG-12: treated as missing)', () => {
        setEnv(KEY, '');
        const res = readEnvList(KEY);
        expectError(res);
      });

      it('returns ValidationError for whitespace-only string without default (FND-CFG-12: treated as missing)', () => {
        setEnv(KEY, '   ');
        const res = readEnvList(KEY);
        expectError(res);
      });

      it('returns empty array for separator-only string without default', () => {
        setEnv(KEY, ',,,');
        const res = readEnvList(KEY);
        expect(expectOk(res)).toEqual([]);

        setEnv(KEY, ' ,  , ');
        expect(expectOk(readEnvList(KEY))).toEqual([]);
      });

      it('handles empty string with default provided', () => {
        setEnv(KEY, '');
        const defaultList = ['def1', 'def2'];
        const res = readEnvList(KEY, { default: defaultList });
        // According to spec: "пустая строка → пустой список (или дефолт)"
        const val = expectOk(res);
        expect(val === defaultList || (Array.isArray(val) && (val.length === 0 || val.join(',') === 'def1,def2'))).toBe(true);
      });
    });

    describe('missing variable and default fallback', () => {
      it('returns ValidationError when variable is absent and no default provided', () => {
        clearEnv(KEY);
        const res = readEnvList(KEY);
        expectError(res);
      });

      it('returns default array when variable is absent', () => {
        clearEnv(KEY);
        const defaultItems = ['admin', 'manager'];
        const res = readEnvList(KEY, { default: defaultItems });
        expect(expectOk(res)).toEqual(['admin', 'manager']);
      });

      it('returns empty default array when variable is absent', () => {
        clearEnv(KEY);
        const res = readEnvList(KEY, { default: [] });
        expect(expectOk(res)).toEqual([]);
      });

      it('prefers existing env value over default', () => {
        setEnv(KEY, 'custom,values');
        const res = readEnvList(KEY, { default: ['def1', 'def2'] });
        expect(expectOk(res)).toEqual(['custom', 'values']);
      });

      it('does not mutate the provided default array', () => {
        clearEnv(KEY);
        const defaultItems = Object.freeze(['immutable1', 'immutable2']);
        const res = readEnvList(KEY, { default: defaultItems });
        const val = expectOk(res);
        expect(val).toEqual(['immutable1', 'immutable2']);
      });
    });

    describe('safety', () => {
      it('never throws exceptions', () => {
        clearEnv(KEY);
        expect(() => readEnvList(KEY)).not.toThrow();

        setEnv(KEY, '');
        expect(() => readEnvList(KEY)).not.toThrow();

        setEnv(KEY, 'a,b,c');
        expect(() => readEnvList(KEY, { separator: ',' })).not.toThrow();
      });
    });
  });
});
