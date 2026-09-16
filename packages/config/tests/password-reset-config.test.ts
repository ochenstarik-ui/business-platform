import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  PASSWORD_RESET_ENV,
  readPasswordResetConfig,
} from '../src/index.js';

describe('FND-CFG-14 — password reset configuration parsing and validation', () => {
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
    it('exports PASSWORD_RESET_ENV with exact mapping', () => {
      expect(PASSWORD_RESET_ENV).toEqual({
        linkTtlMinutes: 'PASSWORD_RESET_LINK_TTL_MINUTES',
        resendCooldownSeconds: 'PASSWORD_RESET_RESEND_COOLDOWN_SECONDS',
        maxActiveLinks: 'PASSWORD_RESET_MAX_ACTIVE_LINKS',
      });
    });

    it('freezes PASSWORD_RESET_ENV', () => {
      expect(Object.isFrozen(PASSWORD_RESET_ENV)).toBe(true);
    });

    it('exports readPasswordResetConfig function', () => {
      expect(typeof readPasswordResetConfig).toBe('function');
    });
  });

  describe('2. Default values (Happy Path with empty / omitted env)', () => {
    it('returns exact defaults for empty env object', () => {
      const result = readPasswordResetConfig({});
      const config = expectOk(result);

      // Default: 60 minutes = 3_600_000 ms, 60 seconds = 60_000 ms, 3 links
      expect(config).toEqual({
        linkTtlMs: 3_600_000,
        resendCooldownMs: 60_000,
        maxActiveLinks: 3,
      });
    });

    it('returns exact defaults when all env values are undefined', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: undefined,
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: undefined,
        PASSWORD_RESET_MAX_ACTIVE_LINKS: undefined,
      });
      const config = expectOk(result);

      expect(config).toEqual({
        linkTtlMs: 3_600_000,
        resendCooldownMs: 60_000,
        maxActiveLinks: 3,
      });
    });

    it('treats empty strings and whitespace-only strings as absent, falling back to defaults', () => {
      const whitespaceVariants = ['', ' ', '   ', '\t', '\n', '\r\n', ' \t \r\n '];

      for (const val of whitespaceVariants) {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: val,
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: val,
          PASSWORD_RESET_MAX_ACTIVE_LINKS: val,
        });
        const config = expectOk(result);

        expect(config).toEqual({
          linkTtlMs: 3_600_000,
          resendCooldownMs: 60_000,
          maxActiveLinks: 3,
        });
      }
    });

    it('returns a frozen PasswordResetConfig object', () => {
      const result = readPasswordResetConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Valid explicit values and conversions', () => {
    it('parses valid custom values and converts minutes and seconds to milliseconds', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '120',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '180',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '5',
      });
      const config = expectOk(result);

      expect(config).toEqual({
        linkTtlMs: 120 * 60 * 1000, // 7_200_000 ms
        resendCooldownMs: 180 * 1000, // 180_000 ms
        maxActiveLinks: 5,
      });
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '  90  ',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '\t90\n',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '  4 ',
      });
      const config = expectOk(result);

      expect(config).toEqual({
        linkTtlMs: 90 * 60 * 1000,
        resendCooldownMs: 90 * 1000,
        maxActiveLinks: 4,
      });
    });

    it('accepts valid values with a leading plus sign', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '+60',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '+30',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '+1',
      });
      const config = expectOk(result);

      expect(config).toEqual({
        linkTtlMs: 60 * 60 * 1000,
        resendCooldownMs: 30 * 1000,
        maxActiveLinks: 1,
      });
    });

    it('accepts trimmed values with leading plus sign', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '  +120  ',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: ' +45 ',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: ' +7 ',
      });
      const config = expectOk(result);

      expect(config).toEqual({
        linkTtlMs: 120 * 60 * 1000,
        resendCooldownMs: 45 * 1000,
        maxActiveLinks: 7,
      });
    });
  });

  describe('4. Boundary values for each field', () => {
    describe('PASSWORD_RESET_LINK_TTL_MINUTES: [5..1440]', () => {
      it('accepts minimum boundary: 5 minutes (300 000 ms)', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '5',
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '60',
        });
        const config = expectOk(result);
        expect(config.linkTtlMs).toBe(300_000);
      });

      it('accepts maximum boundary: 1440 minutes (86 400 000 ms = 24 hours)', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '1440',
        });
        const config = expectOk(result);
        expect(config.linkTtlMs).toBe(86_400_000);
      });

      it('rejects below minimum: 4 minutes', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '4',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects 0 minutes', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '0',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects above maximum: 1441 minutes', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '1441',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: [30..3600]', () => {
      it('accepts minimum boundary: 30 seconds (30 000 ms)', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '30',
        });
        const config = expectOk(result);
        expect(config.resendCooldownMs).toBe(30_000);
      });

      it('accepts maximum boundary: 3600 seconds (3 600 000 ms = 1 hour, default TTL is 60 min = 3 600 000 ms)', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '3600',
        });
        const config = expectOk(result);
        expect(config.resendCooldownMs).toBe(3_600_000);
      });

      it('rejects below minimum: 29 seconds', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '29',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects 0 seconds', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '0',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects above maximum: 3601 seconds', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '120',
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '3601',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('PASSWORD_RESET_MAX_ACTIVE_LINKS: [1..10]', () => {
      it('accepts minimum boundary: 1 link', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_MAX_ACTIVE_LINKS: '1',
        });
        const config = expectOk(result);
        expect(config.maxActiveLinks).toBe(1);
      });

      it('accepts maximum boundary: 10 links', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_MAX_ACTIVE_LINKS: '10',
        });
        const config = expectOk(result);
        expect(config.maxActiveLinks).toBe(10);
      });

      it('rejects below minimum: 0 links', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_MAX_ACTIVE_LINKS: '0',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_MAX_ACTIVE_LINKS');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects above maximum: 11 links', () => {
        const result = readPasswordResetConfig({
          PASSWORD_RESET_MAX_ACTIVE_LINKS: '11',
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('PASSWORD_RESET_MAX_ACTIVE_LINKS');
        expect(details.reason).toBe('invalid_value');
      });
    });
  });

  describe('5. Strict integer parsing (non-digits, floats, hex, exponents, garbage)', () => {
    const invalidFormatSamples = [
      '60.0',
      '60.5',
      '5.0',
      '1.0',
      '6e1',
      '1e2',
      '5e0',
      '0x3c',
      '0x10',
      '0b111100',
      '0o74',
      '60abc',
      '60_000',
      ' 60 60',
      '60 60',
      '-60',
      '-1',
      '-0',
      '++60',
      '+-60',
      '+ 60',
      'NaN',
      'Infinity',
      '-Infinity',
      'null',
      'undefined',
      'sixty',
    ];

    describe('Strict parsing for PASSWORD_RESET_LINK_TTL_MINUTES', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readPasswordResetConfig({
            PASSWORD_RESET_LINK_TTL_MINUTES: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for PASSWORD_RESET_RESEND_COOLDOWN_SECONDS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readPasswordResetConfig({
            PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Strict parsing for PASSWORD_RESET_MAX_ACTIVE_LINKS', () => {
      for (const sample of invalidFormatSamples) {
        it(`rejects invalid format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readPasswordResetConfig({
            PASSWORD_RESET_MAX_ACTIVE_LINKS: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('PASSWORD_RESET_MAX_ACTIVE_LINKS');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });
  });

  describe('6. Cross-field validation: cooldown cannot exceed link TTL (resendCooldownMs > linkTtlMs)', () => {
    it('rejects when resendCooldownMs > linkTtlMs (spec example: 5 min TTL vs 600 s cooldown)', () => {
      // 5 min = 300 s (300 000 ms); 600 s = 600 000 ms. 600 000 > 300 000 -> reject
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '5',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '600',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects when cooldown is just 1 second greater than link TTL', () => {
      // 5 min = 300 s; 301 s cooldown -> reject
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '5',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '301',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('accepts when resendCooldownMs is exactly equal to linkTtlMs (boundary: equal is valid)', () => {
      // 5 min = 300 s (300 000 ms); 300 s = 300 000 ms -> valid (not greater)
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '5',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '300',
      });
      const config = expectOk(result);
      expect(config.linkTtlMs).toBe(300_000);
      expect(config.resendCooldownMs).toBe(300_000);
    });

    it('accepts when resendCooldownMs is strictly less than linkTtlMs', () => {
      // 5 min = 300 s (300 000 ms); 299 s = 299 000 ms -> valid
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '5',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '299',
      });
      const config = expectOk(result);
      expect(config.linkTtlMs).toBe(300_000);
      expect(config.resendCooldownMs).toBe(299_000);
    });

    it('accepts 3600 seconds cooldown with 60 minutes TTL (both equal 3 600 000 ms)', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '60',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '3600',
      });
      const config = expectOk(result);
      expect(config.linkTtlMs).toBe(3_600_000);
      expect(config.resendCooldownMs).toBe(3_600_000);
    });
  });

  describe('7. Order of validation failures (first found returned according to PASSWORD_RESET_ENV)', () => {
    it('fails on linkTtlMinutes when all fields are invalid', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: 'invalid-min',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: 'invalid-sec',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: 'invalid-links',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on linkTtlMinutes when both linkTtlMinutes and maxActiveLinks are invalid', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '2',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '99',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_LINK_TTL_MINUTES');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on resendCooldownSeconds when resendCooldownSeconds and maxActiveLinks are invalid', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '60',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '10',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '99',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_RESEND_COOLDOWN_SECONDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on maxActiveLinks when only maxActiveLinks is invalid', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: '60',
        PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '60',
        PASSWORD_RESET_MAX_ACTIVE_LINKS: '0',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('PASSWORD_RESET_MAX_ACTIVE_LINKS');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains only field and reason (exact error shape)', () => {
      const result = readPasswordResetConfig({
        PASSWORD_RESET_LINK_TTL_MINUTES: 'bad',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('8. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origMin = process.env.PASSWORD_RESET_LINK_TTL_MINUTES;
      const origSec = process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS;
      const origMax = process.env.PASSWORD_RESET_MAX_ACTIVE_LINKS;

      try {
        process.env.PASSWORD_RESET_LINK_TTL_MINUTES = '999999';
        process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS = '999999';
        process.env.PASSWORD_RESET_MAX_ACTIVE_LINKS = '999999';

        // An empty passed env must ignore process.env completely and return defaults
        const emptyResult = readPasswordResetConfig({});
        const config = expectOk(emptyResult);
        expect(config.linkTtlMs).toBe(3_600_000);
        expect(config.resendCooldownMs).toBe(60_000);
        expect(config.maxActiveLinks).toBe(3);

        // Explicit parameters must override anything without interference from process.env
        const customResult = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: '30',
          PASSWORD_RESET_RESEND_COOLDOWN_SECONDS: '45',
          PASSWORD_RESET_MAX_ACTIVE_LINKS: '2',
        });
        const customConfig = expectOk(customResult);
        expect(customConfig.linkTtlMs).toBe(30 * 60 * 1000);
        expect(customConfig.resendCooldownMs).toBe(45 * 1000);
        expect(customConfig.maxActiveLinks).toBe(2);
      } finally {
        if (origMin === undefined) delete process.env.PASSWORD_RESET_LINK_TTL_MINUTES;
        else process.env.PASSWORD_RESET_LINK_TTL_MINUTES = origMin;

        if (origSec === undefined) delete process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS;
        else process.env.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS = origSec;

        if (origMax === undefined) delete process.env.PASSWORD_RESET_MAX_ACTIVE_LINKS;
        else process.env.PASSWORD_RESET_MAX_ACTIVE_LINKS = origMax;
      }
    });
  });
});
