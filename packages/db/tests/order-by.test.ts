import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildOrderByClause } from '../src/index.js';
import type { SortSpec } from '../src/index.js';

describe('DB-5 — buildOrderByClause', () => {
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

  const untypedBuild = (specs: unknown, allowed: unknown): Result<string, ValidationError> =>
    (buildOrderByClause as unknown as (s: unknown, a: unknown) => Result<string, ValidationError>)(
      specs,
      allowed,
    );

  describe('Requirement 1: Empty specs returns ok("")', () => {
    it('returns ok("") when specs is empty array with non-empty allowed', () => {
      assertOk(buildOrderByClause([], ['name', 'created_at']), '');
    });

    it('returns ok("") when specs is empty array with single allowed field', () => {
      assertOk(buildOrderByClause([], ['id']), '');
    });

    it('returns ok("") for untyped undefined/null specs when allowed is valid', () => {
      assertOk(untypedBuild(undefined, ['id']), '');
      assertOk(untypedBuild(null, ['id']), '');
    });
  });

  describe('Requirement 2: Single spec with default direction (ASC)', () => {
    it('generates ORDER BY "name" ASC when direction is omitted', () => {
      const specs: readonly SortSpec[] = [{ field: 'name' }];
      assertOk(buildOrderByClause(specs, ['name']), 'ORDER BY "name" ASC');
    });

    it('generates ORDER BY "name" ASC when direction is explicitly undefined', () => {
      const specs: readonly SortSpec[] = [{ field: 'name', direction: undefined }];
      assertOk(buildOrderByClause(specs, ['name']), 'ORDER BY "name" ASC');
    });

    it('works when allowed contains multiple fields', () => {
      const specs: readonly SortSpec[] = [{ field: 'title' }];
      assertOk(
        buildOrderByClause(specs, ['id', 'title', 'created_at']),
        'ORDER BY "title" ASC',
      );
    });
  });

  describe('Requirement 3: Single spec with explicit DESC direction', () => {
    it('generates ORDER BY "created_at" DESC', () => {
      const specs: readonly SortSpec[] = [{ field: 'created_at', direction: 'DESC' }];
      assertOk(buildOrderByClause(specs, ['created_at']), 'ORDER BY "created_at" DESC');
    });

    it('generates ORDER BY "id" DESC with multiple allowed fields', () => {
      const specs: readonly SortSpec[] = [{ field: 'id', direction: 'DESC' }];
      assertOk(buildOrderByClause(specs, ['id', 'name']), 'ORDER BY "id" DESC');
    });
  });

  describe('Requirement 4: Multiple specs ordering', () => {
    it('generates ORDER BY with mixed default ASC and explicit DESC', () => {
      const specs: readonly SortSpec[] = [
        { field: 'a' },
        { field: 'b', direction: 'DESC' },
      ];
      assertOk(buildOrderByClause(specs, ['a', 'b']), 'ORDER BY "a" ASC, "b" DESC');
    });

    it('generates ORDER BY with three fields in exact specified order', () => {
      const specs: readonly SortSpec[] = [
        { field: 'priority', direction: 'DESC' },
        { field: 'due_date', direction: 'ASC' },
        { field: 'id' },
      ];
      assertOk(
        buildOrderByClause(specs, ['id', 'priority', 'due_date', 'title']),
        'ORDER BY "priority" DESC, "due_date" ASC, "id" ASC',
      );
    });

    it('preserves duplicate sort fields if provided in specs', () => {
      const specs: readonly SortSpec[] = [
        { field: 'status', direction: 'ASC' },
        { field: 'status', direction: 'DESC' },
      ];
      assertOk(
        buildOrderByClause(specs, ['status']),
        'ORDER BY "status" ASC, "status" DESC',
      );
    });
  });

  describe('Requirement 5: Field not in allowed returns field_not_allowed error', () => {
    it('rejects field not in allowed list', () => {
      const specs: readonly SortSpec[] = [{ field: 'secret_column' }];
      assertValidationError(buildOrderByClause(specs, ['id', 'name']), {
        field: 'sort',
        reason: 'field_not_allowed',
      });
    });

    it('rejects when first field is allowed but second is not', () => {
      const specs: readonly SortSpec[] = [
        { field: 'name' },
        { field: 'password_hash' },
      ];
      assertValidationError(buildOrderByClause(specs, ['name', 'email']), {
        field: 'sort',
        reason: 'field_not_allowed',
      });
    });

    it('rejects when first field is not allowed even if second is', () => {
      const specs: readonly SortSpec[] = [
        { field: 'unauthorized' },
        { field: 'name' },
      ];
      assertValidationError(buildOrderByClause(specs, ['name']), {
        field: 'sort',
        reason: 'field_not_allowed',
      });
    });

    it('checks field name with strict case-sensitivity against allowed list', () => {
      const specs: readonly SortSpec[] = [{ field: 'Name' }];
      assertValidationError(buildOrderByClause(specs, ['name']), {
        field: 'sort',
        reason: 'field_not_allowed',
      });
    });

    it('rejects SQL injection attempts in field name as field_not_allowed', () => {
      const injectionAttempts = [
        'id; DROP TABLE users;--',
        'name, (SELECT password FROM users)',
        '1=1',
        'name ASC--',
        '"name"',
        'users.name',
      ];

      for (const injected of injectionAttempts) {
        const specs: readonly SortSpec[] = [{ field: injected }];
        assertValidationError(buildOrderByClause(specs, ['id', 'name']), {
          field: 'sort',
          reason: 'field_not_allowed',
        });
      }
    });
  });

  describe('Requirement 6: Field quoting through quoteIdentifier', () => {
    it('correctly quotes fields with internal quotes if allowed', () => {
      const specs: readonly SortSpec[] = [{ field: 'we"ird' }];
      assertOk(buildOrderByClause(specs, ['we"ird']), 'ORDER BY "we""ird" ASC');
    });

    it('quotes Unicode identifier correctly when allowed', () => {
      const specs: readonly SortSpec[] = [
        { field: 'пользователи', direction: 'DESC' },
      ];
      assertOk(
        buildOrderByClause(specs, ['пользователи']),
        'ORDER BY "пользователи" DESC',
      );
    });

    it('returns quoteIdentifier error if field in allowed is empty string', () => {
      const specs: readonly SortSpec[] = [{ field: '' }];
      const result = buildOrderByClause(specs, ['']);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const { field, reason } = getFieldAndReason(result.error);
        expect(field).toBe('identifier');
        expect(reason).toBe('empty');
      }
    });

    it('returns quoteIdentifier error if field in allowed has null byte', () => {
      const specs: readonly SortSpec[] = [{ field: 'bad\0col' }];
      const result = buildOrderByClause(specs, ['bad\0col']);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const { field, reason } = getFieldAndReason(result.error);
        expect(field).toBe('identifier');
        expect(reason).toBe('invalid_char');
      }
    });

    it('returns quoteIdentifier error if field in allowed has control character', () => {
      const specs: readonly SortSpec[] = [{ field: 'col\nname' }];
      const result = buildOrderByClause(specs, ['col\nname']);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const { field, reason } = getFieldAndReason(result.error);
        expect(field).toBe('identifier');
        expect(reason).toBe('invalid_char');
      }
    });

    it('returns quoteIdentifier error if field in allowed exceeds 63 bytes', () => {
      const longField = 'a'.repeat(64);
      const specs: readonly SortSpec[] = [{ field: longField }];
      const result = buildOrderByClause(specs, [longField]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const { field, reason } = getFieldAndReason(result.error);
        expect(field).toBe('identifier');
        expect(reason).toBe('too_long');
      }
    });
  });

  describe('Requirement 7: Direction case-insensitivity and invalid_direction error', () => {
    it('accepts lowercase "asc" and outputs uppercase "ASC"', () => {
      const specs = [{ field: 'name', direction: 'asc' as unknown as 'ASC' }];
      assertOk(buildOrderByClause(specs, ['name']), 'ORDER BY "name" ASC');
    });

    it('accepts lowercase "desc" and outputs uppercase "DESC"', () => {
      const specs = [{ field: 'name', direction: 'desc' as unknown as 'DESC' }];
      assertOk(buildOrderByClause(specs, ['name']), 'ORDER BY "name" DESC');
    });

    it('accepts mixed case "Asc", "Desc", "aSc", "dEsC" and normalizes to uppercase', () => {
      assertOk(
        buildOrderByClause(
          [{ field: 'a', direction: 'Asc' as unknown as 'ASC' }],
          ['a'],
        ),
        'ORDER BY "a" ASC',
      );
      assertOk(
        buildOrderByClause(
          [{ field: 'a', direction: 'Desc' as unknown as 'DESC' }],
          ['a'],
        ),
        'ORDER BY "a" DESC',
      );
      assertOk(
        buildOrderByClause(
          [{ field: 'a', direction: 'aSc' as unknown as 'ASC' }],
          ['a'],
        ),
        'ORDER BY "a" ASC',
      );
      assertOk(
        buildOrderByClause(
          [{ field: 'a', direction: 'dEsC' as unknown as 'DESC' }],
          ['a'],
        ),
        'ORDER BY "a" DESC',
      );
    });

    it('rejects invalid direction strings with invalid_direction reason', () => {
      const invalidDirections = [
        'invalid',
        'ASCENDING',
        'DESCENDING',
        'ASC; DROP TABLE users',
        'DESC NULLS LAST',
        'ASC NULLS FIRST',
        '',
        '   ',
        '1',
        'true',
        'none',
      ];

      for (const dir of invalidDirections) {
        const specs = [{ field: 'name', direction: dir as unknown as 'ASC' }];
        assertValidationError(buildOrderByClause(specs, ['name']), {
          field: 'sort',
          reason: 'invalid_direction',
        });
      }
    });

    it('rejects invalid direction on second spec when first spec is valid', () => {
      const specs = [
        { field: 'a', direction: 'ASC' as const },
        { field: 'b', direction: 'FOO' as unknown as 'ASC' },
      ];
      assertValidationError(buildOrderByClause(specs, ['a', 'b']), {
        field: 'sort',
        reason: 'invalid_direction',
      });
    });
  });

  describe('Requirement 8: Empty allowed list returns empty_allowed error', () => {
    it('rejects empty allowed array when specs are provided', () => {
      const specs: readonly SortSpec[] = [{ field: 'name' }];
      assertValidationError(buildOrderByClause(specs, []), {
        field: 'sort',
        reason: 'empty_allowed',
      });
    });

    it('rejects empty allowed array even when specs is empty', () => {
      assertValidationError(buildOrderByClause([], []), {
        field: 'sort',
        reason: 'empty_allowed',
      });
    });

    it('rejects untyped undefined/null/non-array allowed', () => {
      assertValidationError(untypedBuild([{ field: 'name' }], undefined), {
        field: 'sort',
        reason: 'empty_allowed',
      });
      assertValidationError(untypedBuild([{ field: 'name' }], null), {
        field: 'sort',
        reason: 'empty_allowed',
      });
      assertValidationError(untypedBuild([], undefined), {
        field: 'sort',
        reason: 'empty_allowed',
      });
      assertValidationError(untypedBuild([], 'name'), {
        field: 'sort',
        reason: 'empty_allowed',
      });
    });
  });

  describe('Requirement 9: Injection safety, no throws, no reflected input', () => {
    it('does not reflect user-supplied column names in error reason or field', () => {
      const maliciousField = 'secret_pass_12345';
      const specs: readonly SortSpec[] = [{ field: maliciousField }];
      const result = buildOrderByClause(specs, ['id']);

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const rawJson = JSON.stringify(result.error);
        expect(rawJson).not.toContain(maliciousField);
        expect(result.error.message).not.toContain(maliciousField);
      }
    });

    it('does not reflect user-supplied invalid direction in error reason or field', () => {
      const maliciousDir = 'SELECT_ALL_CREDENTIALS';
      const specs = [{ field: 'id', direction: maliciousDir as unknown as 'ASC' }];
      const result = buildOrderByClause(specs, ['id']);

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const rawJson = JSON.stringify(result.error);
        expect(rawJson).not.toContain(maliciousDir);
        expect(result.error.message).not.toContain(maliciousDir);
      }
    });

    it('never throws exceptions even on malformed inputs', () => {
      const malformedCases: Array<[unknown, unknown]> = [
        [null, null],
        [undefined, undefined],
        ['specs', 'allowed'],
        [123, 456],
        [{}, {}],
        [[null], ['id']],
        [[{}], ['id']],
        [[{ field: 123 }], ['123']],
      ];

      for (const [s, a] of malformedCases) {
        expect(() => untypedBuild(s, a)).not.toThrow();
      }
    });

    it('does not mutate input specs or allowed arrays', () => {
      const specs: SortSpec[] = Object.freeze([
        Object.freeze({ field: 'name', direction: 'ASC' as const }),
        Object.freeze({ field: 'id' }),
      ]) as unknown as SortSpec[];
      const allowed = Object.freeze(['name', 'id']) as unknown as string[];

      expect(() => buildOrderByClause(specs, allowed)).not.toThrow();
      const result = buildOrderByClause(specs, allowed);
      assertOk(result, 'ORDER BY "name" ASC, "id" ASC');
    });
  });
});
