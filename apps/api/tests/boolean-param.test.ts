import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { parseBooleanParam, type ParseBooleanParamOptions } from '../src/boolean-param.js';

describe('parseBooleanParam unit tests (API-14)', () => {
  describe('Surface, signatures and Result contract (Requirement 7)', () => {
    it('is exported as a function', () => {
      expect(typeof parseBooleanParam).toBe('function');
    });

    it('returns an Ok Result object for valid boolean representation', () => {
      const result = parseBooleanParam('true');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe(true);
      }
    });

    it('returns an Err Result with ValidationError for invalid representation', () => {
      const result = parseBooleanParam('invalid_value');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('never throws exceptions on unexpected or malformed inputs', () => {
      expect(() => parseBooleanParam(undefined)).not.toThrow();
      expect(() => parseBooleanParam('')).not.toThrow();
      expect(() => parseBooleanParam('   ')).not.toThrow();
      expect(() => parseBooleanParam([])).not.toThrow();
      expect(() => parseBooleanParam([''])).not.toThrow();
      expect(() => parseBooleanParam(['   '])).not.toThrow();
      expect(() => parseBooleanParam(['true', 'false'])).not.toThrow();
      expect(() => parseBooleanParam('unexpected-garbage')).not.toThrow();
      expect(() => parseBooleanParam('a'.repeat(50000))).not.toThrow();
      expect(() => parseBooleanParam(undefined, { field: 'test', default: true })).not.toThrow();
    });
  });

  describe('Requirement 1: Absent, empty, or whitespace-only raw', () => {
    describe('Without default specified -> err(ValidationError { field, reason: "missing" })', () => {
      it('returns missing error when raw is undefined', () => {
        const result = parseBooleanParam(undefined);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'missing',
          });
        }
      });

      it('returns missing error when raw is an empty string', () => {
        const result = parseBooleanParam('');
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'missing',
          });
        }
      });

      it('returns missing error when raw contains only spaces', () => {
        const result = parseBooleanParam('   ');
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'missing',
          });
        }
      });

      it('returns missing error for various whitespace characters (tabs, newlines)', () => {
        const whitespaceInputs = ['\t', '\n', '\r\n', ' \t \n \r\n '];
        for (const input of whitespaceInputs) {
          const result = parseBooleanParam(input);
          expect(isErr(result), `expected whitespace input ${JSON.stringify(input)} to fail with missing`).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({
              field: 'param',
              reason: 'missing',
            });
          }
        }
      });

      it('returns missing error when raw is an empty array', () => {
        const result = parseBooleanParam([]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'missing',
          });
        }
      });

      it('returns missing error when raw is an array whose first element is empty or whitespace', () => {
        const arrayInputs = [[''], ['   '], ['\t\n']];
        for (const input of arrayInputs) {
          const result = parseBooleanParam(input);
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({
              field: 'param',
              reason: 'missing',
            });
          }
        }
      });
    });

    describe('With default specified -> ok(default)', () => {
      it('returns ok(true) when raw is undefined and default is true', () => {
        const result = parseBooleanParam(undefined, { default: true });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(true);
        }
      });

      it('returns ok(false) when raw is undefined and default is false', () => {
        const result = parseBooleanParam(undefined, { default: false });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(default) when raw is empty string', () => {
        const trueResult = parseBooleanParam('', { default: true });
        expect(isOk(trueResult)).toBe(true);
        if (trueResult.ok) {
          expect(trueResult.value).toBe(true);
        }

        const falseResult = parseBooleanParam('', { default: false });
        expect(isOk(falseResult)).toBe(true);
        if (falseResult.ok) {
          expect(falseResult.value).toBe(false);
        }
      });

      it('returns ok(default) when raw contains only whitespace', () => {
        const trueResult = parseBooleanParam('   \t\n  ', { default: true });
        expect(isOk(trueResult)).toBe(true);
        if (trueResult.ok) {
          expect(trueResult.value).toBe(true);
        }

        const falseResult = parseBooleanParam('   \t\n  ', { default: false });
        expect(isOk(falseResult)).toBe(true);
        if (falseResult.ok) {
          expect(falseResult.value).toBe(false);
        }
      });

      it('returns ok(default) when raw is empty array', () => {
        const trueResult = parseBooleanParam([], { default: true });
        expect(isOk(trueResult)).toBe(true);
        if (trueResult.ok) {
          expect(trueResult.value).toBe(true);
        }

        const falseResult = parseBooleanParam([], { default: false });
        expect(isOk(falseResult)).toBe(true);
        if (falseResult.ok) {
          expect(falseResult.value).toBe(false);
        }
      });

      it('returns ok(default) when raw is array with empty/whitespace first element', () => {
        const trueResult = parseBooleanParam(['', 'true'], { default: true });
        expect(isOk(trueResult)).toBe(true);
        if (trueResult.ok) {
          expect(trueResult.value).toBe(true);
        }

        const falseResult = parseBooleanParam(['   ', 'false'], { default: false });
        expect(isOk(falseResult)).toBe(true);
        if (falseResult.ok) {
          expect(falseResult.value).toBe(false);
        }
      });
    });
  });

  describe('Requirement 2: Truthy representations -> ok(true)', () => {
    it('parses literal "true", "1", "yes", "on" as true', () => {
      const truthy = ['true', '1', 'yes', 'on'];
      for (const val of truthy) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected "${val}" to be parsed as ok(true)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(true);
        }
      }
    });

    it('parses truthy values case-insensitively', () => {
      const variations = [
        'TRUE',
        'True',
        'tRuE',
        'TrUe',
        'YES',
        'Yes',
        'yEs',
        'YeS',
        'ON',
        'On',
        'oN',
      ];
      for (const val of variations) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected "${val}" to be parsed as ok(true)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(true);
        }
      }
    });

    it('trims leading and trailing whitespace around truthy values', () => {
      const paddedTruthy = [
        '  true  ',
        '\ttrue\n',
        ' 1 ',
        '   1\t',
        '  yes  ',
        '\r\nYES\t',
        '  on  ',
        '\t\nON\r\n',
      ];
      for (const val of paddedTruthy) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected padded "${val}" to be parsed as ok(true)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(true);
        }
      }
    });
  });

  describe('Requirement 3: Falsy representations -> ok(false)', () => {
    it('parses literal "false", "0", "no", "off" as false', () => {
      const falsy = ['false', '0', 'no', 'off'];
      for (const val of falsy) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected "${val}" to be parsed as ok(false)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      }
    });

    it('parses falsy values case-insensitively', () => {
      const variations = [
        'FALSE',
        'False',
        'FaLsE',
        'fAlSe',
        'NO',
        'No',
        'nO',
        'OFF',
        'Off',
        'oFf',
        'ofF',
      ];
      for (const val of variations) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected "${val}" to be parsed as ok(false)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      }
    });

    it('trims leading and trailing whitespace around falsy values', () => {
      const paddedFalsy = [
        '  false  ',
        '\tfalse\n',
        ' 0 ',
        '   0\t',
        '  no  ',
        '\r\nNO\t',
        '  off  ',
        '\t\nOFF\r\n',
      ];
      for (const val of paddedFalsy) {
        const result = parseBooleanParam(val);
        expect(isOk(result), `expected padded "${val}" to be parsed as ok(false)`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      }
    });
  });

  describe('Requirement 4: Invalid boolean values -> err(ValidationError { reason: "invalid_boolean" })', () => {
    const invalidValues = [
      'maybe',
      '2',
      '-1',
      '100',
      'truth',
      'lie',
      'none',
      'null',
      'undefined',
      'f',
      't',
      'y',
      'n',
      'true1',
      '1true',
      '0false',
      'false0',
      'enabled',
      'disabled',
      'active',
      'inactive',
      'tru',
      'fal',
      'yess',
      'noo',
      'onn',
      'of',
      'true false',
      'yes no',
      '1 0',
      '{}',
      '[]',
      'NaN',
    ];

    it('rejects unrecognized strings with invalid_boolean error', () => {
      for (const val of invalidValues) {
        const result = parseBooleanParam(val);
        expect(isErr(result), `expected "${val}" to be rejected as invalid_boolean`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'invalid_boolean',
          });
        }
      }
    });

    it('does NOT fallback to default when raw value is present but invalid', () => {
      const invalidWithDefaults: Array<{ raw: string; opts: ParseBooleanParamOptions }> = [
        { raw: 'maybe', opts: { default: true } },
        { raw: 'maybe', opts: { default: false } },
        { raw: '2', opts: { default: true } },
        { raw: '2', opts: { default: false } },
        { raw: '-1', opts: { default: true } },
        { raw: 'disabled', opts: { default: true } },
      ];

      for (const { raw, opts } of invalidWithDefaults) {
        const result = parseBooleanParam(raw, opts);
        expect(isErr(result), `expected invalid "${raw}" with default to still return error`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'param',
            reason: 'invalid_boolean',
          });
        }
      }
    });
  });

  describe('Requirement 5: Array handling (repeated query parameter)', () => {
    it('evaluates only the first element when array contains multiple values', () => {
      // First is true, second is false -> true
      const res1 = parseBooleanParam(['true', 'false']);
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe(true);
      }

      // First is false, second is true -> false
      const res2 = parseBooleanParam(['false', 'true']);
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe(false);
      }

      // First is 1, second is 0 -> true
      const res3 = parseBooleanParam(['1', '0']);
      expect(isOk(res3)).toBe(true);
      if (res3.ok) {
        expect(res3.value).toBe(true);
      }

      // First is 0, second is 1 -> false
      const res4 = parseBooleanParam(['0', '1']);
      expect(isOk(res4)).toBe(true);
      if (res4.ok) {
        expect(res4.value).toBe(false);
      }

      // First is yes, second is no -> true
      const res5 = parseBooleanParam(['yes', 'no']);
      expect(isOk(res5)).toBe(true);
      if (res5.ok) {
        expect(res5.value).toBe(true);
      }

      // First is no, second is yes -> false
      const res6 = parseBooleanParam(['no', 'yes']);
      expect(isOk(res6)).toBe(true);
      if (res6.ok) {
        expect(res6.value).toBe(false);
      }

      // First is on, second is off -> true
      const res7 = parseBooleanParam(['on', 'off']);
      expect(isOk(res7)).toBe(true);
      if (res7.ok) {
        expect(res7.value).toBe(true);
      }

      // First is off, second is on -> false
      const res8 = parseBooleanParam(['off', 'on']);
      expect(isOk(res8)).toBe(true);
      if (res8.ok) {
        expect(res8.value).toBe(false);
      }
    });

    it('ignores invalid subsequent elements if the first element is valid', () => {
      const res1 = parseBooleanParam(['true', 'garbage', 'invalid']);
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe(true);
      }

      const res2 = parseBooleanParam(['false', 'garbage', 'invalid']);
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe(false);
      }
    });

    it('rejects if the first element is invalid even if later elements are valid', () => {
      const res = parseBooleanParam(['maybe', 'true', '1']);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({
          field: 'param',
          reason: 'invalid_boolean',
        });
      }
    });

    it('handles whitespace trimming and casing on first array element', () => {
      const res1 = parseBooleanParam(['  TRUE  ', 'false']);
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe(true);
      }

      const res2 = parseBooleanParam(['  FALSE  ', 'true']);
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe(false);
      }
    });
  });

  describe('Requirement 6: field name configuration and raw input leakage protection', () => {
    it('defaults field name to "param" in missing error when opts is undefined or field not set', () => {
      const res1 = parseBooleanParam(undefined);
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details?.field).toBe('param');
      }

      const res2 = parseBooleanParam(undefined, {});
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details?.field).toBe('param');
      }
    });

    it('defaults field name to "param" in invalid_boolean error when opts is undefined or field not set', () => {
      const res1 = parseBooleanParam('bad_value');
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details?.field).toBe('param');
      }

      const res2 = parseBooleanParam('bad_value', {});
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details?.field).toBe('param');
      }
    });

    it('uses custom field name in missing error when provided', () => {
      const res1 = parseBooleanParam(undefined, { field: 'includeArchived' });
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({
          field: 'includeArchived',
          reason: 'missing',
        });
      }

      const res2 = parseBooleanParam('', { field: 'is_active' });
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({
          field: 'is_active',
          reason: 'missing',
        });
      }
    });

    it('uses custom field name in invalid_boolean error when provided', () => {
      const res1 = parseBooleanParam('not_a_bool', { field: 'includeArchived' });
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({
          field: 'includeArchived',
          reason: 'invalid_boolean',
        });
      }

      const res2 = parseBooleanParam(['invalid'], { field: 'dryRun' });
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({
          field: 'dryRun',
          reason: 'invalid_boolean',
        });
      }
    });

    it('does NOT reflect raw input in error details (Requirement 6)', () => {
      const sensitiveRaw = 'super_secret_raw_password_value';
      const res = parseBooleanParam(sensitiveRaw, { field: 'auth_flag' });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        const details = res.error.details as Record<string, unknown>;
        expect(details).toEqual({
          field: 'auth_flag',
          reason: 'invalid_boolean',
        });

        // Ensure raw string is nowhere in error details keys or values
        const detailsString = JSON.stringify(details);
        expect(detailsString).not.toContain(sensitiveRaw);
        expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
      }
    });
  });
});
