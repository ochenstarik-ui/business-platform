import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildSetClause } from '../src/index.js';

describe('DB-6 — buildSetClause', () => {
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
    expected: { field?: string | string[]; reason: string },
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
    if (expected.field !== undefined) {
      if (Array.isArray(expected.field)) {
        expect(expected.field).toContain(field);
      } else {
        expect(field).toBe(expected.field);
      }
    }
    expect(reason).toBe(expected.reason);

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(expect.arrayContaining(['reason']));
    }
  }

  const untypedBuild = (
    columns: unknown,
    allowed: unknown,
    startIndex?: unknown,
  ): Result<string, ValidationError> =>
    (
      buildSetClause as unknown as (
        c: unknown,
        a: unknown,
        s?: unknown,
      ) => Result<string, ValidationError>
    )(columns, allowed, startIndex);

  describe('Requirement 1: Generate safe SQL SET clause for UPDATE with allowlist', () => {
    it('generates SET clause for multiple columns: buildSetClause(["name", "email"], ["name", "email", "id"])', () => {
      assertOk(
        buildSetClause(['name', 'email'], ['name', 'email', 'id']),
        'SET "name" = $1, "email" = $2',
      );
    });

    it('generates SET clause for a single column', () => {
      assertOk(buildSetClause(['name'], ['name']), 'SET "name" = $1');
    });

    it('generates SET clause for multiple columns preserving input order', () => {
      assertOk(
        buildSetClause(['email', 'name'], ['name', 'email']),
        'SET "email" = $1, "name" = $2',
      );
      assertOk(
        buildSetClause(['b', 'c', 'a'], ['a', 'b', 'c']),
        'SET "b" = $1, "c" = $2, "a" = $3',
      );
    });

    it('generates SET clause for columns with snake_case and camelCase', () => {
      assertOk(
        buildSetClause(
          ['updated_at', 'companyId'],
          ['id', 'updated_at', 'companyId', 'created_at'],
        ),
        'SET "updated_at" = $1, "companyId" = $2',
      );
    });
  });

  describe('Requirement 2: startIndex shifts placeholder numbering (defaults to 1)', () => {
    it('shifts placeholder numbering with startIndex: buildSetClause(["name"], ["name"], 5)', () => {
      assertOk(buildSetClause(['name'], ['name'], 5), 'SET "name" = $5');
    });

    it('shifts placeholder numbering for multiple columns starting at startIndex', () => {
      assertOk(
        buildSetClause(['name', 'email'], ['name', 'email'], 3),
        'SET "name" = $3, "email" = $4',
      );
    });

    it('uses 1 when startIndex is explicitly 1', () => {
      assertOk(
        buildSetClause(['name', 'email'], ['name', 'email'], 1),
        'SET "name" = $1, "email" = $2',
      );
    });

    it('uses 1 when startIndex is explicitly undefined', () => {
      assertOk(
        buildSetClause(['name'], ['name'], undefined),
        'SET "name" = $1',
      );
    });

    it('handles large startIndex correctly', () => {
      assertOk(
        buildSetClause(['a', 'b'], ['a', 'b'], 100),
        'SET "a" = $100, "b" = $101',
      );
    });
  });

  describe('Requirement 3: Empty columns returns empty_columns error', () => {
    it('returns error when columns array is empty: buildSetClause([], ["name"])', () => {
      assertValidationError(buildSetClause([], ['name']), {
        field: 'set',
        reason: 'empty_columns',
      });
    });

    it('returns error when columns array is empty even with custom startIndex', () => {
      assertValidationError(buildSetClause([], ['name', 'email'], 5), {
        field: 'set',
        reason: 'empty_columns',
      });
    });

    it('rejects untyped undefined/null for columns when allowed is valid', () => {
      assertValidationError(untypedBuild(undefined, ['name']), {
        field: 'set',
        reason: 'empty_columns',
      });
      assertValidationError(untypedBuild(null, ['name']), {
        field: 'set',
        reason: 'empty_columns',
      });
    });
  });

  describe('Requirement 4: Column not in allowed returns field_not_allowed error', () => {
    it('rejects single column not in allowed: buildSetClause(["role"], ["name", "email"])', () => {
      assertValidationError(buildSetClause(['role'], ['name', 'email']), {
        field: 'set',
        reason: 'field_not_allowed',
      });
    });

    it('rejects when one of multiple columns is not in allowed', () => {
      assertValidationError(buildSetClause(['name', 'password'], ['name', 'email']), {
        field: 'set',
        reason: 'field_not_allowed',
      });
    });

    it('is case-sensitive when checking against allowed', () => {
      assertValidationError(buildSetClause(['Name'], ['name']), {
        field: 'set',
        reason: 'field_not_allowed',
      });
    });
  });

  describe('Requirement 5: Duplicate column returns duplicate_column error', () => {
    it('rejects duplicate column in columns array: buildSetClause(["name", "name"], ["name"])', () => {
      assertValidationError(buildSetClause(['name', 'name'], ['name']), {
        field: ['set', 'column', 'columns'],
        reason: 'duplicate_column',
      });
    });

    it('rejects duplicate column among multiple columns', () => {
      assertValidationError(
        buildSetClause(['name', 'email', 'name'], ['name', 'email']),
        {
          field: ['set', 'column', 'columns'],
          reason: 'duplicate_column',
        },
      );
    });

    it('rejects duplicate column regardless of order', () => {
      assertValidationError(
        buildSetClause(['a', 'b', 'c', 'b'], ['a', 'b', 'c']),
        {
          field: ['set', 'column', 'columns'],
          reason: 'duplicate_column',
        },
      );
    });
  });

  describe('Requirement 6: Each column quoted via quoteIdentifier, returning its error on failure', () => {
    it('propagates invalid_char error when column contains null byte', () => {
      assertValidationError(buildSetClause(['col\0'], ['col\0']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates invalid_char error when column contains control characters', () => {
      assertValidationError(buildSetClause(['col\nname'], ['col\nname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(buildSetClause(['col\tname'], ['col\tname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(buildSetClause(['col\rname'], ['col\rname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates too_long error when column exceeds 63 bytes', () => {
      const col64 = 'c'.repeat(64);
      assertValidationError(buildSetClause([col64], [col64]), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('propagates empty error when column is empty string or whitespace only', () => {
      assertValidationError(buildSetClause([''], ['']), {
        field: 'identifier',
        reason: 'empty',
      });
      assertValidationError(buildSetClause(['   '], ['   ']), {
        field: 'identifier',
        reason: 'empty',
      });
    });
  });

  describe('Requirement 7: Empty allowed returns empty_allowed error', () => {
    it('rejects empty allowed array when columns are provided: buildSetClause(["name"], [])', () => {
      assertValidationError(buildSetClause(['name'], []), {
        field: ['set', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects when both columns and allowed are empty', () => {
      const result = buildSetClause([], []);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const { reason } = getFieldAndReason(result.error);
        expect(['empty_allowed', 'empty_columns']).toContain(reason);
      }
    });

    it('rejects untyped undefined/null/non-array allowed', () => {
      assertValidationError(untypedBuild(['name'], undefined), {
        field: ['set', 'allowed'],
        reason: 'empty_allowed',
      });
      assertValidationError(untypedBuild(['name'], null), {
        field: ['set', 'allowed'],
        reason: 'empty_allowed',
      });
      assertValidationError(untypedBuild(['name'], 'name'), {
        field: ['set', 'allowed'],
        reason: 'empty_allowed',
      });
    });
  });

  describe('Requirement 8: startIndex not a positive integer returns invalid_start error', () => {
    it('rejects zero as startIndex', () => {
      assertValidationError(buildSetClause(['name'], ['name'], 0), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects negative integers as startIndex', () => {
      assertValidationError(buildSetClause(['name'], ['name'], -1), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildSetClause(['name'], ['name'], -10), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects floating-point numbers as startIndex', () => {
      assertValidationError(buildSetClause(['name'], ['name'], 1.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildSetClause(['name'], ['name'], 0.99), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildSetClause(['name'], ['name'], -0.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects NaN, Infinity, and -Infinity as startIndex', () => {
      assertValidationError(buildSetClause(['name'], ['name'], Number.NaN), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildSetClause(['name'], ['name'], Number.POSITIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildSetClause(['name'], ['name'], Number.NEGATIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped non-number types as startIndex', () => {
      assertValidationError(untypedBuild(['name'], ['name'], '5'), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['name'], ['name'], null), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['name'], ['name'], true), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['name'], ['name'], {}), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });
  });

  describe('Requirement 9: SQL injection safety, no throw, no reflected input', () => {
    it('does not reflect user-supplied column names in error reason or field', () => {
      const maliciousField = 'secret_column_12345';
      const result = buildSetClause([maliciousField], ['id']);

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const rawJson = JSON.stringify(result.error);
        expect(rawJson).not.toContain(maliciousField);
        expect(result.error.message).not.toContain(maliciousField);
      }
    });

    it('escapes SQL injection payloads if present in allowed columns', () => {
      const injectionCol = 'col" OR "1"="1';
      assertOk(
        buildSetClause([injectionCol], [injectionCol]),
        'SET "col"" OR ""1""=""1" = $1',
      );
    });

    it('never throws exceptions even on malformed inputs', () => {
      const malformedCases: Array<[unknown, unknown, unknown?]> = [
        [null, null],
        [undefined, undefined],
        ['columns', 'allowed'],
        [123, 456],
        [{}, {}],
        [[null], ['id']],
        [[{}], ['id']],
        [['name'], ['name'], 'invalid'],
        [['name'], ['name'], null],
      ];

      for (const [c, a, s] of malformedCases) {
        expect(() => untypedBuild(c, a, s)).not.toThrow();
      }
    });

    it('does not mutate input columns or allowed arrays', () => {
      const columns = Object.freeze(['name', 'email']) as unknown as string[];
      const allowed = Object.freeze(['name', 'email', 'id']) as unknown as string[];

      expect(() => buildSetClause(columns, allowed, 1)).not.toThrow();
      const result = buildSetClause(columns, allowed, 1);
      assertOk(result, 'SET "name" = $1, "email" = $2');
    });
  });
});
