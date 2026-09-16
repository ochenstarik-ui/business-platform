import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  LOGIN_THROTTLE_ENV,
  readLoginThrottleConfig,
  type LoginThrottleConfig,
} from '../src/index.js';

describe('FND-CFG-19 — login throttle configuration parsing and validation', () => {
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

  const DEFAULT_ATTEMPT_THRESHOLD = 5;
  const DEFAULT_ATTEMPT_WINDOW_MS = 900_000;
  const DEFAULT_BASE_DELAY_MS = 250;
  const DEFAULT_MAXIMUM_DELAY_MS = 8_000;
  const DEFAULT_MINIMUM_RESPONSE_MS = 250;

  describe('1. Constants and exports', () => {
    it('exports LOGIN_THROTTLE_ENV with exact mapping', () => {
      expect(LOGIN_THROTTLE_ENV).toEqual({
        attemptThreshold: 'AUTH_ATTEMPT_THRESHOLD',
        attemptWindowMs: 'AUTH_ATTEMPT_WINDOW_MS',
        baseDelayMs: 'AUTH_BASE_DELAY_MS',
        maximumDelayMs: 'AUTH_MAX_DELAY_MS',
        minimumResponseMs: 'AUTH_MIN_RESPONSE_MS',
      });
    });

    it('freezes LOGIN_THROTTLE_ENV', () => {
      expect(Object.isFrozen(LOGIN_THROTTLE_ENV)).toBe(true);
    });

    it('exports readLoginThrottleConfig as a function', () => {
      expect(typeof readLoginThrottleConfig).toBe('function');
    });

    it('returns config satisfying LoginThrottleConfig type structure', () => {
      const result = readLoginThrottleConfig({});
      const config: LoginThrottleConfig = expectOk(result);
      expect(typeof config.attemptThreshold).toBe('number');
      expect(typeof config.attemptWindowMs).toBe('number');
      expect(typeof config.baseDelayMs).toBe('number');
      expect(typeof config.maximumDelayMs).toBe('number');
      expect(typeof config.minimumResponseMs).toBe('number');
    });
  });

  describe('2. Default values (empty, undefined, null, whitespace-only env)', () => {
    it('returns default values for empty env object', () => {
      const result = readLoginThrottleConfig({});
      const config = expectOk(result);

      expect(config.attemptThreshold).toBe(DEFAULT_ATTEMPT_THRESHOLD);
      expect(config.attemptWindowMs).toBe(DEFAULT_ATTEMPT_WINDOW_MS);
      expect(config.baseDelayMs).toBe(DEFAULT_BASE_DELAY_MS);
      expect(config.maximumDelayMs).toBe(DEFAULT_MAXIMUM_DELAY_MS);
      expect(config.minimumResponseMs).toBe(DEFAULT_MINIMUM_RESPONSE_MS);
    });

    it('default values match exact numbers 5, 900000, 250, 8000, 250 from API', () => {
      const result = readLoginThrottleConfig({});
      const config = expectOk(result);

      expect(config.attemptThreshold).toBe(5);
      expect(config.attemptWindowMs).toBe(900000);
      expect(config.baseDelayMs).toBe(250);
      expect(config.maximumDelayMs).toBe(8000);
      expect(config.minimumResponseMs).toBe(250);
    });

    it('detects ±1 mutations on all five default values', () => {
      const result = readLoginThrottleConfig({});
      const config = expectOk(result);

      expect(config.attemptThreshold).not.toBe(4);
      expect(config.attemptThreshold).not.toBe(6);

      expect(config.attemptWindowMs).not.toBe(899999);
      expect(config.attemptWindowMs).not.toBe(900001);

      expect(config.baseDelayMs).not.toBe(249);
      expect(config.baseDelayMs).not.toBe(251);

      expect(config.maximumDelayMs).not.toBe(7999);
      expect(config.maximumDelayMs).not.toBe(8001);

      expect(config.minimumResponseMs).not.toBe(249);
      expect(config.minimumResponseMs).not.toBe(251);
    });

    it('returns default values when all env values are undefined', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: undefined,
        AUTH_ATTEMPT_WINDOW_MS: undefined,
        AUTH_BASE_DELAY_MS: undefined,
        AUTH_MAX_DELAY_MS: undefined,
        AUTH_MIN_RESPONSE_MS: undefined,
      });
      const config = expectOk(result);

      expect(config.attemptThreshold).toBe(5);
      expect(config.attemptWindowMs).toBe(900000);
      expect(config.baseDelayMs).toBe(250);
      expect(config.maximumDelayMs).toBe(8000);
      expect(config.minimumResponseMs).toBe(250);
    });

    it('returns default values when all env values are null', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: null as unknown as string,
        AUTH_ATTEMPT_WINDOW_MS: null as unknown as string,
        AUTH_BASE_DELAY_MS: null as unknown as string,
        AUTH_MAX_DELAY_MS: null as unknown as string,
        AUTH_MIN_RESPONSE_MS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.attemptThreshold).toBe(5);
      expect(config.attemptWindowMs).toBe(900000);
      expect(config.baseDelayMs).toBe(250);
      expect(config.maximumDelayMs).toBe(8000);
      expect(config.minimumResponseMs).toBe(250);
    });

    it('returns default value for AUTH_ATTEMPT_THRESHOLD when null and others valid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: null as unknown as string,
        AUTH_ATTEMPT_WINDOW_MS: '60000',
        AUTH_BASE_DELAY_MS: '100',
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: '100',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(5);
      expect(config.attemptWindowMs).toBe(60000);
      expect(config.baseDelayMs).toBe(100);
      expect(config.maximumDelayMs).toBe(5000);
      expect(config.minimumResponseMs).toBe(100);
    });

    it('returns default value for AUTH_ATTEMPT_WINDOW_MS when null and others valid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '10',
        AUTH_ATTEMPT_WINDOW_MS: null as unknown as string,
        AUTH_BASE_DELAY_MS: '100',
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: '100',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(10);
      expect(config.attemptWindowMs).toBe(900000);
      expect(config.baseDelayMs).toBe(100);
      expect(config.maximumDelayMs).toBe(5000);
      expect(config.minimumResponseMs).toBe(100);
    });

    it('returns default value for AUTH_BASE_DELAY_MS when null and others valid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '10',
        AUTH_ATTEMPT_WINDOW_MS: '60000',
        AUTH_BASE_DELAY_MS: null as unknown as string,
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: '100',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(10);
      expect(config.attemptWindowMs).toBe(60000);
      expect(config.baseDelayMs).toBe(250);
      expect(config.maximumDelayMs).toBe(5000);
      expect(config.minimumResponseMs).toBe(100);
    });

    it('returns default value for AUTH_MAX_DELAY_MS when null and others valid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '10',
        AUTH_ATTEMPT_WINDOW_MS: '60000',
        AUTH_BASE_DELAY_MS: '100',
        AUTH_MAX_DELAY_MS: null as unknown as string,
        AUTH_MIN_RESPONSE_MS: '100',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(10);
      expect(config.attemptWindowMs).toBe(60000);
      expect(config.baseDelayMs).toBe(100);
      expect(config.maximumDelayMs).toBe(8000);
      expect(config.minimumResponseMs).toBe(100);
    });

    it('returns default value for AUTH_MIN_RESPONSE_MS when null and others valid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '10',
        AUTH_ATTEMPT_WINDOW_MS: '60000',
        AUTH_BASE_DELAY_MS: '100',
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: null as unknown as string,
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(10);
      expect(config.attemptWindowMs).toBe(60000);
      expect(config.baseDelayMs).toBe(100);
      expect(config.maximumDelayMs).toBe(5000);
      expect(config.minimumResponseMs).toBe(250);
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
      ];

      for (const val of whitespaceVariants) {
        const result = readLoginThrottleConfig({
          AUTH_ATTEMPT_THRESHOLD: val,
          AUTH_ATTEMPT_WINDOW_MS: val,
          AUTH_BASE_DELAY_MS: val,
          AUTH_MAX_DELAY_MS: val,
          AUTH_MIN_RESPONSE_MS: val,
        });
        const config = expectOk(result);
        expect(config.attemptThreshold).toBe(5);
        expect(config.attemptWindowMs).toBe(900000);
        expect(config.baseDelayMs).toBe(250);
        expect(config.maximumDelayMs).toBe(8000);
        expect(config.minimumResponseMs).toBe(250);
      }
    });

    it('freezes returned configuration object', () => {
      const result = readLoginThrottleConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Valid custom configurations', () => {
    it('correctly parses custom valid numbers for all fields', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '10',
        AUTH_ATTEMPT_WINDOW_MS: '120000',
        AUTH_BASE_DELAY_MS: '500',
        AUTH_MAX_DELAY_MS: '10000',
        AUTH_MIN_RESPONSE_MS: '300',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(10);
      expect(config.attemptWindowMs).toBe(120000);
      expect(config.baseDelayMs).toBe(500);
      expect(config.maximumDelayMs).toBe(10000);
      expect(config.minimumResponseMs).toBe(300);
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '  7  ',
        AUTH_ATTEMPT_WINDOW_MS: '\t70000\n',
        AUTH_BASE_DELAY_MS: ' 300 ',
        AUTH_MAX_DELAY_MS: ' 9000 ',
        AUTH_MIN_RESPONSE_MS: ' 400 ',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(7);
      expect(config.attemptWindowMs).toBe(70000);
      expect(config.baseDelayMs).toBe(300);
      expect(config.maximumDelayMs).toBe(9000);
      expect(config.minimumResponseMs).toBe(400);
    });
  });

  describe('4. Boundary values for AUTH_ATTEMPT_THRESHOLD: [3..100]', () => {
    it('accepts lower boundary: 3', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '3',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(3);
    });

    it('accepts upper boundary: 100', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '100',
      });
      const config = expectOk(result);
      expect(config.attemptThreshold).toBe(100);
    });

    it('rejects below lower boundary: 2 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '2',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 and 1 with invalid_value', () => {
      for (const val of ['0', '1']) {
        const result = readLoginThrottleConfig({
          AUTH_ATTEMPT_THRESHOLD: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects above upper boundary: 101 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '101',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large value: 1000 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: '1000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('5. Boundary values for AUTH_ATTEMPT_WINDOW_MS: [60000..86400000]', () => {
    it('accepts lower boundary: 60000', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: '60000',
      });
      const config = expectOk(result);
      expect(config.attemptWindowMs).toBe(60000);
    });

    it('accepts upper boundary: 86400000', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: '86400000',
      });
      const config = expectOk(result);
      expect(config.attemptWindowMs).toBe(86400000);
    });

    it('rejects below lower boundary: 59999 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: '59999',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 86400001 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: '86400001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('6. Boundary values for AUTH_BASE_DELAY_MS: [0..60000]', () => {
    it('accepts lower boundary: 0', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '0',
      });
      const config = expectOk(result);
      expect(config.baseDelayMs).toBe(0);
    });

    it('accepts upper boundary: 60000 when maximumDelayMs is >= 60000', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '60000',
        AUTH_MAX_DELAY_MS: '60000',
      });
      const config = expectOk(result);
      expect(config.baseDelayMs).toBe(60000);
    });

    it('rejects above upper boundary: 60001 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '60001',
        AUTH_MAX_DELAY_MS: '100000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_BASE_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('7. Boundary values for AUTH_MAX_DELAY_MS: [0..600000]', () => {
    it('accepts lower boundary: 0 when baseDelayMs and minResponse are 0', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '0',
        AUTH_MAX_DELAY_MS: '0',
        AUTH_MIN_RESPONSE_MS: '0',
      });
      const config = expectOk(result);
      expect(config.maximumDelayMs).toBe(0);
    });

    it('accepts upper boundary: 600000', () => {
      const result = readLoginThrottleConfig({
        AUTH_MAX_DELAY_MS: '600000',
      });
      const config = expectOk(result);
      expect(config.maximumDelayMs).toBe(600000);
    });

    it('rejects above upper boundary: 600001 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_MAX_DELAY_MS: '600001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MAX_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('8. Boundary values for AUTH_MIN_RESPONSE_MS: [0..60000]', () => {
    it('accepts lower boundary: 0', () => {
      const result = readLoginThrottleConfig({
        AUTH_MIN_RESPONSE_MS: '0',
      });
      const config = expectOk(result);
      expect(config.minimumResponseMs).toBe(0);
    });

    it('accepts upper boundary: 60000 when maximumDelayMs is >= 60000', () => {
      const result = readLoginThrottleConfig({
        AUTH_MIN_RESPONSE_MS: '60000',
        AUTH_MAX_DELAY_MS: '60000',
      });
      const config = expectOk(result);
      expect(config.minimumResponseMs).toBe(60000);
    });

    it('rejects above upper boundary: 60001 with invalid_value', () => {
      const result = readLoginThrottleConfig({
        AUTH_MIN_RESPONSE_MS: '60001',
        AUTH_MAX_DELAY_MS: '100000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MIN_RESPONSE_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('9. Cross-field validation: baseDelayMs <= maximumDelayMs', () => {
    it('accepts when baseDelayMs is equal to maximumDelayMs', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '5000',
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.baseDelayMs).toBe(5000);
      expect(config.maximumDelayMs).toBe(5000);
    });

    it('rejects when baseDelayMs (8001) exceeds default maximumDelayMs (8000) with AUTH_MAX_DELAY_MS error', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '8001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MAX_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when baseDelayMs exceeds custom maximumDelayMs with AUTH_MAX_DELAY_MS error', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '1001',
        AUTH_MAX_DELAY_MS: '1000',
        AUTH_MIN_RESPONSE_MS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MAX_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('10. Cross-field validation: minimumResponseMs <= maximumDelayMs', () => {
    it('accepts when minimumResponseMs is equal to maximumDelayMs', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '1000',
        AUTH_MAX_DELAY_MS: '5000',
        AUTH_MIN_RESPONSE_MS: '5000',
      });
      const config = expectOk(result);
      expect(config.minimumResponseMs).toBe(5000);
      expect(config.maximumDelayMs).toBe(5000);
    });

    it('rejects when minimumResponseMs (8001) exceeds default maximumDelayMs (8000) with AUTH_MIN_RESPONSE_MS error', () => {
      const result = readLoginThrottleConfig({
        AUTH_MIN_RESPONSE_MS: '8001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MIN_RESPONSE_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when minimumResponseMs exceeds custom maximumDelayMs with AUTH_MIN_RESPONSE_MS error', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '500',
        AUTH_MAX_DELAY_MS: '2000',
        AUTH_MIN_RESPONSE_MS: '2001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MIN_RESPONSE_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('prioritizes baseDelayMs cross rule over minimumResponseMs cross rule when both violate maximumDelayMs', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: '3000',
        AUTH_MAX_DELAY_MS: '2000',
        AUTH_MIN_RESPONSE_MS: '4000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MAX_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('11. Strict integer parsing', () => {
    const invalidFormats = [
      '5.0',
      '5.5',
      '0.5',
      '1e3',
      '9e5',
      '1E6',
      '-5',
      '-1',
      '-0',
      '0x10',
      '0o10',
      '0b10',
      '5attempts',
      '900000ms',
      'abc',
      'NaN',
      'Infinity',
      '-Infinity',
      'true',
      'false',
      '+-',
      '--',
      '+',
      '-',
      '5 5',
    ];

    const allKeys = [
      'AUTH_ATTEMPT_THRESHOLD',
      'AUTH_ATTEMPT_WINDOW_MS',
      'AUTH_BASE_DELAY_MS',
      'AUTH_MAX_DELAY_MS',
      'AUTH_MIN_RESPONSE_MS',
    ] as const;

    for (const key of allKeys) {
      describe(`Strict parsing for ${key}`, () => {
        for (const sample of invalidFormats) {
          it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
            const result = readLoginThrottleConfig({
              [key]: sample,
            });
            const err = expectError(result);
            const details = getDetails(err);
            expect(details.field).toBe(key);
            expect(details.reason).toBe('invalid_value');
          });
        }
      });
    }
  });

  describe('12. Non-string types rejected with invalid_value', () => {
    const nonStringValues: unknown[] = [
      123,
      true,
      false,
      {},
      [],
      () => {},
      Symbol('test'),
    ];

    const allKeys = [
      'AUTH_ATTEMPT_THRESHOLD',
      'AUTH_ATTEMPT_WINDOW_MS',
      'AUTH_BASE_DELAY_MS',
      'AUTH_MAX_DELAY_MS',
      'AUTH_MIN_RESPONSE_MS',
    ] as const;

    for (const key of allKeys) {
      for (const val of nonStringValues) {
        it(`rejects non-string type ${typeof val} for ${key}`, () => {
          const result = readLoginThrottleConfig({
            [key]: val as unknown as string,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe(key);
          expect(details.reason).toBe('invalid_value');
        });
      }
    }
  });

  describe('13. Order of validation failures', () => {
    it('fails on AUTH_ATTEMPT_THRESHOLD when both threshold and window are invalid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: 'bad',
        AUTH_ATTEMPT_WINDOW_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on AUTH_ATTEMPT_WINDOW_MS when window and baseDelay are invalid', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_WINDOW_MS: 'bad',
        AUTH_BASE_DELAY_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on AUTH_BASE_DELAY_MS when baseDelay and maxDelay are invalid', () => {
      const result = readLoginThrottleConfig({
        AUTH_BASE_DELAY_MS: 'bad',
        AUTH_MAX_DELAY_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_BASE_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on AUTH_MAX_DELAY_MS when maxDelay and minResponse are invalid', () => {
      const result = readLoginThrottleConfig({
        AUTH_MAX_DELAY_MS: 'bad',
        AUTH_MIN_RESPONSE_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_MAX_DELAY_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field validation', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: 'bad',
        AUTH_BASE_DELAY_MS: '5000',
        AUTH_MAX_DELAY_MS: '2000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('AUTH_ATTEMPT_THRESHOLD');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readLoginThrottleConfig({
        AUTH_ATTEMPT_THRESHOLD: 'invalid',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('14. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origThreshold = process.env.AUTH_ATTEMPT_THRESHOLD;
      const origWindow = process.env.AUTH_ATTEMPT_WINDOW_MS;
      const origBaseDelay = process.env.AUTH_BASE_DELAY_MS;
      const origMaxDelay = process.env.AUTH_MAX_DELAY_MS;
      const origMinResponse = process.env.AUTH_MIN_RESPONSE_MS;

      try {
        process.env.AUTH_ATTEMPT_THRESHOLD = '99';
        process.env.AUTH_ATTEMPT_WINDOW_MS = '999999';
        process.env.AUTH_BASE_DELAY_MS = '999';
        process.env.AUTH_MAX_DELAY_MS = '99999';
        process.env.AUTH_MIN_RESPONSE_MS = '999';

        const emptyResult = readLoginThrottleConfig({});
        const config = expectOk(emptyResult);
        expect(config.attemptThreshold).toBe(DEFAULT_ATTEMPT_THRESHOLD);
        expect(config.attemptWindowMs).toBe(DEFAULT_ATTEMPT_WINDOW_MS);
        expect(config.baseDelayMs).toBe(DEFAULT_BASE_DELAY_MS);
        expect(config.maximumDelayMs).toBe(DEFAULT_MAXIMUM_DELAY_MS);
        expect(config.minimumResponseMs).toBe(DEFAULT_MINIMUM_RESPONSE_MS);
      } finally {
        if (origThreshold === undefined) delete process.env.AUTH_ATTEMPT_THRESHOLD;
        else process.env.AUTH_ATTEMPT_THRESHOLD = origThreshold;

        if (origWindow === undefined) delete process.env.AUTH_ATTEMPT_WINDOW_MS;
        else process.env.AUTH_ATTEMPT_WINDOW_MS = origWindow;

        if (origBaseDelay === undefined) delete process.env.AUTH_BASE_DELAY_MS;
        else process.env.AUTH_BASE_DELAY_MS = origBaseDelay;

        if (origMaxDelay === undefined) delete process.env.AUTH_MAX_DELAY_MS;
        else process.env.AUTH_MAX_DELAY_MS = origMaxDelay;

        if (origMinResponse === undefined) delete process.env.AUTH_MIN_RESPONSE_MS;
        else process.env.AUTH_MIN_RESPONSE_MS = origMinResponse;
      }
    });
  });
});
