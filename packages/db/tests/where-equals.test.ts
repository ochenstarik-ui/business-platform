import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildWhereEquals } from '../src/index.js';

describe('DB-8 — buildWhereEquals', () => {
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
      buildWhereEquals as unknown as (
        c: unknown,
        a: unknown,
        s?: unknown,
      ) => Result<string, ValidationError>
    )(columns, allowed, startIndex);

  describe('Requirement 1: Single column WHERE clause generation', () => {
    it('generates WHERE clause for a single column: buildWhereEquals(["id"], ["id", "name"])', () => {
      assertOk(buildWhereEquals(['id'], ['id', 'name']), 'WHERE "id" = $1');
    });

    it('generates WHERE clause when columns matches allowed exactly with 1 column', () => {
      assertOk(buildWhereEquals(['status'], ['status']), 'WHERE "status" = $1');
    });

    it('generates WHERE clause for a column name with numbers and underscores', () => {
      assertOk(
        buildWhereEquals(['user_id_2'], ['user_id_2', 'account_id']),
        'WHERE "user_id_2" = $1',
      );
    });
  });

  describe('Requirement 2: Multiple columns joined with AND', () => {
    it('generates WHERE clause for two columns: buildWhereEquals(["id", "name"], ["id", "name"])', () => {
      assertOk(
        buildWhereEquals(['id', 'name'], ['id', 'name']),
        'WHERE "id" = $1 AND "name" = $2',
      );
    });

    it('generates WHERE clause for three columns joined with AND', () => {
      assertOk(
        buildWhereEquals(
          ['id', 'name', 'status'],
          ['id', 'name', 'status', 'created_at'],
        ),
        'WHERE "id" = $1 AND "name" = $2 AND "status" = $3',
      );
    });

    it('generates WHERE clause for four columns joined with AND', () => {
      assertOk(
        buildWhereEquals(
          ['tenant_id', 'org_id', 'user_id', 'role'],
          ['tenant_id', 'org_id', 'user_id', 'role', 'extra'],
        ),
        'WHERE "tenant_id" = $1 AND "org_id" = $2 AND "user_id" = $3 AND "role" = $4',
      );
    });

    it('preserves the order of columns as provided in the columns argument', () => {
      assertOk(
        buildWhereEquals(['name', 'id'], ['id', 'name']),
        'WHERE "name" = $1 AND "id" = $2',
      );
      assertOk(
        buildWhereEquals(['b', 'c', 'a'], ['a', 'b', 'c']),
        'WHERE "b" = $1 AND "c" = $2 AND "a" = $3',
      );
    });

    it('handles camelCase and PascalCase column names', () => {
      assertOk(
        buildWhereEquals(
          ['userId', 'UserProfile'],
          ['userId', 'UserProfile', 'createdAt'],
        ),
        'WHERE "userId" = $1 AND "UserProfile" = $2',
      );
    });
  });

  describe('Requirement 3: startIndex shifts placeholder numbering (defaults to 1)', () => {
    it('shifts placeholder numbering with startIndex: buildWhereEquals(["id"], ["id"], 5)', () => {
      assertOk(buildWhereEquals(['id'], ['id'], 5), 'WHERE "id" = $5');
    });

    it('shifts numbering sequentially for multiple columns starting at custom startIndex', () => {
      assertOk(
        buildWhereEquals(['id', 'name'], ['id', 'name'], 3),
        'WHERE "id" = $3 AND "name" = $4',
      );
    });

    it('shifts numbering correctly for three columns starting at 10', () => {
      assertOk(
        buildWhereEquals(['a', 'b', 'c'], ['a', 'b', 'c'], 10),
        'WHERE "a" = $10 AND "b" = $11 AND "c" = $12',
      );
    });

    it('uses 1 when startIndex is explicitly undefined', () => {
      assertOk(
        buildWhereEquals(['id', 'status'], ['id', 'status'], undefined),
        'WHERE "id" = $1 AND "status" = $2',
      );
    });

    it('uses 1 when startIndex is explicitly 1', () => {
      assertOk(
        buildWhereEquals(['id'], ['id'], 1),
        'WHERE "id" = $1',
      );
    });

    it('handles large startIndex correctly (e.g. 1000)', () => {
      assertOk(
        buildWhereEquals(['id', 'name'], ['id', 'name'], 1000),
        'WHERE "id" = $1000 AND "name" = $1001',
      );
    });
  });

  describe('Requirement 4: Empty columns returns ok("") (unlike SET, empty WHERE is valid)', () => {
    it('returns ok("") when columns is an empty array', () => {
      assertOk(buildWhereEquals([], ['id', 'name']), '');
    });

    it('returns ok("") when columns is empty even with custom startIndex', () => {
      assertOk(buildWhereEquals([], ['id', 'name'], 5), '');
    });

    it('returns ok("") when columns is undefined or null in untyped calls', () => {
      assertOk(untypedBuild(undefined, ['id']), '');
      assertOk(untypedBuild(null, ['id']), '');
    });
  });

  describe('Requirement 5: Column not in allowed returns field_not_allowed error', () => {
    it('rejects column not in allowed: buildWhereEquals(["role"], ["id", "name"])', () => {
      assertValidationError(buildWhereEquals(['role'], ['id', 'name']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
    });

    it('rejects when the first column is not in allowed', () => {
      assertValidationError(
        buildWhereEquals(['invalid', 'id'], ['id', 'name']),
        {
          field: 'where',
          reason: 'field_not_allowed',
        },
      );
    });

    it('rejects when the last column is not in allowed', () => {
      assertValidationError(
        buildWhereEquals(['id', 'forbidden'], ['id', 'name']),
        {
          field: 'where',
          reason: 'field_not_allowed',
        },
      );
    });

    it('is strictly case-sensitive when checking against allowed', () => {
      assertValidationError(buildWhereEquals(['Id'], ['id']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
      assertValidationError(buildWhereEquals(['NAME'], ['name']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
    });

    it('rejects non-string column values in columns array', () => {
      assertValidationError(untypedBuild([123], ['id', 'name']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
      assertValidationError(untypedBuild([null], ['id', 'name']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
      assertValidationError(untypedBuild([{}], ['id', 'name']), {
        field: 'where',
        reason: 'field_not_allowed',
      });
    });
  });

  describe('Requirement 6: Duplicate column returns duplicate_column error', () => {
    it('rejects duplicate column in columns array: buildWhereEquals(["id", "id"], ["id"])', () => {
      assertValidationError(buildWhereEquals(['id', 'id'], ['id']), {
        field: ['where', 'column', 'columns'],
        reason: 'duplicate_column',
      });
    });

    it('rejects duplicate column among multiple columns', () => {
      assertValidationError(
        buildWhereEquals(['id', 'name', 'id'], ['id', 'name']),
        {
          field: ['where', 'column', 'columns'],
          reason: 'duplicate_column',
        },
      );
    });

    it('rejects duplicate column regardless of position in array', () => {
      assertValidationError(
        buildWhereEquals(['a', 'b', 'c', 'b'], ['a', 'b', 'c']),
        {
          field: ['where', 'column', 'columns'],
          reason: 'duplicate_column',
        },
      );
    });

    it('rejects triplicate column in columns array', () => {
      assertValidationError(
        buildWhereEquals(['col', 'col', 'col'], ['col']),
        {
          field: ['where', 'column', 'columns'],
          reason: 'duplicate_column',
        },
      );
    });
  });

  describe('Requirement 7: Each column quoted via quoteIdentifier, returning its error on failure', () => {
    it('propagates invalid_char error when column contains null byte', () => {
      assertValidationError(buildWhereEquals(['col\0'], ['col\0']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates invalid_char error when column contains newline', () => {
      assertValidationError(buildWhereEquals(['col\nname'], ['col\nname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates invalid_char error when column contains tab or carriage return', () => {
      assertValidationError(buildWhereEquals(['col\tname'], ['col\tname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(buildWhereEquals(['col\rname'], ['col\rname']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates invalid_char error when column contains control characters', () => {
      assertValidationError(buildWhereEquals(['col\u0001test'], ['col\u0001test']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
      assertValidationError(buildWhereEquals(['col\u001ftest'], ['col\u001ftest']), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('propagates too_long error when column exceeds 63 bytes', () => {
      const col64 = 'c'.repeat(64);
      assertValidationError(buildWhereEquals([col64], [col64]), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('propagates too_long error for multi-byte UTF-8 string exceeding 63 bytes', () => {
      // 'ж' is 2 bytes in UTF-8: 32 * 2 = 64 bytes
      const exceeds63Bytes = 'ж'.repeat(32);
      assertValidationError(buildWhereEquals([exceeds63Bytes], [exceeds63Bytes]), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('propagates empty error when column is empty string', () => {
      assertValidationError(buildWhereEquals([''], ['']), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('propagates empty error when column is whitespace only', () => {
      assertValidationError(buildWhereEquals(['   '], ['   ']), {
        field: 'identifier',
        reason: 'empty',
      });
    });
  });

  describe('Requirement 8: Empty allowed returns empty_allowed error', () => {
    it('rejects empty allowed array when columns are provided: buildWhereEquals(["id"], [])', () => {
      assertValidationError(buildWhereEquals(['id'], []), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects empty allowed array when columns is empty: buildWhereEquals([], [])', () => {
      assertValidationError(buildWhereEquals([], []), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped undefined allowed', () => {
      assertValidationError(untypedBuild(['id'], undefined), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped null allowed', () => {
      assertValidationError(untypedBuild(['id'], null), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped string as allowed', () => {
      assertValidationError(untypedBuild(['id'], 'id'), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped object as allowed', () => {
      assertValidationError(untypedBuild(['id'], {}), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped undefined allowed even with empty columns', () => {
      assertValidationError(untypedBuild([], undefined), {
        field: ['where', 'allowed'],
        reason: 'empty_allowed',
      });
    });
  });

  describe('Requirement 9: startIndex not a positive integer returns invalid_start error', () => {
    it('rejects zero as startIndex', () => {
      assertValidationError(buildWhereEquals(['id'], ['id'], 0), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects negative integer -1 as startIndex', () => {
      assertValidationError(buildWhereEquals(['id'], ['id'], -1), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects large negative integer as startIndex', () => {
      assertValidationError(buildWhereEquals(['id'], ['id'], -100), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects floating-point numbers as startIndex', () => {
      assertValidationError(buildWhereEquals(['id'], ['id'], 1.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildWhereEquals(['id'], ['id'], 0.99), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildWhereEquals(['id'], ['id'], -0.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects NaN, Infinity, and -Infinity as startIndex', () => {
      assertValidationError(buildWhereEquals(['id'], ['id'], Number.NaN), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildWhereEquals(['id'], ['id'], Number.POSITIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildWhereEquals(['id'], ['id'], Number.NEGATIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects string representations of numbers as startIndex', () => {
      assertValidationError(untypedBuild(['id'], ['id'], '1'), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['id'], ['id'], '5'), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects null, boolean, and object as startIndex', () => {
      assertValidationError(untypedBuild(['id'], ['id'], null), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['id'], ['id'], true), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(untypedBuild(['id'], ['id'], {}), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex that causes overflow beyond Number.MAX_SAFE_INTEGER', () => {
      assertValidationError(
        buildWhereEquals(['id', 'name'], ['id', 'name'], Number.MAX_SAFE_INTEGER),
        {
          field: 'startIndex',
          reason: 'invalid_start',
        },
      );
    });
  });

  describe('Requirement 10: SQL injection safety, no throw, no reflected input', () => {
    it('does not reflect user-supplied column names in error reason, message, or field', () => {
      const maliciousField = 'secret_column_payload_12345';
      const result = buildWhereEquals([maliciousField], ['id']);

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const rawJson = JSON.stringify(result.error);
        expect(rawJson).not.toContain(maliciousField);
        expect(result.error.message).not.toContain(maliciousField);
      }
    });

    it('properly quotes column names that contain double quotes in allowed list', () => {
      const injectionCol = 'col" OR "1"="1';
      assertOk(
        buildWhereEquals([injectionCol], [injectionCol]),
        'WHERE "col"" OR ""1""=""1" = $1',
      );
    });

    it('properly quotes column names with semicolon and SQL statement', () => {
      const injectionCol = 'id; DROP TABLE users';
      assertOk(
        buildWhereEquals([injectionCol], [injectionCol]),
        'WHERE "id; DROP TABLE users" = $1',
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
        [['id'], ['id'], 'invalid'],
        [['id'], ['id'], null],
      ];

      for (const [c, a, s] of malformedCases) {
        expect(() => untypedBuild(c, a, s)).not.toThrow();
      }
    });

    it('does not mutate input columns or allowed arrays', () => {
      const columns = Object.freeze(['id', 'name']) as unknown as string[];
      const allowed = Object.freeze(['id', 'name', 'status']) as unknown as string[];

      expect(() => buildWhereEquals(columns, allowed, 1)).not.toThrow();
      const result = buildWhereEquals(columns, allowed, 1);
      assertOk(result, 'WHERE "id" = $1 AND "name" = $2');
    });
  });
});
