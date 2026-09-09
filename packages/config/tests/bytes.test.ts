import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { parseBytes } from '../src/index.js';

describe('CFG-10 — parseBytes', () => {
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

  describe('Requirement 1: <целое><единица>, единицы (регистронезависимо)', () => {
    describe('Decimal units (B, KB, MB, GB)', () => {
      it('parses bytes (B -> 1)', () => {
        expect(expectOk(parseBytes('1B'))).toBe(1);
        expect(expectOk(parseBytes('500B'))).toBe(500);
        expect(expectOk(parseBytes('1024B'))).toBe(1024);
      });

      it('parses kilobytes (KB -> 1000)', () => {
        expect(expectOk(parseBytes('1KB'))).toBe(1_000);
        expect(expectOk(parseBytes('5KB'))).toBe(5_000);
        expect(expectOk(parseBytes('250KB'))).toBe(250_000);
      });

      it('parses megabytes (MB -> 1000000)', () => {
        expect(expectOk(parseBytes('1MB'))).toBe(1_000_000);
        expect(expectOk(parseBytes('2MB'))).toBe(2_000_000);
        expect(expectOk(parseBytes('50MB'))).toBe(50_000_000);
      });

      it('parses gigabytes (GB -> 1000000000)', () => {
        expect(expectOk(parseBytes('1GB'))).toBe(1_000_000_000);
        expect(expectOk(parseBytes('3GB'))).toBe(3_000_000_000);
        expect(expectOk(parseBytes('8GB'))).toBe(8_000_000_000);
      });
    });

    describe('Binary units (KiB, MiB, GiB)', () => {
      it('parses kibibytes (KiB -> 1024)', () => {
        expect(expectOk(parseBytes('1KiB'))).toBe(1_024);
        expect(expectOk(parseBytes('4KiB'))).toBe(4_096);
        expect(expectOk(parseBytes('16KiB'))).toBe(16_384);
      });

      it('parses mebibytes (MiB -> 1048576)', () => {
        expect(expectOk(parseBytes('1MiB'))).toBe(1_048_576);
        expect(expectOk(parseBytes('2MiB'))).toBe(2_097_152);
        expect(expectOk(parseBytes('10MiB'))).toBe(10_485_760);
      });

      it('parses gibibytes (GiB -> 1073741824)', () => {
        expect(expectOk(parseBytes('1GiB'))).toBe(1_073_741_824);
        expect(expectOk(parseBytes('2GiB'))).toBe(2_147_483_648);
        expect(expectOk(parseBytes('4GiB'))).toBe(4_294_967_296);
      });
    });

    describe('Case-insensitivity', () => {
      it('handles lowercase decimal units (b, kb, mb, gb)', () => {
        expect(expectOk(parseBytes('500b'))).toBe(500);
        expect(expectOk(parseBytes('2kb'))).toBe(2_000);
        expect(expectOk(parseBytes('5mb'))).toBe(5_000_000);
        expect(expectOk(parseBytes('3gb'))).toBe(3_000_000_000);
      });

      it('handles mixed case decimal units (Kb, kB, Mb, mB, Gb, gB)', () => {
        expect(expectOk(parseBytes('2Kb'))).toBe(2_000);
        expect(expectOk(parseBytes('2kB'))).toBe(2_000);
        expect(expectOk(parseBytes('5Mb'))).toBe(5_000_000);
        expect(expectOk(parseBytes('5mB'))).toBe(5_000_000);
        expect(expectOk(parseBytes('3Gb'))).toBe(3_000_000_000);
        expect(expectOk(parseBytes('3gB'))).toBe(3_000_000_000);
      });

      it('handles case variations in binary units (kib, KIB, Kib, mib, MIB, Mib, gib, GIB, Gib)', () => {
        expect(expectOk(parseBytes('1kib'))).toBe(1_024);
        expect(expectOk(parseBytes('1KIB'))).toBe(1_024);
        expect(expectOk(parseBytes('1Kib'))).toBe(1_024);
        expect(expectOk(parseBytes('1mib'))).toBe(1_048_576);
        expect(expectOk(parseBytes('1MIB'))).toBe(1_048_576);
        expect(expectOk(parseBytes('1Mib'))).toBe(1_048_576);
        expect(expectOk(parseBytes('1gib'))).toBe(1_073_741_824);
        expect(expectOk(parseBytes('1GIB'))).toBe(1_073_741_824);
        expect(expectOk(parseBytes('1Gib'))).toBe(1_073_741_824);
      });
    });
  });

  describe('Requirement 2: Whitespace trimming', () => {
    it('trims leading and trailing whitespace', () => {
      expect(expectOk(parseBytes('  10MB  '))).toBe(10_000_000);
      expect(expectOk(parseBytes('\t500B\n'))).toBe(500);
      expect(expectOk(parseBytes('   1KiB   '))).toBe(1_024);
    });

    it('allows spaces between number and unit', () => {
      expect(expectOk(parseBytes('10 MB'))).toBe(10_000_000);
      expect(expectOk(parseBytes('  10 MB  '))).toBe(10_000_000);
      expect(expectOk(parseBytes('500 B'))).toBe(500);
      expect(expectOk(parseBytes('1 KiB'))).toBe(1_024);
    });

    it('allows multiple spaces or tabs between number and unit', () => {
      expect(expectOk(parseBytes('10    MB'))).toBe(10_000_000);
      expect(expectOk(parseBytes('10\tMB'))).toBe(10_000_000);
      expect(expectOk(parseBytes('  \t 2   GB \r\n '))).toBe(2_000_000_000);
    });
  });

  describe('Requirement 3: Positive integer only -> err(ValidationError { field: "bytes", reason: "invalid_value" })', () => {
    it('rejects zero ("0B", "0MB", "0 KiB")', () => {
      const cases = ['0B', '0MB', '0 KiB', '00B', '+0MB'];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects negative values ("-1B", "-5MB", "-10KiB")', () => {
      const cases = ['-1B', '-5MB', '-10KiB', '-500 B'];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects fractional values ("1.5MB", "0.5B", "2.0GB", "10,5MB")', () => {
      const cases = ['1.5MB', '0.5B', '2.0GB', '1.0KiB', '0.1KB', '10,5MB'];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects numbers in scientific notation or non-integer representations', () => {
      const cases = ['1e3MB', '1e6B', '2e0GB'];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('Requirement 4: Missing or unknown unit -> err(ValidationError { field: "bytes", reason: "invalid_unit" })', () => {
    it('rejects missing unit ("100", "500", "1")', () => {
      const cases = ['100', ' 500 ', '1', '100000'];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_unit');
      }
    });

    it('rejects unknown units ("5XB", "10TB", "1PB", "500bits", "10foo", "100X")', () => {
      const cases = [
        '5XB',
        '10TB',
        '1PB',
        '500bits',
        '10foo',
        '100X',
        '42K',
        '42M',
        '100bytes',
        '10Ki',
        '10 MB extra',
      ];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_unit');
      }
    });
  });

  describe('Requirement 5: Empty string / garbage / non-string input -> err(ValidationError { field: "bytes", reason: "invalid_size" })', () => {
    it('rejects empty strings and whitespace-only strings', () => {
      const cases = ['', '   ', '\t\n\r', ' '];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_size');
      }
    });

    it('rejects non-numeric garbage and malformed syntax', () => {
      const cases = [
        'abc',
        'hello world',
        'MB',
        'KiB',
        'B',
        '--MB',
        '++10MB',
        'MB10',
        '!@#$%^',
        'something 10MB',
      ];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_size');
      }
    });

    it('rejects non-string runtime inputs safely without throwing', () => {
      const nonStrings = [
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        () => {},
        Symbol('test'),
      ] as unknown as string[];

      for (const input of nonStrings) {
        const err = expectError(parseBytes(input));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('invalid_size');
      }
    });
  });

  describe('Requirement 6: Overflow -> err(ValidationError { field: "bytes", reason: "overflow" })', () => {
    it('allows values up to Number.MAX_SAFE_INTEGER', () => {
      const maxSafe = Number.MAX_SAFE_INTEGER;
      const res = parseBytes(`${maxSafe}B`);
      expect(expectOk(res)).toBe(maxSafe);
    });

    it('rejects values exceeding Number.MAX_SAFE_INTEGER in bytes (B)', () => {
      const overMax = BigInt(Number.MAX_SAFE_INTEGER) + 1n;
      const err = expectError(parseBytes(`${overMax}B`));
      const details = getDetails(err);
      expect(details.field).toBe('bytes');
      expect(details.reason).toBe('overflow');
    });

    it('rejects large unit values exceeding Number.MAX_SAFE_INTEGER', () => {
      const cases = [
        '10000000000GB', // 10^10 * 10^9 = 10^19 > 9*10^15
        '9000000000GiB', // 9*10^9 * 2^30 > 9*10^18
        '999999999999999999999999999999B',
        '10000000000000000B',
      ];
      for (const spec of cases) {
        const err = expectError(parseBytes(spec));
        const details = getDetails(err);
        expect(details.field).toBe('bytes');
        expect(details.reason).toBe('overflow');
      }
    });
  });

  describe('Requirement 7: Result contract, safe number, no reflected input, no throw', () => {
    it('returns a safe integer number on success', () => {
      const res = parseBytes('10MB');
      const val = expectOk(res);
      expect(typeof val).toBe('number');
      expect(Number.isSafeInteger(val)).toBe(true);
    });

    it('does not reflect user input in ValidationError details for invalid_unit', () => {
      const badInput = '5SECRET_LEAK_TOKEN_XB';
      const err = expectError(parseBytes(badInput));
      const details = getDetails(err);
      expect(details.field).toBe('bytes');
      expect(details.reason).toBe('invalid_unit');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('SECRET_LEAK_TOKEN');
    });

    it('does not reflect user input in invalid_size error details', () => {
      const badInput = '<script>alert("xss")</script>';
      const err = expectError(parseBytes(badInput));
      const details = getDetails(err);
      expect(details.field).toBe('bytes');
      expect(details.reason).toBe('invalid_size');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('<script>');
    });

    it('never throws exceptions regardless of input', () => {
      const crazyInputs = [
        '',
        '   ',
        null,
        undefined,
        NaN as unknown as string,
        Infinity as unknown as string,
        { [Symbol.toPrimitive]: () => { throw new Error('boom'); } } as unknown as string,
      ];

      for (const input of crazyInputs) {
        expect(() => parseBytes(input)).not.toThrow();
      }
    });
  });
});
