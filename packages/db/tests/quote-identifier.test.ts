import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { quoteIdentifier } from '../src/index.js';

describe('DB-1 — quoteIdentifier', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(result: Result<string, ValidationError>, expected: string): void {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok("${expected}"), got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(result.value).toBe(expected);
  }

  function assertValidationError(
    result: Result<string, ValidationError>,
    expected: { field: string; reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${expected.reason}), got Ok: "${(result as unknown as { value: string }).value}"`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');

    const { field, reason } = getFieldAndReason(result.error);
    expect(field).toBe(expected.field);
    expect(reason).toBe(expected.reason);
  }

  describe('Requirement 1: Simple name quoting', () => {
    it('quotes a simple table name', () => {
      assertOk(quoteIdentifier('users'), '"users"');
    });

    it('quotes a single-character identifier', () => {
      assertOk(quoteIdentifier('x'), '"x"');
    });

    it('quotes snake_case column names', () => {
      assertOk(quoteIdentifier('created_at'), '"created_at"');
      assertOk(quoteIdentifier('user_account_id'), '"user_account_id"');
    });

    it('quotes camelCase and PascalCase identifiers', () => {
      assertOk(quoteIdentifier('firstName'), '"firstName"');
      assertOk(quoteIdentifier('UserAccounts'), '"UserAccounts"');
    });

    it('quotes identifiers starting with underscore or containing digits', () => {
      assertOk(quoteIdentifier('_internal_id'), '"_internal_id"');
      assertOk(quoteIdentifier('item_123'), '"item_123"');
      assertOk(quoteIdentifier('123numeric_start'), '"123numeric_start"');
    });

    it('quotes valid non-ASCII / Unicode identifiers within byte limit', () => {
      assertOk(quoteIdentifier('пользователи'), '"пользователи"');
      assertOk(quoteIdentifier('счёт'), '"счёт"');
      assertOk(quoteIdentifier('café'), '"café"');
    });
  });

  describe('Requirement 2: Internal double quotes escaped by doubling', () => {
    it('escapes a single internal double quote (specification example we"ird)', () => {
      assertOk(quoteIdentifier('we"ird'), '"we""ird"');
    });

    it('escapes identifier that is only a single double quote', () => {
      assertOk(quoteIdentifier('"'), '""""');
    });

    it('escapes identifier that is two double quotes', () => {
      assertOk(quoteIdentifier('""'), '""""""');
    });

    it('escapes double quotes at the beginning or end of identifier', () => {
      assertOk(quoteIdentifier('"hello'), '"""hello"');
      assertOk(quoteIdentifier('hello"'), '"hello"""');
      assertOk(quoteIdentifier('"quoted"'), '"""quoted"""');
    });

    it('escapes multiple internal double quotes in various positions', () => {
      assertOk(quoteIdentifier('foo""bar'), '"foo""""bar"');
      assertOk(quoteIdentifier('a"b"c"d'), '"a""b""c""d"');
      assertOk(quoteIdentifier('"a"b"'), '"""a""b"""');
    });
  });

  describe('Requirement 3: Empty string and whitespace-only rejection', () => {
    it('rejects an empty string', () => {
      assertValidationError(quoteIdentifier(''), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('rejects a single space', () => {
      assertValidationError(quoteIdentifier(' '), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('rejects multiple spaces', () => {
      assertValidationError(quoteIdentifier('   '), {
        field: 'identifier',
        reason: 'empty',
      });
    });
  });

  describe('Requirement 4: Control characters and null bytes (U+0000..U+001F) rejection', () => {
    it('rejects null byte U+0000 anywhere in identifier', () => {
      assertValidationError(quoteIdentifier('\0'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('users\0'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('\0users'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('use\0rs'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('rejects low control characters U+0001 through U+001F', () => {
      assertValidationError(quoteIdentifier('user\u0001name'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('col\u0007bell'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('col\bname'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('unit\u001fsep'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('rejects newline, carriage return, and tab characters', () => {
      assertValidationError(quoteIdentifier('table\nname'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('table\rname'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('table\r\nname'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('table\tname'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteIdentifier('\t'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });
  });

  describe('Requirement 5: Length limit (> 63 bytes)', () => {
    it('accepts identifier of exactly 63 ASCII bytes', () => {
      const name63 = 'a'.repeat(63);
      assertOk(quoteIdentifier(name63), `"${name63}"`);
    });

    it('rejects ASCII identifier exceeding 63 bytes (64 bytes)', () => {
      const name64 = 'a'.repeat(64);
      assertValidationError(quoteIdentifier(name64), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('rejects significantly longer identifiers (e.g. 128 chars)', () => {
      assertValidationError(quoteIdentifier('col_'.repeat(32)), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('correctly calculates byte length for multi-byte UTF-8 strings', () => {
      // Cyrillic 'ж' is 2 bytes in UTF-8
      // 31 * 2 = 62 bytes + 'a' (1 byte) = 63 bytes -> valid
      const exactly63Bytes = 'ж'.repeat(31) + 'a';
      expect(new TextEncoder().encode(exactly63Bytes).length).toBe(63);
      assertOk(quoteIdentifier(exactly63Bytes), `"${exactly63Bytes}"`);

      // 32 * 2 = 64 bytes -> exceeds 63 bytes limit
      const exceeds63Bytes = 'ж'.repeat(32);
      expect(new TextEncoder().encode(exceeds63Bytes).length).toBe(64);
      assertValidationError(quoteIdentifier(exceeds63Bytes), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('handles 4-byte UTF-8 sequences (emoji)', () => {
      // '🚀' is 4 bytes in UTF-8
      // 15 * 4 = 60 bytes + 'abc' (3 bytes) = 63 bytes -> valid
      const validEmoji = '🚀'.repeat(15) + 'abc';
      expect(new TextEncoder().encode(validEmoji).length).toBe(63);
      assertOk(quoteIdentifier(validEmoji), `"${validEmoji}"`);

      // 16 * 4 = 64 bytes -> exceeds 63 bytes limit
      const tooLongEmoji = '🚀'.repeat(16);
      expect(new TextEncoder().encode(tooLongEmoji).length).toBe(64);
      assertValidationError(quoteIdentifier(tooLongEmoji), {
        field: 'identifier',
        reason: 'too_long',
      });
    });
  });

  describe('Requirement 6: Result always safely double-quoted (SQL injection defense)', () => {
    it('escapes classic SQL injection payloads', () => {
      const payload1 = 'users; DROP TABLE users; --';
      assertOk(quoteIdentifier(payload1), `"${payload1}"`);

      const payload2 = 'users" OR "1"="1';
      assertOk(quoteIdentifier(payload2), '"users"" OR ""1""=""1"');

      const payload3 = 'users"; DROP TABLE users; --';
      assertOk(quoteIdentifier(payload3), '"users""; DROP TABLE users; --"');

      const payload4 = "admin'--";
      assertOk(quoteIdentifier(payload4), `"${payload4}"`);

      const payload5 = "Robert'); DROP TABLE Students;--";
      assertOk(quoteIdentifier(payload5), `"${payload5}"`);
    });

    it('guarantees output always begins and ends with double quote', () => {
      const inputs = [
        'table',
        'a"b',
        '""',
        '123',
        'special-name',
        'select',
        'where',
      ];
      for (const input of inputs) {
        const res = quoteIdentifier(input);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.startsWith('"')).toBe(true);
          expect(res.value.endsWith('"')).toBe(true);
          expect(res.value.length).toBeGreaterThanOrEqual(2);
        }
      }
    });

    it('ensures round-trip unescaping matches original input', () => {
      const inputs = [
        'normal',
        'with"quote',
        'with""two""quotes',
        '"both_ends"',
        'spaces inside name',
        'mixed"symbols\'and;semi:colons',
      ];
      for (const input of inputs) {
        const res = quoteIdentifier(input);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const inner = res.value.slice(1, -1);
          const unescaped = inner.replaceAll('""', '"');
          expect(unescaped).toBe(input);
        }
      }
    });
  });

  describe('Requirement 7: Result pattern and no throw', () => {
    it('never throws exceptions on invalid inputs', () => {
      const untypedQuote = quoteIdentifier as unknown as (name: unknown) => Result<string, ValidationError>;

      expect(() => quoteIdentifier('')).not.toThrow();
      expect(() => quoteIdentifier(' ')).not.toThrow();
      expect(() => quoteIdentifier('\0')).not.toThrow();
      expect(() => quoteIdentifier('a'.repeat(100))).not.toThrow();
      expect(() => untypedQuote(null)).not.toThrow();
      expect(() => untypedQuote(undefined)).not.toThrow();
      expect(() => untypedQuote(123)).not.toThrow();
      expect(() => untypedQuote({})).not.toThrow();
    });

    it('returns ValidationError with exact machine codes for field and reason', () => {
      const res = quoteIdentifier('');
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.code).toBe('VALIDATION_ERROR');
        const { field, reason } = getFieldAndReason(res.error);
        expect(field).toBe('identifier');
        expect(reason).toBe('empty');
      }
    });
  });

  describe('Requirement 8: Non-string input rejection', () => {
    const untypedQuote = quoteIdentifier as unknown as (name: unknown) => Result<string, ValidationError>;

    it('rejects null', () => {
      assertValidationError(untypedQuote(null), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects undefined', () => {
      assertValidationError(untypedQuote(undefined), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects numbers', () => {
      assertValidationError(untypedQuote(123), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(0), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(NaN), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects booleans', () => {
      assertValidationError(untypedQuote(true), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(false), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects objects and arrays', () => {
      assertValidationError(untypedQuote({}), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote({ name: 'users' }), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote([]), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(['users']), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects bigint, symbols, and functions', () => {
      assertValidationError(untypedQuote(123n), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(Symbol('id')), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(untypedQuote(() => 'users'), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });
  });
});
