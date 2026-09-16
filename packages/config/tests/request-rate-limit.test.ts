import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  REQUEST_RATE_LIMIT_ENV,
  readRequestRateLimitConfig,
  type RequestRateLimitConfig,
  DEFAULT_RATE_LIMIT_ENABLED,
  DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
  DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS,
  DEFAULT_RATE_LIMIT_PENALTY_MS,
  DEFAULT_REQUEST_RATE_LIMIT_CONFIG,
  RATE_LIMIT_MAX_REQUESTS_MIN,
  RATE_LIMIT_MAX_REQUESTS_MAX,
  RATE_LIMIT_WINDOW_MS_MIN,
  RATE_LIMIT_WINDOW_MS_MAX,
  RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN,
  RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX,
  RATE_LIMIT_PENALTY_MS_MIN,
  RATE_LIMIT_PENALTY_MS_MAX,
} from '../src/index.js';

describe('FND-CFG-20 — request rate limit configuration parsing and validation', () => {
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

  const DEFAULT_ENABLED = true;
  const DEFAULT_MAX_REQUESTS = 600;
  const DEFAULT_WINDOW_MS = 60_000;
  const DEFAULT_ANONYMOUS_MAX_REQUESTS = 60;
  const DEFAULT_PENALTY_MS = 0;

  describe('1. Constants and exports', () => {
    it('exports REQUEST_RATE_LIMIT_ENV with exact mapping', () => {
      expect(REQUEST_RATE_LIMIT_ENV).toEqual({
        enabled: 'RATE_LIMIT_ENABLED',
        maxRequests: 'RATE_LIMIT_MAX_REQUESTS',
        windowMs: 'RATE_LIMIT_WINDOW_MS',
        anonymousMaxRequests: 'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS',
        penaltyMs: 'RATE_LIMIT_PENALTY_MS',
      });
    });

    it('freezes REQUEST_RATE_LIMIT_ENV', () => {
      expect(Object.isFrozen(REQUEST_RATE_LIMIT_ENV)).toBe(true);
    });

    it('exports readRequestRateLimitConfig as a function', () => {
      expect(typeof readRequestRateLimitConfig).toBe('function');
    });

    it('exports default constant values', () => {
      expect(DEFAULT_RATE_LIMIT_ENABLED).toBe(true);
      expect(DEFAULT_RATE_LIMIT_MAX_REQUESTS).toBe(600);
      expect(DEFAULT_RATE_LIMIT_WINDOW_MS).toBe(60000);
      expect(DEFAULT_RATE_LIMIT_ANONYMOUS_MAX_REQUESTS).toBe(60);
      expect(DEFAULT_RATE_LIMIT_PENALTY_MS).toBe(0);
    });

    it('exports boundary constants matching specification', () => {
      expect(RATE_LIMIT_MAX_REQUESTS_MIN).toBe(1);
      expect(RATE_LIMIT_MAX_REQUESTS_MAX).toBe(100_000);
      expect(RATE_LIMIT_WINDOW_MS_MIN).toBe(1_000);
      expect(RATE_LIMIT_WINDOW_MS_MAX).toBe(3_600_000);
      expect(RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MIN).toBe(1);
      expect(RATE_LIMIT_ANONYMOUS_MAX_REQUESTS_MAX).toBe(100_000);
      expect(RATE_LIMIT_PENALTY_MS_MIN).toBe(0);
      expect(RATE_LIMIT_PENALTY_MS_MAX).toBe(3_600_000);
    });

    it('exports DEFAULT_REQUEST_RATE_LIMIT_CONFIG as frozen default config', () => {
      expect(Object.isFrozen(DEFAULT_REQUEST_RATE_LIMIT_CONFIG)).toBe(true);
      expect(DEFAULT_REQUEST_RATE_LIMIT_CONFIG).toEqual({
        enabled: true,
        maxRequests: 600,
        windowMs: 60000,
        anonymousMaxRequests: 60,
        penaltyMs: 0,
      });
    });

    it('returns config satisfying RequestRateLimitConfig type structure', () => {
      const result = readRequestRateLimitConfig({});
      const config: RequestRateLimitConfig = expectOk(result);
      expect(typeof config.enabled).toBe('boolean');
      expect(typeof config.maxRequests).toBe('number');
      expect(typeof config.windowMs).toBe('number');
      expect(typeof config.anonymousMaxRequests).toBe('number');
      expect(typeof config.penaltyMs).toBe('number');
    });
  });

  describe('2. Default values (empty, undefined, null, whitespace-only env)', () => {
    it('returns default values for empty env object', () => {
      const result = readRequestRateLimitConfig({});
      const config = expectOk(result);

      expect(config.enabled).toBe(DEFAULT_ENABLED);
      expect(config.maxRequests).toBe(DEFAULT_MAX_REQUESTS);
      expect(config.windowMs).toBe(DEFAULT_WINDOW_MS);
      expect(config.anonymousMaxRequests).toBe(DEFAULT_ANONYMOUS_MAX_REQUESTS);
      expect(config.penaltyMs).toBe(DEFAULT_PENALTY_MS);
    });

    it('returns default values when called without arguments', () => {
      const result = readRequestRateLimitConfig();
      const config = expectOk(result);

      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);
    });

    it('default values match exact numbers and boolean from specification', () => {
      const result = readRequestRateLimitConfig({});
      const config = expectOk(result);

      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);
    });

    it('detects mutations on all five default values', () => {
      const result = readRequestRateLimitConfig({});
      const config = expectOk(result);

      expect(config.enabled).not.toBe(false);

      expect(config.maxRequests).not.toBe(599);
      expect(config.maxRequests).not.toBe(601);

      expect(config.windowMs).not.toBe(59999);
      expect(config.windowMs).not.toBe(60001);

      expect(config.anonymousMaxRequests).not.toBe(59);
      expect(config.anonymousMaxRequests).not.toBe(61);

      expect(config.penaltyMs).not.toBe(-1);
      expect(config.penaltyMs).not.toBe(1);
    });

    it('returns default values when all env values are undefined', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: undefined,
        RATE_LIMIT_MAX_REQUESTS: undefined,
        RATE_LIMIT_WINDOW_MS: undefined,
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: undefined,
        RATE_LIMIT_PENALTY_MS: undefined,
      });
      const config = expectOk(result);

      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);
    });

    it('returns default values when all env values are null', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: null as unknown as string,
        RATE_LIMIT_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_WINDOW_MS: null as unknown as string,
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_PENALTY_MS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);
    });

    it('returns default value for RATE_LIMIT_ENABLED when null and others valid', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: null as unknown as string,
        RATE_LIMIT_MAX_REQUESTS: '500',
        RATE_LIMIT_WINDOW_MS: '30000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '50',
        RATE_LIMIT_PENALTY_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(500);
      expect(config.windowMs).toBe(30000);
      expect(config.anonymousMaxRequests).toBe(50);
      expect(config.penaltyMs).toBe(1000);
    });

    it('returns default value for RATE_LIMIT_MAX_REQUESTS when null and others valid', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'false',
        RATE_LIMIT_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_WINDOW_MS: '30000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '50',
        RATE_LIMIT_PENALTY_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(false);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(30000);
      expect(config.anonymousMaxRequests).toBe(50);
      expect(config.penaltyMs).toBe(1000);
    });

    it('returns default value for RATE_LIMIT_WINDOW_MS when null and others valid', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'false',
        RATE_LIMIT_MAX_REQUESTS: '500',
        RATE_LIMIT_WINDOW_MS: null as unknown as string,
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '50',
        RATE_LIMIT_PENALTY_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(false);
      expect(config.maxRequests).toBe(500);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(50);
      expect(config.penaltyMs).toBe(1000);
    });

    it('returns default value for RATE_LIMIT_ANONYMOUS_MAX_REQUESTS when null and others valid', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'false',
        RATE_LIMIT_MAX_REQUESTS: '500',
        RATE_LIMIT_WINDOW_MS: '30000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_PENALTY_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(false);
      expect(config.maxRequests).toBe(500);
      expect(config.windowMs).toBe(30000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(1000);
    });

    it('returns default value for RATE_LIMIT_PENALTY_MS when null and others valid', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'false',
        RATE_LIMIT_MAX_REQUESTS: '500',
        RATE_LIMIT_WINDOW_MS: '30000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '50',
        RATE_LIMIT_PENALTY_MS: null as unknown as string,
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(false);
      expect(config.maxRequests).toBe(500);
      expect(config.windowMs).toBe(30000);
      expect(config.anonymousMaxRequests).toBe(50);
      expect(config.penaltyMs).toBe(0);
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
        const result = readRequestRateLimitConfig({
          RATE_LIMIT_ENABLED: val,
          RATE_LIMIT_MAX_REQUESTS: val,
          RATE_LIMIT_WINDOW_MS: val,
          RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: val,
          RATE_LIMIT_PENALTY_MS: val,
        });
        const config = expectOk(result);
        expect(config.enabled).toBe(true);
        expect(config.maxRequests).toBe(600);
        expect(config.windowMs).toBe(60000);
        expect(config.anonymousMaxRequests).toBe(60);
        expect(config.penaltyMs).toBe(0);
      }
    });

    it('freezes returned configuration object', () => {
      const result = readRequestRateLimitConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Valid custom configurations', () => {
    it('correctly parses custom valid values for all fields', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'false',
        RATE_LIMIT_MAX_REQUESTS: '1000',
        RATE_LIMIT_WINDOW_MS: '120000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100',
        RATE_LIMIT_PENALTY_MS: '5000',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(false);
      expect(config.maxRequests).toBe(1000);
      expect(config.windowMs).toBe(120000);
      expect(config.anonymousMaxRequests).toBe(100);
      expect(config.penaltyMs).toBe(5000);
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: '  true  ',
        RATE_LIMIT_MAX_REQUESTS: '  800  ',
        RATE_LIMIT_WINDOW_MS: '\t70000\n',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: ' 80 ',
        RATE_LIMIT_PENALTY_MS: ' 2000 ',
      });
      const config = expectOk(result);
      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(800);
      expect(config.windowMs).toBe(70000);
      expect(config.anonymousMaxRequests).toBe(80);
      expect(config.penaltyMs).toBe(2000);
    });
  });

  describe('4. Boolean parsing for RATE_LIMIT_ENABLED', () => {
    const truthyVariants = [
      'true',
      'True',
      'TRUE',
      'tRuE',
      '1',
      'yes',
      'Yes',
      'YES',
      'yEs',
      'on',
      'On',
      'ON',
      'oN',
      '  true  ',
      '  yes  ',
      '  1  ',
      '  on  ',
      '\tyes\n',
    ];

    for (const val of truthyVariants) {
      it(`parses ${JSON.stringify(val)} as true`, () => {
        const result = readRequestRateLimitConfig({
          RATE_LIMIT_ENABLED: val,
        });
        const config = expectOk(result);
        expect(config.enabled).toBe(true);
      });
    }

    const falsyVariants = [
      'false',
      'False',
      'FALSE',
      'fAlSe',
      '0',
      'no',
      'No',
      'NO',
      'nO',
      'off',
      'Off',
      'OFF',
      'oFf',
      '  false  ',
      '  no  ',
      '  0  ',
      '  off  ',
      '\tno\n',
    ];

    for (const val of falsyVariants) {
      it(`parses ${JSON.stringify(val)} as false`, () => {
        const result = readRequestRateLimitConfig({
          RATE_LIMIT_ENABLED: val,
        });
        const config = expectOk(result);
        expect(config.enabled).toBe(false);
      });
    }

    const invalidEnabledValues = [
      'garbage',
      '2',
      '-1',
      'enabled',
      'disabled',
      'yep',
      'nope',
      'oui',
      'non',
      't',
      'f',
      'y',
      'n',
      'trueish',
      'falsehood',
      'null',
      'undefined',
    ];

    for (const val of invalidEnabledValues) {
      it(`rejects invalid enabled value ${JSON.stringify(val)} with invalid_value`, () => {
        const result = readRequestRateLimitConfig({
          RATE_LIMIT_ENABLED: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('RATE_LIMIT_ENABLED');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('5. Boundary values for RATE_LIMIT_MAX_REQUESTS: [1..100000]', () => {
    it('accepts lower boundary: 1 (with anonymous 1)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '1',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '1',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(1);
    });

    it('accepts upper boundary: 100000', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '100000',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(100000);
    });

    it('rejects below lower boundary: 0 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative value: -1 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 100001 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '100001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large value: 1000000 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '1000000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('6. Boundary values for RATE_LIMIT_WINDOW_MS: [1000..3600000]', () => {
    it('accepts lower boundary: 1000', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: '1000',
      });
      const config = expectOk(result);
      expect(config.windowMs).toBe(1000);
    });

    it('accepts upper boundary: 3600000', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: '3600000',
      });
      const config = expectOk(result);
      expect(config.windowMs).toBe(3600000);
    });

    it('rejects below lower boundary: 999 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: '999',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 3600001 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: '3600001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('7. Boundary values for RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: [1..100000]', () => {
    it('accepts lower boundary: 1', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '1',
      });
      const config = expectOk(result);
      expect(config.anonymousMaxRequests).toBe(1);
    });

    it('accepts upper boundary: 100000 when maxRequests is 100000', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '100000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100000',
      });
      const config = expectOk(result);
      expect(config.anonymousMaxRequests).toBe(100000);
    });

    it('rejects below lower boundary: 0 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative value: -1 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 100001 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '100000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('8. Boundary values for RATE_LIMIT_PENALTY_MS: [0..3600000]', () => {
    it('accepts lower boundary: 0', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_PENALTY_MS: '0',
      });
      const config = expectOk(result);
      expect(config.penaltyMs).toBe(0);
    });

    it('accepts upper boundary: 3600000', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_PENALTY_MS: '3600000',
      });
      const config = expectOk(result);
      expect(config.penaltyMs).toBe(3600000);
    });

    it('rejects below lower boundary: -1 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_PENALTY_MS: '-1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_PENALTY_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 3600001 with invalid_value', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_PENALTY_MS: '3600001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_PENALTY_MS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('9. Cross-field validation: anonymousMaxRequests <= maxRequests', () => {
    it('accepts when anonymousMaxRequests equals default maxRequests (600)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '600',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(600);
      expect(config.anonymousMaxRequests).toBe(600);
    });

    it('accepts when anonymousMaxRequests equals custom maxRequests (50 === 50)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '50',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '50',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(50);
      expect(config.anonymousMaxRequests).toBe(50);
    });

    it('accepts when anonymousMaxRequests equals lower limit 1 (1 === 1)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '1',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '1',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(1);
      expect(config.anonymousMaxRequests).toBe(1);
    });

    it('accepts when anonymousMaxRequests equals upper limit 100000 (100000 === 100000)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '100000',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100000',
      });
      const config = expectOk(result);
      expect(config.maxRequests).toBe(100000);
      expect(config.anonymousMaxRequests).toBe(100000);
    });

    it('rejects when anonymousMaxRequests (601) exceeds default maxRequests (600) with RATE_LIMIT_ANONYMOUS_MAX_REQUESTS error', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '601',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when anonymousMaxRequests (61) exceeds custom maxRequests (60)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '60',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '61',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when anonymousMaxRequests (100) exceeds custom maxRequests (50)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '50',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when anonymousMaxRequests (2) exceeds custom maxRequests (1)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '1',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '2',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('10. Strict integer parsing', () => {
    const invalidFormats = [
      '600.0',
      '600.5',
      '0.5',
      '1e3',
      '6e2',
      '1E6',
      '-5',
      '-1',
      '-0',
      '0x10',
      '0o10',
      '0b10',
      '600req',
      '60000ms',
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
      '6 00',
    ];

    const numericKeys = [
      'RATE_LIMIT_MAX_REQUESTS',
      'RATE_LIMIT_WINDOW_MS',
      'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS',
      'RATE_LIMIT_PENALTY_MS',
    ] as const;

    for (const key of numericKeys) {
      describe(`Strict parsing for ${key}`, () => {
        for (const sample of invalidFormats) {
          it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
            const result = readRequestRateLimitConfig({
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

  describe('11. Non-string types rejected with invalid_value', () => {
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
      'RATE_LIMIT_ENABLED',
      'RATE_LIMIT_MAX_REQUESTS',
      'RATE_LIMIT_WINDOW_MS',
      'RATE_LIMIT_ANONYMOUS_MAX_REQUESTS',
      'RATE_LIMIT_PENALTY_MS',
    ] as const;

    for (const key of allKeys) {
      for (const val of nonStringValues) {
        it(`rejects non-string type ${typeof val} for ${key}`, () => {
          const result = readRequestRateLimitConfig({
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

  describe('12. Order of validation failures', () => {
    it('fails on RATE_LIMIT_ENABLED before RATE_LIMIT_MAX_REQUESTS', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'bad',
        RATE_LIMIT_MAX_REQUESTS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ENABLED');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on RATE_LIMIT_MAX_REQUESTS before RATE_LIMIT_WINDOW_MS', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: 'bad',
        RATE_LIMIT_WINDOW_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on RATE_LIMIT_WINDOW_MS before RATE_LIMIT_ANONYMOUS_MAX_REQUESTS', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: 'bad',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on RATE_LIMIT_ANONYMOUS_MAX_REQUESTS before RATE_LIMIT_PENALTY_MS', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: 'bad',
        RATE_LIMIT_PENALTY_MS: 'bad',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field validation', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_ENABLED: 'bad',
        RATE_LIMIT_MAX_REQUESTS: '50',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ENABLED');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on numeric variable before cross-field validation', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_WINDOW_MS: 'bad',
        RATE_LIMIT_MAX_REQUESTS: '50',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_WINDOW_MS');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: 'invalid',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('13. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origEnabled = process.env.RATE_LIMIT_ENABLED;
      const origMax = process.env.RATE_LIMIT_MAX_REQUESTS;
      const origWindow = process.env.RATE_LIMIT_WINDOW_MS;
      const origAnon = process.env.RATE_LIMIT_ANONYMOUS_MAX_REQUESTS;
      const origPenalty = process.env.RATE_LIMIT_PENALTY_MS;

      try {
        process.env.RATE_LIMIT_ENABLED = 'false';
        process.env.RATE_LIMIT_MAX_REQUESTS = '9999';
        process.env.RATE_LIMIT_WINDOW_MS = '999999';
        process.env.RATE_LIMIT_ANONYMOUS_MAX_REQUESTS = '999';
        process.env.RATE_LIMIT_PENALTY_MS = '99999';

        const emptyResult = readRequestRateLimitConfig({});
        const config = expectOk(emptyResult);
        expect(config.enabled).toBe(DEFAULT_ENABLED);
        expect(config.maxRequests).toBe(DEFAULT_MAX_REQUESTS);
        expect(config.windowMs).toBe(DEFAULT_WINDOW_MS);
        expect(config.anonymousMaxRequests).toBe(DEFAULT_ANONYMOUS_MAX_REQUESTS);
        expect(config.penaltyMs).toBe(DEFAULT_PENALTY_MS);

        const noArgResult = readRequestRateLimitConfig();
        const noArgConfig = expectOk(noArgResult);
        expect(noArgConfig.enabled).toBe(DEFAULT_ENABLED);
        expect(noArgConfig.maxRequests).toBe(DEFAULT_MAX_REQUESTS);
        expect(noArgConfig.windowMs).toBe(DEFAULT_WINDOW_MS);
        expect(noArgConfig.anonymousMaxRequests).toBe(DEFAULT_ANONYMOUS_MAX_REQUESTS);
        expect(noArgConfig.penaltyMs).toBe(DEFAULT_PENALTY_MS);
      } finally {
        if (origEnabled === undefined) delete process.env.RATE_LIMIT_ENABLED;
        else process.env.RATE_LIMIT_ENABLED = origEnabled;

        if (origMax === undefined) delete process.env.RATE_LIMIT_MAX_REQUESTS;
        else process.env.RATE_LIMIT_MAX_REQUESTS = origMax;

        if (origWindow === undefined) delete process.env.RATE_LIMIT_WINDOW_MS;
        else process.env.RATE_LIMIT_WINDOW_MS = origWindow;

        if (origAnon === undefined) delete process.env.RATE_LIMIT_ANONYMOUS_MAX_REQUESTS;
        else process.env.RATE_LIMIT_ANONYMOUS_MAX_REQUESTS = origAnon;

        if (origPenalty === undefined) delete process.env.RATE_LIMIT_PENALTY_MS;
        else process.env.RATE_LIMIT_PENALTY_MS = origPenalty;
      }
    });
  });

  describe('14. Acceptance criteria mutation verification', () => {
    it('verifies all 5 default values are exact and will detect any mutation', () => {
      const config = expectOk(readRequestRateLimitConfig({}));
      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);

      expect(config.enabled).not.toBe(false);
      expect(config.maxRequests).not.toBe(601);
      expect(config.maxRequests).not.toBe(599);
      expect(config.windowMs).not.toBe(60001);
      expect(config.windowMs).not.toBe(59999);
      expect(config.anonymousMaxRequests).not.toBe(61);
      expect(config.anonymousMaxRequests).not.toBe(59);
      expect(config.penaltyMs).not.toBe(1);
      expect(config.penaltyMs).not.toBe(-1);
    });

    it('verifies boundary shifts by +/-1 are caught on all 4 numeric variables', () => {
      // RATE_LIMIT_MAX_REQUESTS [1..100000]
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '1', RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '1' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '0' }))).toBe(true);
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '100000' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '100001' }))).toBe(true);

      // RATE_LIMIT_WINDOW_MS [1000..3600000]
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_WINDOW_MS: '1000' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_WINDOW_MS: '999' }))).toBe(true);
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_WINDOW_MS: '3600000' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_WINDOW_MS: '3600001' }))).toBe(true);

      // RATE_LIMIT_ANONYMOUS_MAX_REQUESTS [1..100000]
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '1' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '0' }))).toBe(true);
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '100000', RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100000' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_MAX_REQUESTS: '100000', RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '100001' }))).toBe(true);

      // RATE_LIMIT_PENALTY_MS [0..3600000]
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_PENALTY_MS: '0' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_PENALTY_MS: '-1' }))).toBe(true);
      expect(isOk(readRequestRateLimitConfig({ RATE_LIMIT_PENALTY_MS: '3600000' }))).toBe(true);
      expect(isErr(readRequestRateLimitConfig({ RATE_LIMIT_PENALTY_MS: '3600001' }))).toBe(true);
    });

    it('verifies cross-field rule catches anonymous > max and allows anonymous == max', () => {
      // Allowed: anonymous == max
      const okResult = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '200',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '200',
      });
      expect(isOk(okResult)).toBe(true);

      // Rejected: anonymous > max
      const errResult = readRequestRateLimitConfig({
        RATE_LIMIT_MAX_REQUESTS: '200',
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: '201',
      });
      const err = expectError(errResult);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ANONYMOUS_MAX_REQUESTS');
      expect(details.reason).toBe('invalid_value');
    });

    it('verifies enabled parsing accepts yes and rejects garbage', () => {
      const yesResult = readRequestRateLimitConfig({ RATE_LIMIT_ENABLED: 'yes' });
      expect(expectOk(yesResult).enabled).toBe(true);

      const garbageResult = readRequestRateLimitConfig({ RATE_LIMIT_ENABLED: 'invalid_garbage' });
      const err = expectError(garbageResult);
      const details = getDetails(err);
      expect(details.field).toBe('RATE_LIMIT_ENABLED');
      expect(details.reason).toBe('invalid_value');
    });

    it('verifies null is handled as absent value for all variables (not just undefined)', () => {
      const nullEnv = {
        RATE_LIMIT_ENABLED: null as unknown as string,
        RATE_LIMIT_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_WINDOW_MS: null as unknown as string,
        RATE_LIMIT_ANONYMOUS_MAX_REQUESTS: null as unknown as string,
        RATE_LIMIT_PENALTY_MS: null as unknown as string,
      };
      const result = readRequestRateLimitConfig(nullEnv);
      const config = expectOk(result);
      expect(config.enabled).toBe(true);
      expect(config.maxRequests).toBe(600);
      expect(config.windowMs).toBe(60000);
      expect(config.anonymousMaxRequests).toBe(60);
      expect(config.penaltyMs).toBe(0);
    });
  });
});
