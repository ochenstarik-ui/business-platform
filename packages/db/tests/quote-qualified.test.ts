import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { quoteQualifiedIdentifier } from '../src/index.js';

describe('DB-3 — quoteQualifiedIdentifier', () => {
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

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(['field', 'reason']);
    }
  }

  describe('Requirement 1: Two-part qualified identifiers (schema.table)', () => {
    it('quotes schema.table into "schema"."table"', () => {
      assertOk(quoteQualifiedIdentifier('schema.table'), '"schema"."table"');
    });

    it('quotes standard SQL schema and table names', () => {
      assertOk(quoteQualifiedIdentifier('public.users'), '"public"."users"');
      assertOk(quoteQualifiedIdentifier('auth.tokens'), '"auth"."tokens"');
      assertOk(quoteQualifiedIdentifier('billing.invoices'), '"billing"."invoices"');
    });

    it('quotes snake_case identifiers', () => {
      assertOk(quoteQualifiedIdentifier('my_schema.user_accounts'), '"my_schema"."user_accounts"');
      assertOk(quoteQualifiedIdentifier('audit_log.events_2026'), '"audit_log"."events_2026"');
    });

    it('quotes camelCase and PascalCase identifiers', () => {
      assertOk(quoteQualifiedIdentifier('appSchema.userProfiles'), '"appSchema"."userProfiles"');
      assertOk(quoteQualifiedIdentifier('MainDb.OrdersArchive'), '"MainDb"."OrdersArchive"');
    });

    it('quotes identifiers with internal double quotes doubled in each part', () => {
      assertOk(quoteQualifiedIdentifier('sch"ema.tab"le'), '"sch""ema"."tab""le"');
      assertOk(quoteQualifiedIdentifier('we"ird.col"umn'), '"we""ird"."col""umn"');
      assertOk(quoteQualifiedIdentifier('"quoted".table'), '"""quoted"""."table"');
      assertOk(quoteQualifiedIdentifier('schema."quoted"'), '"schema"."""quoted"""');
      assertOk(quoteQualifiedIdentifier('"s"."t"'), '"""s"""."""t"""');
    });

    it('quotes identifiers starting with underscore or containing numbers', () => {
      assertOk(quoteQualifiedIdentifier('_internal._data'), '"_internal"."_data"');
      assertOk(quoteQualifiedIdentifier('v1.table2'), '"v1"."table2"');
    });

    it('quotes valid non-ASCII / Unicode identifiers in both parts', () => {
      assertOk(quoteQualifiedIdentifier('схема.таблица'), '"схема"."таблица"');
      assertOk(quoteQualifiedIdentifier('учёт.счета'), '"учёт"."счета"');
      assertOk(quoteQualifiedIdentifier('café.commandes'), '"café"."commandes"');
    });

    it('quotes when each part is at the maximum 63-byte limit', () => {
      const part1 = 's'.repeat(63);
      const part2 = 't'.repeat(63);
      assertOk(quoteQualifiedIdentifier(`${part1}.${part2}`), `"${part1}"."${part2}"`);
    });
  });

  describe('Requirement 2: Single-part identifier (table)', () => {
    it('quotes a single table name into "table"', () => {
      assertOk(quoteQualifiedIdentifier('table'), '"table"');
    });

    it('quotes simple single-part identifiers', () => {
      assertOk(quoteQualifiedIdentifier('users'), '"users"');
      assertOk(quoteQualifiedIdentifier('x'), '"x"');
      assertOk(quoteQualifiedIdentifier('orders'), '"orders"');
      assertOk(quoteQualifiedIdentifier('_system'), '"_system"');
    });

    it('quotes single part containing internal double quotes', () => {
      assertOk(quoteQualifiedIdentifier('we"ird'), '"we""ird"');
      assertOk(quoteQualifiedIdentifier('"'), '""""');
      assertOk(quoteQualifiedIdentifier('""'), '""""""');
    });

    it('quotes single part with non-ASCII characters', () => {
      assertOk(quoteQualifiedIdentifier('пользователи'), '"пользователи"');
      assertOk(quoteQualifiedIdentifier('счёт'), '"счёт"');
    });

    it('quotes single part of maximum 63-byte length', () => {
      const name63 = 'a'.repeat(63);
      assertOk(quoteQualifiedIdentifier(name63), `"${name63}"`);
    });
  });

  describe('Requirement 3: Three-part identifier (db.schema.table)', () => {
    it('quotes db.schema.table into "db"."schema"."table"', () => {
      assertOk(quoteQualifiedIdentifier('db.schema.table'), '"db"."schema"."table"');
    });

    it('quotes standard three-part database object identifiers', () => {
      assertOk(
        quoteQualifiedIdentifier('krona_prod.public.users'),
        '"krona_prod"."public"."users"',
      );
      assertOk(
        quoteQualifiedIdentifier('analytics.raw_events.clicks'),
        '"analytics"."raw_events"."clicks"',
      );
    });

    it('quotes three-part identifiers with internal double quotes', () => {
      assertOk(
        quoteQualifiedIdentifier('d"b.sch"ema.tab"le'),
        '"d""b"."sch""ema"."tab""le"',
      );
    });

    it('quotes three-part identifiers with Unicode characters', () => {
      assertOk(
        quoteQualifiedIdentifier('база.схема.таблица'),
        '"база"."схема"."таблица"',
      );
    });

    it('quotes three-part identifiers when each part is 63 bytes', () => {
      const p1 = 'd'.repeat(63);
      const p2 = 's'.repeat(63);
      const p3 = 't'.repeat(63);
      assertOk(
        quoteQualifiedIdentifier(`${p1}.${p2}.${p3}`),
        `"${p1}"."${p2}"."${p3}"`,
      );
    });
  });

  describe('Requirement 4: Forwarding quoteIdentifier validation errors', () => {
    it('returns empty when part is only whitespace', () => {
      assertValidationError(quoteQualifiedIdentifier('schema.   '), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(quoteQualifiedIdentifier('   .table'), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(quoteQualifiedIdentifier('schema. '), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(quoteQualifiedIdentifier('db. .table'), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(quoteQualifiedIdentifier('   '), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('returns invalid_char when any part contains null bytes U+0000', () => {
      assertValidationError(quoteQualifiedIdentifier('schema.table\0'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('sche\0ma.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('\0.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('db.sche\0ma.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns invalid_char when any part contains control characters U+0001..U+001F', () => {
      assertValidationError(quoteQualifiedIdentifier('schema.tab\u0007le'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('sch\u001fema.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('db.schema.tab\u0001le'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns invalid_char for newlines, carriage returns, and tabs in any part', () => {
      assertValidationError(quoteQualifiedIdentifier('schema.tab\nle'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('schema\r.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('schema\t.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(quoteQualifiedIdentifier('db.schema\r\n.table'), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns too_long when any part exceeds 63 bytes', () => {
      const tooLongPart = 'a'.repeat(64);
      assertValidationError(quoteQualifiedIdentifier(`schema.${tooLongPart}`), {
        field: 'identifier',
        reason: 'too_long',
      });
      assertValidationError(quoteQualifiedIdentifier(`${tooLongPart}.table`), {
        field: 'identifier',
        reason: 'too_long',
      });
      assertValidationError(quoteQualifiedIdentifier(`db.schema.${tooLongPart}`), {
        field: 'identifier',
        reason: 'too_long',
      });
      assertValidationError(quoteQualifiedIdentifier(`db.${tooLongPart}.table`), {
        field: 'identifier',
        reason: 'too_long',
      });
      assertValidationError(quoteQualifiedIdentifier(`${tooLongPart}.schema.table`), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('returns too_long for multibyte UTF-8 parts exceeding 63 bytes', () => {
      const cyrillicTooLong = 'ж'.repeat(32);
      assertValidationError(quoteQualifiedIdentifier(`schema.${cyrillicTooLong}`), {
        field: 'identifier',
        reason: 'too_long',
      });
    });
  });

  describe('Requirement 5: Empty part rejection (empty_part)', () => {
    it('rejects trailing dot (schema.) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('schema.'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects leading dot (.table) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('.table'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects consecutive dots in middle (a..b) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('a..b'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects single dot (.) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('.'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects two dots (..) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('..'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects empty parts in three-part notation (db..table, db.schema.) with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier('db..table'), {
        field: 'identifier',
        reason: 'empty_part',
      });
      assertValidationError(quoteQualifiedIdentifier('db.schema.'), {
        field: 'identifier',
        reason: 'empty_part',
      });
      assertValidationError(quoteQualifiedIdentifier('.schema.table'), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });
  });

  describe('Requirement 6: More than 3 parts rejection (too_many_parts)', () => {
    it('rejects 4 parts (a.b.c.d) with too_many_parts', () => {
      assertValidationError(quoteQualifiedIdentifier('a.b.c.d'), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('rejects realistic 4-part names with too_many_parts', () => {
      assertValidationError(quoteQualifiedIdentifier('cluster.database.schema.table'), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('rejects 5 or more parts with too_many_parts', () => {
      assertValidationError(quoteQualifiedIdentifier('a.b.c.d.e'), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
      assertValidationError(quoteQualifiedIdentifier('one.two.three.four.five.six'), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });
  });

  describe('Requirement 7: Non-string and empty string handling', () => {
    it('rejects entirely empty string ("") with empty_part', () => {
      assertValidationError(quoteQualifiedIdentifier(''), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('rejects null with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier(null as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects undefined with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier(undefined as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects numbers with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier(123 as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(quoteQualifiedIdentifier(0 as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects booleans with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier(true as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(quoteQualifiedIdentifier(false as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects objects and arrays with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier({} as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(quoteQualifiedIdentifier([] as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(quoteQualifiedIdentifier({ table: 'users' } as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });

    it('rejects symbols and functions with invalid_type', () => {
      assertValidationError(quoteQualifiedIdentifier(Symbol('table') as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
      assertValidationError(quoteQualifiedIdentifier((() => {}) as unknown as string), {
        field: 'identifier',
        reason: 'invalid_type',
      });
    });
  });

  describe('Requirement 8: SQL injection defense and complete quoting', () => {
    it('escapes SQL injection payloads across qualified parts', () => {
      const payload1 = 'public.users; DROP TABLE users; --';
      assertOk(quoteQualifiedIdentifier(payload1), '"public"."users; DROP TABLE users; --"');

      const payload2 = 'schema" OR "1"="1.table';
      assertOk(quoteQualifiedIdentifier(payload2), '"schema"" OR ""1""=""1"."table"');

      const payload3 = 'public.users"; DROP TABLE users; --';
      assertOk(quoteQualifiedIdentifier(payload3), '"public"."users""; DROP TABLE users; --"');

      const payload4 = 'db.schema.admin\'--';
      assertOk(quoteQualifiedIdentifier(payload4), '"db"."schema"."admin\'--"');
    });

    it('guarantees each part is individually double-quoted and separated by a single dot', () => {
      const res = quoteQualifiedIdentifier('a.b.c');
      assertOk(res, '"a"."b"."c"');

      if (isOk(res)) {
        const parts = res.value.split('.');
        expect(parts).toHaveLength(3);
        for (const part of parts) {
          expect(part.startsWith('"')).toBe(true);
          expect(part.endsWith('"')).toBe(true);
        }
      }
    });
  });

  describe('Requirement 9: Return contract and error shape', () => {
    it('never throws an exception on invalid inputs', () => {
      expect(() => quoteQualifiedIdentifier(null as unknown as string)).not.toThrow();
      expect(() => quoteQualifiedIdentifier(undefined as unknown as string)).not.toThrow();
      expect(() => quoteQualifiedIdentifier('')).not.toThrow();
      expect(() => quoteQualifiedIdentifier('...')).not.toThrow();
      expect(() => quoteQualifiedIdentifier('a.b.c.d.e')).not.toThrow();
      expect(() => quoteQualifiedIdentifier('table\0')).not.toThrow();
    });

    it('error details contains only field and reason', () => {
      const testCases = [
        { input: '', expectedReason: 'empty_part' },
        { input: null as unknown as string, expectedReason: 'invalid_type' },
        { input: 'a.b.c.d', expectedReason: 'too_many_parts' },
        { input: 'a..b', expectedReason: 'empty_part' },
        { input: 'a.   ', expectedReason: 'empty' },
        { input: 'a.\0', expectedReason: 'invalid_char' },
        { input: 'a.' + 'b'.repeat(64), expectedReason: 'too_long' },
      ];

      for (const { input, expectedReason } of testCases) {
        const result = quoteQualifiedIdentifier(input);
        assertValidationError(result, {
          field: 'identifier',
          reason: expectedReason,
        });
      }
    });
  });
});
