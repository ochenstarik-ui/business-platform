import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  SESSION_TTL_ENV,
  readSessionTtlConfig,
  type SessionTtlConfig,
} from '../src/index.js';

describe('FND-CFG-18 — session ttl configuration parsing and validation', () => {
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

  const DEFAULT_ACCESS_TTL_MS = 900 * 1000; // 900 000 ms (15 minutes)
  const DEFAULT_REFRESH_TTL_MS = 2592000 * 1000; // 2 592 000 000 ms (30 days)

  describe('1. Constants and exports', () => {
    it('exports SESSION_TTL_ENV with exact mapping', () => {
      expect(SESSION_TTL_ENV).toEqual({
        accessSeconds: 'SESSION_ACCESS_TTL_SECONDS',
        refreshSeconds: 'SESSION_REFRESH_TTL_SECONDS',
      });
    });

    it('freezes SESSION_TTL_ENV', () => {
      expect(Object.isFrozen(SESSION_TTL_ENV)).toBe(true);
    });

    it('exports readSessionTtlConfig as a function', () => {
      expect(typeof readSessionTtlConfig).toBe('function');
    });

    it('returns config satisfying SessionTtlConfig type structure', () => {
      const result = readSessionTtlConfig({});
      const config: SessionTtlConfig = expectOk(result);
      expect(typeof config.accessTtlMs).toBe('number');
      expect(typeof config.refreshTtlMs).toBe('number');
    });
  });

  describe('2. Default values (empty, undefined, whitespace-only env)', () => {
    it('returns default values for empty env object', () => {
      const result = readSessionTtlConfig({});
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('returns default values when env values are undefined', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: undefined,
        SESSION_REFRESH_TTL_SECONDS: undefined,
      });
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('returns default values when both env values are null', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: null as unknown as string,
        SESSION_REFRESH_TTL_SECONDS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('returns default values when SESSION_ACCESS_TTL_SECONDS is null and refreshSeconds is absent', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('returns default value for refreshSeconds when SESSION_REFRESH_TTL_SECONDS is null and access is valid', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '1800',
        SESSION_REFRESH_TTL_SECONDS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(1800 * 1000);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('returns default value for accessSeconds when SESSION_ACCESS_TTL_SECONDS is null and refresh is valid', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: null as unknown as string,
        SESSION_REFRESH_TTL_SECONDS: '7200',
      });
      const config = expectOk(result);

      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(7200 * 1000);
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
        const result = readSessionTtlConfig({
          SESSION_ACCESS_TTL_SECONDS: val,
          SESSION_REFRESH_TTL_SECONDS: val,
        });
        const config = expectOk(result);
        expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
        expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
      }
    });

    it('uses default for accessSeconds when only accessSeconds is absent or whitespace', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '  ',
        SESSION_REFRESH_TTL_SECONDS: '7200',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
      expect(config.refreshTtlMs).toBe(7200 * 1000);
    });

    it('uses default for refreshSeconds when only refreshSeconds is absent or whitespace', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '1800',
        SESSION_REFRESH_TTL_SECONDS: '',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(1800 * 1000);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('freezes returned configuration object', () => {
      const result = readSessionTtlConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Valid custom configurations', () => {
    it('correctly converts custom seconds to milliseconds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '1200',
        SESSION_REFRESH_TTL_SECONDS: '86400',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(1200 * 1000);
      expect(config.refreshTtlMs).toBe(86400 * 1000);
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '  1800  ',
        SESSION_REFRESH_TTL_SECONDS: '\t86400\n',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(1800 * 1000);
      expect(config.refreshTtlMs).toBe(86400 * 1000);
    });

    it('accepts valid values with a leading plus sign', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '+1800',
        SESSION_REFRESH_TTL_SECONDS: '+86400',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(1800 * 1000);
      expect(config.refreshTtlMs).toBe(86400 * 1000);
    });

    it('accepts trimmed values with leading plus sign', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '  +1800  ',
        SESSION_REFRESH_TTL_SECONDS: '  +86400  ',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(1800 * 1000);
      expect(config.refreshTtlMs).toBe(86400 * 1000);
    });
  });

  describe('4. Boundary values for SESSION_ACCESS_TTL_SECONDS: [60..3600]', () => {
    it('accepts lower boundary: 60 seconds (60 000 ms)', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '60',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(60_000);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('accepts lower boundary with leading plus: +60 seconds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '+60',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(60_000);
    });

    it('accepts upper boundary: 3600 seconds (3 600 000 ms)', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '3600',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(3_600_000);
      expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);
    });

    it('accepts upper boundary with leading plus: +3600 seconds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '+3600',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(3_600_000);
    });

    it('rejects below lower boundary: 59 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '59',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 1 second with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 3601 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '3601',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large value: 86400 seconds for access with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '86400',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('5. Boundary values for SESSION_REFRESH_TTL_SECONDS: [3600..7776000]', () => {
    it('accepts lower boundary: 3600 seconds (3 600 000 ms) when access <= 3600', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '900',
        SESSION_REFRESH_TTL_SECONDS: '3600',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(900_000);
      expect(config.refreshTtlMs).toBe(3_600_000);
    });

    it('accepts lower boundary with leading plus: +3600 seconds', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '+3600',
      });
      const config = expectOk(result);
      expect(config.refreshTtlMs).toBe(3_600_000);
    });

    it('accepts upper boundary: 7776000 seconds (7 776 000 000 ms)', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '7776000',
      });
      const config = expectOk(result);
      expect(config.refreshTtlMs).toBe(7_776_000_000);
    });

    it('accepts upper boundary with leading plus: +7776000 seconds', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '+7776000',
      });
      const config = expectOk(result);
      expect(config.refreshTtlMs).toBe(7_776_000_000);
    });

    it('rejects below lower boundary: 3599 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '3599',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: 7776001 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '7776001',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects very large value: 99999999 seconds with invalid_value', () => {
      const result = readSessionTtlConfig({
        SESSION_REFRESH_TTL_SECONDS: '99999999',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('6. Cross-field validation: accessSeconds <= refreshSeconds', () => {
    it('accepts when accessSeconds is exactly equal to refreshSeconds at 3600', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '3600',
        SESSION_REFRESH_TTL_SECONDS: '3600',
      });
      const config = expectOk(result);
      expect(config.accessTtlMs).toBe(3_600_000);
      expect(config.refreshTtlMs).toBe(3_600_000);
    });

    it('rejects when accessSeconds (3600) exceeds refreshSeconds (3599) on SESSION_REFRESH_TTL_SECONDS', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '3600',
        SESSION_REFRESH_TTL_SECONDS: '3599',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when accessSeconds exceeds refreshSeconds even if both were within broader bounds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '1800',
        SESSION_REFRESH_TTL_SECONDS: '1200',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('7. Strict integer parsing', () => {
    const invalidFormatSamples = [
      '900.0',
      '900.5',
      '60.0',
      '3600.0',
      '2592000.0',
      '9e2',
      '1e3',
      '3.6e3',
      '9E2',
      '0x384',
      '0X384',
      '0o700',
      '0b101',
      '900abc',
      'abc900',
      '60s',
      '15m',
      '1h',
      '-900',
      '-60',
      '-3600',
      '-2592000',
      '-0',
      '+-900',
      '-+900',
      '++900',
      '--900',
      '+',
      '-',
      '9 00',
      '+ 900',
      '6 0',
      ' 900 900 ',
      'NaN',
      'Infinity',
      '-Infinity',
      'null',
      'undefined',
      'true',
      'false',
    ];

    describe('Strict parsing for SESSION_ACCESS_TTL_SECONDS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readSessionTtlConfig({
            SESSION_ACCESS_TTL_SECONDS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for SESSION_REFRESH_TTL_SECONDS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readSessionTtlConfig({
            SESSION_REFRESH_TTL_SECONDS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });
  });

  describe('8. Order of validation failures', () => {
    it('fails on SESSION_ACCESS_TTL_SECONDS when both keys have invalid formats', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: 'bad-access',
        SESSION_REFRESH_TTL_SECONDS: 'bad-refresh',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SESSION_ACCESS_TTL_SECONDS when both keys are out of bounds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '10',
        SESSION_REFRESH_TTL_SECONDS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SESSION_ACCESS_TTL_SECONDS when both keys exceed upper bounds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '5000',
        SESSION_REFRESH_TTL_SECONDS: '10000000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SESSION_ACCESS_TTL_SECONDS when access is invalid format and refresh is out of bounds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: 'abc',
        SESSION_REFRESH_TTL_SECONDS: '100',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_ACCESS_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SESSION_REFRESH_TTL_SECONDS when access is valid and refresh is invalid format', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '900',
        SESSION_REFRESH_TTL_SECONDS: 'invalid-refresh',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SESSION_REFRESH_TTL_SECONDS when access is valid and refresh is out of bounds', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: '900',
        SESSION_REFRESH_TTL_SECONDS: '2000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SESSION_REFRESH_TTL_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readSessionTtlConfig({
        SESSION_ACCESS_TTL_SECONDS: 'invalid',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('9. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origAccess = process.env.SESSION_ACCESS_TTL_SECONDS;
      const origRefresh = process.env.SESSION_REFRESH_TTL_SECONDS;

      try {
        process.env.SESSION_ACCESS_TTL_SECONDS = '999999';
        process.env.SESSION_REFRESH_TTL_SECONDS = '999999';

        // An empty passed env must ignore process.env completely and return defaults
        const emptyResult = readSessionTtlConfig({});
        const config = expectOk(emptyResult);
        expect(config.accessTtlMs).toBe(DEFAULT_ACCESS_TTL_MS);
        expect(config.refreshTtlMs).toBe(DEFAULT_REFRESH_TTL_MS);

        // Explicit parameters must override anything without interference from process.env
        const customResult = readSessionTtlConfig({
          SESSION_ACCESS_TTL_SECONDS: '1800',
          SESSION_REFRESH_TTL_SECONDS: '86400',
        });
        const customConfig = expectOk(customResult);
        expect(customConfig.accessTtlMs).toBe(1800 * 1000);
        expect(customConfig.refreshTtlMs).toBe(86400 * 1000);
      } finally {
        if (origAccess === undefined) delete process.env.SESSION_ACCESS_TTL_SECONDS;
        else process.env.SESSION_ACCESS_TTL_SECONDS = origAccess;

        if (origRefresh === undefined) delete process.env.SESSION_REFRESH_TTL_SECONDS;
        else process.env.SESSION_REFRESH_TTL_SECONDS = origRefresh;
      }
    });
  });
});
