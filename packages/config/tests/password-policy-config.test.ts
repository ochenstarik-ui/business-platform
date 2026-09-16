import { describe, it, expect } from 'vitest';
import {
  isOk,
  isErr,
  ValidationError,
  DEFAULT_PASSWORD_POLICY,
  resolvePasswordPolicy,
  type Result,
} from '@krona/core';
import {
  PASSWORD_POLICY_ENV,
  readPasswordPolicyConfig,
} from '../src/index.js';

describe('FND-CFG-16 — password policy configuration parsing and validation', () => {
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): { field: unknown; reason: unknown; [key: string]: unknown } {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('1. Constants and exports', () => {
    it('exports PASSWORD_POLICY_ENV with exact mapping', () => {
      expect(PASSWORD_POLICY_ENV).toEqual({
        minLength: 'PASSWORD_MIN_LENGTH',
        maxLength: 'PASSWORD_MAX_LENGTH',
      });
    });

    it('freezes PASSWORD_POLICY_ENV', () => {
      expect(Object.isFrozen(PASSWORD_POLICY_ENV)).toBe(true);
    });

    it('exports readPasswordPolicyConfig function', () => {
      expect(typeof readPasswordPolicyConfig).toBe('function');
    });
  });

  describe('2. Default values (empty, undefined, whitespace-only env)', () => {
    it('returns exact DEFAULT_PASSWORD_POLICY for empty env object', () => {
      const result = readPasswordPolicyConfig({});
      const policy = expectOk(result);

      expect(policy).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(policy.minLength).toBe(DEFAULT_PASSWORD_POLICY.minLength);
      expect(policy.maxLength).toBe(DEFAULT_PASSWORD_POLICY.maxLength);
      expect(policy.requireLowercase).toBe(DEFAULT_PASSWORD_POLICY.requireLowercase);
      expect(policy.requireUppercase).toBe(DEFAULT_PASSWORD_POLICY.requireUppercase);
      expect(policy.requireDigit).toBe(DEFAULT_PASSWORD_POLICY.requireDigit);
      expect(policy.requireSymbol).toBe(DEFAULT_PASSWORD_POLICY.requireSymbol);
    });

    it('returns exact DEFAULT_PASSWORD_POLICY when env values are undefined', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: undefined,
        PASSWORD_MAX_LENGTH: undefined,
      });
      const policy = expectOk(result);

      expect(policy).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('treats empty strings and whitespace-only strings as absent, falling back to defaults', () => {
      const whitespaceVariants = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        ' \t \r\n ',
        String.fromCharCode(9),
        `  ${String.fromCharCode(9)}  `,
      ];

      for (const val of whitespaceVariants) {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: val,
          PASSWORD_MAX_LENGTH: val,
        });
        const policy = expectOk(result);
        expect(policy).toEqual(DEFAULT_PASSWORD_POLICY);
      }
    });

    it('returns default minLength when only PASSWORD_MAX_LENGTH is specified', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MAX_LENGTH: '50',
      });
      const policy = expectOk(result);
      expect(policy.minLength).toBe(DEFAULT_PASSWORD_POLICY.minLength);
      expect(policy.maxLength).toBe(50);
      expect(policy).toEqual(resolvePasswordPolicy({ minLength: DEFAULT_PASSWORD_POLICY.minLength, maxLength: 50 }));
    });

    it('returns default maxLength when only PASSWORD_MIN_LENGTH is specified', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '10',
      });
      const policy = expectOk(result);
      expect(policy.minLength).toBe(10);
      expect(policy.maxLength).toBe(DEFAULT_PASSWORD_POLICY.maxLength);
      expect(policy).toEqual(resolvePasswordPolicy({ minLength: 10, maxLength: DEFAULT_PASSWORD_POLICY.maxLength }));
    });

    it('returns a frozen PasswordPolicy object', () => {
      const result = readPasswordPolicyConfig({});
      const policy = expectOk(result);
      expect(Object.isFrozen(policy)).toBe(true);
    });
  });

  describe('3. Valid explicit values and conversions', () => {
    it('parses valid custom values within bounds', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '14',
        PASSWORD_MAX_LENGTH: '128',
      });
      const policy = expectOk(result);

      expect(policy.minLength).toBe(14);
      expect(policy.maxLength).toBe(128);
      expect(policy).toEqual(resolvePasswordPolicy({ minLength: 14, maxLength: 128 }));
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '  16  ',
        PASSWORD_MAX_LENGTH: '\t64\n',
      });
      const policy = expectOk(result);

      expect(policy.minLength).toBe(16);
      expect(policy.maxLength).toBe(64);
    });

    it('accepts valid values with a leading plus sign', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '+10',
        PASSWORD_MAX_LENGTH: '+200',
      });
      const policy = expectOk(result);

      expect(policy.minLength).toBe(10);
      expect(policy.maxLength).toBe(200);
    });

    it('accepts trimmed values with leading plus sign', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '  +12  ',
        PASSWORD_MAX_LENGTH: '  +300  ',
      });
      const policy = expectOk(result);

      expect(policy.minLength).toBe(12);
      expect(policy.maxLength).toBe(300);
    });

    it('accepts when minLength is exactly equal to maxLength', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '20',
        PASSWORD_MAX_LENGTH: '20',
      });
      const policy = expectOk(result);

      expect(policy.minLength).toBe(20);
      expect(policy.maxLength).toBe(20);
    });
  });

  describe('4. Boundary values for each field', () => {
    describe('PASSWORD_MIN_LENGTH: [8..128]', () => {
      it('accepts minimum boundary: 8', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '8',
        });
        const policy = expectOk(result);
        expect(policy.minLength).toBe(8);
      });

      it('accepts maximum boundary: 128', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '128',
        });
        const policy = expectOk(result);
        expect(policy.minLength).toBe(128);
      });

      it('rejects below minimum: 7 with invalid_value', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '7',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MIN_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '0',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MIN_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects above maximum: 129 with invalid_value', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '129',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MIN_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('PASSWORD_MAX_LENGTH: [16..1024]', () => {
      it('accepts minimum boundary: 16 (with default minLength 12)', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MAX_LENGTH: '16',
        });
        const policy = expectOk(result);
        expect(policy.maxLength).toBe(16);
      });

      it('accepts minimum boundary: 16 (with minLength 8)', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '8',
          PASSWORD_MAX_LENGTH: '16',
        });
        const policy = expectOk(result);
        expect(policy.minLength).toBe(8);
        expect(policy.maxLength).toBe(16);
      });

      it('accepts maximum boundary: 1024', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MAX_LENGTH: '1024',
        });
        const policy = expectOk(result);
        expect(policy.maxLength).toBe(1024);
      });

      it('rejects below minimum: 15 with invalid_value', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MAX_LENGTH: '15',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MAX_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MAX_LENGTH: '0',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MAX_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects above maximum: 1025 with invalid_value', () => {
        const result = readPasswordPolicyConfig({
          PASSWORD_MAX_LENGTH: '1025',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_MAX_LENGTH');
        expect(details.reason).toBe('invalid_value');
      });
    });
  });

  describe('5. Strict integer parsing', () => {
    const invalidFormatSamples = [
      '12.0',
      '12.5',
      '8.0',
      '16.0',
      '1e1',
      '2e2',
      '0x0c',
      '0x10',
      '0b1000',
      '0o10',
      '12abc',
      'abc12',
      '12 34',
      '-12',
      '-8',
      '-16',
      '-0',
      '+-12',
      '++12',
      '+ 12',
      ' 12 12 ',
      'NaN',
      'Infinity',
      '-Infinity',
      'null',
      'undefined',
      'twelve',
    ];

    describe('Strict parsing for PASSWORD_MIN_LENGTH', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readPasswordPolicyConfig({
            PASSWORD_MIN_LENGTH: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('PASSWORD_MIN_LENGTH');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for PASSWORD_MAX_LENGTH', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readPasswordPolicyConfig({
            PASSWORD_MAX_LENGTH: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('PASSWORD_MAX_LENGTH');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });
  });

  describe('6. Cross-field validation: minLength > maxLength rejected loudly', () => {
    it('rejects when PASSWORD_MIN_LENGTH=100 and PASSWORD_MAX_LENGTH=50 with PASSWORD_MAX_LENGTH invalid_value', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '100',
        PASSWORD_MAX_LENGTH: '50',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MAX_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when minLength exceeds explicit maxLength by 1', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '25',
        PASSWORD_MAX_LENGTH: '24',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MAX_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when explicit minLength exceeds explicit maxLength of 16', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '20',
        PASSWORD_MAX_LENGTH: '16',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MAX_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('does not silently fall back to default values when minLength > maxLength', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '100',
        PASSWORD_MAX_LENGTH: '50',
      });
      // In core resolvePasswordPolicy this would silently return defaults, but here it must error
      expect(isOk(result)).toBe(false);
      expect(isErr(result)).toBe(true);
    });
  });

  describe('7. Order of validation failures', () => {
    it('fails on PASSWORD_MIN_LENGTH when both keys are invalid format', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: 'invalid-min',
        PASSWORD_MAX_LENGTH: 'invalid-max',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MIN_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on PASSWORD_MIN_LENGTH when both keys are out of bounds', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '7',
        PASSWORD_MAX_LENGTH: '15',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MIN_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on PASSWORD_MIN_LENGTH when both keys exceed upper bounds', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '129',
        PASSWORD_MAX_LENGTH: '1025',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MIN_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on PASSWORD_MAX_LENGTH when only PASSWORD_MAX_LENGTH is invalid', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: '12',
        PASSWORD_MAX_LENGTH: 'not-a-number',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_MAX_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readPasswordPolicyConfig({
        PASSWORD_MIN_LENGTH: 'bad',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('8. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origMin = process.env.PASSWORD_MIN_LENGTH;
      const origMax = process.env.PASSWORD_MAX_LENGTH;

      try {
        process.env.PASSWORD_MIN_LENGTH = '999999';
        process.env.PASSWORD_MAX_LENGTH = '999999';

        // An empty passed env must ignore process.env completely and return defaults
        const emptyResult = readPasswordPolicyConfig({});
        const policy = expectOk(emptyResult);
        expect(policy).toEqual(DEFAULT_PASSWORD_POLICY);

        // Explicit parameters must override anything without interference from process.env
        const customResult = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: '16',
          PASSWORD_MAX_LENGTH: '64',
        });
        const customPolicy = expectOk(customResult);
        expect(customPolicy.minLength).toBe(16);
        expect(customPolicy.maxLength).toBe(64);
      } finally {
        if (origMin === undefined) delete process.env.PASSWORD_MIN_LENGTH;
        else process.env.PASSWORD_MIN_LENGTH = origMin;

        if (origMax === undefined) delete process.env.PASSWORD_MAX_LENGTH;
        else process.env.PASSWORD_MAX_LENGTH = origMax;
      }
    });
  });

  describe('9. Successful result matches core resolvePasswordPolicy', () => {
    it('returns policy identical to resolvePasswordPolicy with the given bounds', () => {
      const testCases = [
        { min: '8', max: '16', expectedMin: 8, expectedMax: 16 },
        { min: '12', max: '200', expectedMin: 12, expectedMax: 200 },
        { min: '20', max: '100', expectedMin: 20, expectedMax: 100 },
        { min: '128', max: '1024', expectedMin: 128, expectedMax: 1024 },
      ];

      for (const tc of testCases) {
        const result = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: tc.min,
          PASSWORD_MAX_LENGTH: tc.max,
        });
        const policy = expectOk(result);
        const expected = resolvePasswordPolicy({
          minLength: tc.expectedMin,
          maxLength: tc.expectedMax,
        });
        expect(policy).toEqual(expected);
      }
    });
  });
});
