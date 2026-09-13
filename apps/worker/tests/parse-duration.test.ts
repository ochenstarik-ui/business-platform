import { describe, expect, it } from 'vitest';
import { isErr, isOk, ValidationError, type Result } from '@krona/core';
import { parseDuration } from '../src/index.js';
import { parseDuration as parseDurationDirect } from '../src/parse-duration.js';

describe('WORKER-1 — parseDuration', () => {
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

  function getDetails(err: ValidationError): Record<string, unknown> {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('Surface and Exports', () => {
    it('exports parseDuration from apps/worker/src/index.ts', () => {
      expect(typeof parseDuration).toBe('function');
    });

    it('exports parseDuration from apps/worker/src/parse-duration.ts directly', () => {
      expect(typeof parseDurationDirect).toBe('function');
      expect(parseDurationDirect).toBe(parseDuration);
    });
  });

  describe('Requirement 1: <integer><unit> with units ms|s|m|h|d', () => {
    it('parses milliseconds (ms -> 1)', () => {
      expect(expectOk(parseDuration('1ms'))).toBe(1);
      expect(expectOk(parseDuration('500ms'))).toBe(500);
      expect(expectOk(parseDuration('1000ms'))).toBe(1000);
      expect(expectOk(parseDuration('9999ms'))).toBe(9999);
    });

    it('parses seconds (s -> 1000)', () => {
      expect(expectOk(parseDuration('1s'))).toBe(1000);
      expect(expectOk(parseDuration('30s'))).toBe(30000);
      expect(expectOk(parseDuration('60s'))).toBe(60000);
      expect(expectOk(parseDuration('120s'))).toBe(120000);
    });

    it('parses minutes (m -> 60000)', () => {
      expect(expectOk(parseDuration('1m'))).toBe(60000);
      expect(expectOk(parseDuration('5m'))).toBe(300000);
      expect(expectOk(parseDuration('15m'))).toBe(900000);
      expect(expectOk(parseDuration('60m'))).toBe(3600000);
    });

    it('parses hours (h -> 3600000)', () => {
      expect(expectOk(parseDuration('1h'))).toBe(3600000);
      expect(expectOk(parseDuration('2h'))).toBe(7200000);
      expect(expectOk(parseDuration('12h'))).toBe(43200000);
      expect(expectOk(parseDuration('24h'))).toBe(86400000);
    });

    it('parses days (d -> 86400000)', () => {
      expect(expectOk(parseDuration('1d'))).toBe(86400000);
      expect(expectOk(parseDuration('2d'))).toBe(172800000);
      expect(expectOk(parseDuration('7d'))).toBe(604800000);
      expect(expectOk(parseDuration('30d'))).toBe(2592000000);
      expect(expectOk(parseDuration('365d'))).toBe(31536000000);
    });
  });

  describe('Requirement 2: Case-insensitivity and whitespace trimming', () => {
    it('handles uppercase and mixed-case units', () => {
      expect(expectOk(parseDuration('500MS'))).toBe(500);
      expect(expectOk(parseDuration('500Ms'))).toBe(500);
      expect(expectOk(parseDuration('500mS'))).toBe(500);
      expect(expectOk(parseDuration('30S'))).toBe(30000);
      expect(expectOk(parseDuration('5M'))).toBe(300000);
      expect(expectOk(parseDuration('2H'))).toBe(7200000);
      expect(expectOk(parseDuration('1D'))).toBe(86400000);
      expect(expectOk(parseDuration('7d'))).toBe(604800000);
    });

    it('trims leading and trailing whitespace', () => {
      expect(expectOk(parseDuration('  10s '))).toBe(10000);
      expect(expectOk(parseDuration('   500ms   '))).toBe(500);
      expect(expectOk(parseDuration('\t5m\n'))).toBe(300000);
      expect(expectOk(parseDuration('\r 2h \t'))).toBe(7200000);
      expect(expectOk(parseDuration('  1D  '))).toBe(86400000);
      expect(expectOk(parseDuration('\n\t  30s  \r\n'))).toBe(30000);
    });
  });

  describe('Requirement 3: Positive integer only -> err(ValidationError { field: "duration", reason: "invalid_value" })', () => {
    it('rejects zero values ("0ms", "0s", "0m", "0h", "0d", "00s", "+0s")', () => {
      const zeroCases = ['0ms', '0s', '0m', '0h', '0d', '00s', '+0s', '000ms', '00h'];
      for (const spec of zeroCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects negative values ("-1ms", "-5s", "-10m", "-2h", "-1d")', () => {
      const negativeCases = ['-1ms', '-5s', '-10m', '-2h', '-1d', '-500ms'];
      for (const spec of negativeCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects fractional values ("1.5h", "0.5s", "2.0m", "1.0d", "0.1ms", "1,5h")', () => {
      const fractionalCases = [
        '1.5h',
        '0.5s',
        '2.0m',
        '1.0d',
        '0.1ms',
        '1,5h',
        '0.0s',
        '10.5m',
        '0.001h',
      ];
      for (const spec of fractionalCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-integer representations (scientific notation)', () => {
      const sciCases = ['1e3s', '1e6ms', '2e0h', '1e-2s'];
      for (const spec of sciCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('Requirement 4: Missing or unknown unit -> err(ValidationError { field: "duration", reason: "invalid_unit" })', () => {
    it('rejects missing units ("100", "1", "500", " 30 ")', () => {
      const missingCases = ['100', '1', '500', ' 30 ', '10000', '42'];
      for (const spec of missingCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_unit');
      }
    });

    it('rejects unknown units ("5x", "10sec", "5min", "2hours", "1day", "10y", "10w", "100X")', () => {
      const unknownCases = [
        '5x',
        '10sec',
        '5min',
        '2hours',
        '1day',
        '100foo',
        '10y',
        '10w',
        '100X',
        '500b',
        '1000kb',
        '2months',
        '1week',
        '500milliseconds',
        '10s extra',
      ];
      for (const spec of unknownCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_unit');
      }
    });
  });

  describe('Requirement 5: Empty string / garbage / non-string input -> err(ValidationError { field: "duration", reason: "invalid_duration" })', () => {
    it('rejects empty strings and whitespace-only strings', () => {
      const emptyCases = ['', '   ', '\t\n\r', ' '];
      for (const spec of emptyCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_duration');
      }
    });

    it('rejects non-numeric garbage and malformed syntax', () => {
      const garbageCases = [
        'abc',
        'hello',
        'ms',
        's',
        'm',
        'h',
        'd',
        '--10s',
        '++5m',
        's30',
        'foo5m',
        '!@#$%',
        'duration',
        '--ms',
        '10--s',
      ];
      for (const spec of garbageCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_duration');
      }
    });

    it('rejects non-string runtime inputs safely without throwing', () => {
      const nonStringCases = [
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        () => {},
        Symbol('duration'),
      ] as unknown as string[];

      for (const spec of nonStringCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('invalid_duration');
      }
    });
  });

  describe('Requirement 6: Overflow protection: result > Number.MAX_SAFE_INTEGER -> err(ValidationError { field: "duration", reason: "overflow" })', () => {
    it('allows durations up to Number.MAX_SAFE_INTEGER in milliseconds', () => {
      const maxSafe = Number.MAX_SAFE_INTEGER;
      const res = parseDuration(`${maxSafe}ms`);
      expect(expectOk(res)).toBe(maxSafe);
    });

    it('rejects millisecond values exceeding Number.MAX_SAFE_INTEGER', () => {
      const overMax = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
      const overMaxCases = [
        `${overMax}ms`,
        '9007199254740992ms',
        '10000000000000000ms',
        '999999999999999999999999999999ms',
      ];
      for (const spec of overMaxCases) {
        const err = expectError(parseDuration(spec));
        const details = getDetails(err);
        expect(details.field).toBe('duration');
        expect(details.reason).toBe('overflow');
      }
    });

    it('rejects second values whose millisecond conversion exceeds Number.MAX_SAFE_INTEGER', () => {
      // 9007199254741 * 1000 = 9007199254741000 > Number.MAX_SAFE_INTEGER (9007199254740991)
      const spec = '9007199254741s';
      const err = expectError(parseDuration(spec));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('overflow');
    });

    it('rejects minute values whose millisecond conversion exceeds Number.MAX_SAFE_INTEGER', () => {
      // 150119987580 * 60000 = 9007199254800000 > Number.MAX_SAFE_INTEGER
      const spec = '150119987580m';
      const err = expectError(parseDuration(spec));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('overflow');
    });

    it('rejects hour values whose millisecond conversion exceeds Number.MAX_SAFE_INTEGER', () => {
      // 2501999793 * 3600000 = 9007199254800000 > Number.MAX_SAFE_INTEGER
      const spec = '2501999793h';
      const err = expectError(parseDuration(spec));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('overflow');
    });

    it('rejects day values whose millisecond conversion exceeds Number.MAX_SAFE_INTEGER', () => {
      // 104249992 * 86400000 = 9007199308800000 > Number.MAX_SAFE_INTEGER
      const spec = '104249992d';
      const err = expectError(parseDuration(spec));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('overflow');
    });
  });

  describe('Requirement 7: Result contract, safe number, no secret reflection, no throw', () => {
    it('returns a safe integer number on success', () => {
      const res = parseDuration('30s');
      const val = expectOk(res);
      expect(typeof val).toBe('number');
      expect(Number.isSafeInteger(val)).toBe(true);
    });

    it('does not reflect sensitive user input in error details for invalid_unit', () => {
      const badInput = '5SECRET_LEAK_TOKEN_x';
      const err = expectError(parseDuration(badInput));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('invalid_unit');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('SECRET_LEAK_TOKEN');
    });

    it('does not reflect sensitive user input in error details for invalid_duration', () => {
      const badInput = '<script>alert("xss")</script>';
      const err = expectError(parseDuration(badInput));
      const details = getDetails(err);
      expect(details.field).toBe('duration');
      expect(details.reason).toBe('invalid_duration');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('<script>');
    });

    it('never throws exceptions regardless of input', () => {
      const anomalousInputs = [
        '',
        '   ',
        null,
        undefined,
        NaN as unknown as string,
        Infinity as unknown as string,
        -Infinity as unknown as string,
        {
          [Symbol.toPrimitive]: () => {
            throw new Error('primitive bomb');
          },
        } as unknown as string,
      ];

      for (const input of anomalousInputs) {
        expect(() => parseDuration(input)).not.toThrow();
      }
    });
  });
});
