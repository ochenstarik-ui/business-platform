import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildKeysetWhere,
  type KeysetWhere,
  type KeysetWhereOptions,
} from '../src/index.js';

describe('FND-DB-7 — buildKeysetWhere: keyset pagination where clause', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<KeysetWhere, ValidationError>,
    expectedClause: string,
    expectedParamCount = 1,
  ): void {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok("${expectedClause}"), got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(result.value.clause).toBe(expectedClause);
    expect(result.value.parameterCount).toBe(expectedParamCount);
  }

  function assertValidationError(
    result: Result<KeysetWhere, ValidationError>,
    expected: { field?: string | string[]; reason: string | string[] },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expected)}), got Ok: "${JSON.stringify((result as unknown as { value: unknown }).value)}"`,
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
    if (Array.isArray(expected.reason)) {
      expect(expected.reason).toContain(reason);
    } else {
      expect(reason).toBe(expected.reason);
    }

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(expect.arrayContaining(['reason']));
    }
  }

  const untypedBuild = (options: unknown): Result<KeysetWhere, ValidationError> =>
    (buildKeysetWhere as unknown as (o: unknown) => Result<KeysetWhere, ValidationError>)(options);

  // -------------------------------------------------------------------------
  // Requirement 1, 4, 6, 9: Valid Keyset WHERE clause generation
  // -------------------------------------------------------------------------
  describe('Requirement 1, 4, 6, 9: Valid Keyset WHERE clause generation', () => {
    it('generates clause for direction "after" with placeholderStart 1', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id', 'created_at'],
        placeholderStart: 1,
      };
      assertOk(buildKeysetWhere(opts), '"id" > $1', 1);
    });

    it('generates clause for direction "before" with placeholderStart 1', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'before',
        allowedColumns: ['id', 'created_at'],
        placeholderStart: 1,
      };
      assertOk(buildKeysetWhere(opts), '"id" < $1', 1);
    });

    it('substitutes given placeholderStart number, not always $1 (e.g. $3)', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 3,
      };
      assertOk(buildKeysetWhere(opts), '"id" > $3', 1);
    });

    it('substitutes higher placeholder numbers (e.g. $10)', () => {
      const opts: KeysetWhereOptions = {
        column: 'created_at',
        direction: 'before',
        allowedColumns: ['id', 'created_at'],
        placeholderStart: 10,
      };
      assertOk(buildKeysetWhere(opts), '"created_at" < $10', 1);
    });

    it('substitutes large placeholderStart (e.g. $1000)', () => {
      const opts: KeysetWhereOptions = {
        column: 'seq',
        direction: 'after',
        allowedColumns: ['seq'],
        placeholderStart: 1000,
      };
      assertOk(buildKeysetWhere(opts), '"seq" > $1000', 1);
    });

    it('quotes column names with camelCase and PascalCase', () => {
      const opts1: KeysetWhereOptions = {
        column: 'userId',
        direction: 'after',
        allowedColumns: ['userId'],
        placeholderStart: 1,
      };
      assertOk(buildKeysetWhere(opts1), '"userId" > $1', 1);

      const opts2: KeysetWhereOptions = {
        column: 'CreatedAt',
        direction: 'before',
        allowedColumns: ['CreatedAt'],
        placeholderStart: 2,
      };
      assertOk(buildKeysetWhere(opts2), '"CreatedAt" < $2', 1);
    });

    it('quotes column names containing double quotes safely via quoteIdentifier', () => {
      const col = 'my"column';
      const opts: KeysetWhereOptions = {
        column: col,
        direction: 'after',
        allowedColumns: [col],
        placeholderStart: 1,
      };
      assertOk(buildKeysetWhere(opts), '"my""column" > $1', 1);
    });

    it('quotes Unicode column names correctly', () => {
      const opts: KeysetWhereOptions = {
        column: 'номер',
        direction: 'before',
        allowedColumns: ['номер'],
        placeholderStart: 1,
      };
      assertOk(buildKeysetWhere(opts), '"номер" < $1', 1);
    });

    it('always sets parameterCount to exactly 1', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 5,
      };
      const res = buildKeysetWhere(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterCount).toBe(1);
      }
    });

    it('has exact spacing in clause: "<quoted_col>" <op> $<num>', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      };
      const res = buildKeysetWhere(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.clause).toBe('"id" > $1');
        const parts = res.value.clause.split(' ');
        expect(parts).toEqual(['"id"', '>', '$1']);
      }
    });

    it('returns frozen result object', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      };
      const res = buildKeysetWhere(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 2: options must be a non-array, non-null object
  // -------------------------------------------------------------------------
  describe('Requirement 2: options must be a non-null object (not primitive or array)', () => {
    it('rejects null options', () => {
      assertValidationError(untypedBuild(null), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects undefined options', () => {
      assertValidationError(untypedBuild(undefined), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects array options', () => {
      assertValidationError(untypedBuild([]), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(['id', 'after']), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects string options', () => {
      assertValidationError(untypedBuild('id > $1'), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects number options', () => {
      assertValidationError(untypedBuild(42), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects boolean options', () => {
      assertValidationError(untypedBuild(true), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(false), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects symbol options', () => {
      assertValidationError(untypedBuild(Symbol('opts')), {
        field: 'options',
        reason: 'invalid_type',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3: allowedColumns validation
  // -------------------------------------------------------------------------
  describe('Requirement 3: allowedColumns validation', () => {
    it('rejects empty allowedColumns array', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: [],
          placeholderStart: 1,
        }),
        {
          field: 'allowedColumns',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects non-array allowedColumns (null, undefined, string, number, object)', () => {
      const invalidAllowed = [null, undefined, 'id', 123, true, {}, { id: true }];
      for (const bad of invalidAllowed) {
        assertValidationError(
          untypedBuild({
            column: 'id',
            direction: 'after',
            allowedColumns: bad,
            placeholderStart: 1,
          }),
          {
            field: 'allowedColumns',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects allowedColumns containing non-string items', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: [123],
          placeholderStart: 1,
        }),
        {
          field: 'allowedColumns',
          reason: 'invalid_type',
        },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3 & 7: column validation and allowedColumns check
  // -------------------------------------------------------------------------
  describe('Requirement 3 & 7: column validation', () => {
    it('rejects column not in allowedColumns', () => {
      assertValidationError(
        buildKeysetWhere({
          column: 'secret',
          direction: 'after',
          allowedColumns: ['id', 'created_at'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
    });

    it('is strictly case-sensitive when checking column against allowedColumns', () => {
      assertValidationError(
        buildKeysetWhere({
          column: 'Id',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
      assertValidationError(
        buildKeysetWhere({
          column: 'ID',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
    });

    it('rejects non-string column values', () => {
      const nonStrings = [null, undefined, 123, true, {}, []];
      for (const bad of nonStrings) {
        assertValidationError(
          untypedBuild({
            column: bad,
            direction: 'after',
            allowedColumns: ['id'],
            placeholderStart: 1,
          }),
          {
            field: 'column',
            reason: 'column_not_allowed',
          },
        );
      }
    });

    it('propagates quoteIdentifier error if column contains null byte', () => {
      const badCol = 'col\0name';
      assertValidationError(
        buildKeysetWhere({
          column: badCol,
          direction: 'after',
          allowedColumns: [badCol],
          placeholderStart: 1,
        }),
        {
          field: 'identifier',
          reason: 'invalid_char',
        },
      );
    });

    it('propagates quoteIdentifier error if column exceeds 63 bytes', () => {
      const longCol = 'c'.repeat(64);
      assertValidationError(
        buildKeysetWhere({
          column: longCol,
          direction: 'after',
          allowedColumns: [longCol],
          placeholderStart: 1,
        }),
        {
          field: 'identifier',
          reason: 'too_long',
        },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 4: direction validation
  // -------------------------------------------------------------------------
  describe('Requirement 4: direction validation', () => {
    it('rejects direction "asc"', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'asc',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects direction "desc"', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'desc',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects empty string direction', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: '',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects number direction', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 1,
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects null and undefined direction', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: null,
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: undefined,
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects direction with extra whitespace or different casing ("AFTER", "after ")', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'AFTER',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after ',
          allowedColumns: ['id'],
          placeholderStart: 1,
        }),
        {
          field: 'direction',
          reason: 'invalid_value',
        },
      );
    });

    it('strictly outputs ">" for "after", not ">="', () => {
      const res = buildKeysetWhere({
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      });
      assertOk(res, '"id" > $1');
      if (isOk(res)) {
        expect(res.value.clause).not.toContain('>=');
      }
    });

    it('strictly outputs "<" for "before", not "<="', () => {
      const res = buildKeysetWhere({
        column: 'id',
        direction: 'before',
        allowedColumns: ['id'],
        placeholderStart: 1,
      });
      assertOk(res, '"id" < $1');
      if (isOk(res)) {
        expect(res.value.clause).not.toContain('<=');
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 5: placeholderStart validation
  // -------------------------------------------------------------------------
  describe('Requirement 5: placeholderStart validation', () => {
    it('rejects 0 as placeholderStart', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: 0,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects negative numbers as placeholderStart', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: -1,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: -100,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects floating-point fractional numbers as placeholderStart', () => {
      const floats = [1.5, 0.5, 2.99, 10.0001, Math.PI];
      for (const f of floats) {
        assertValidationError(
          untypedBuild({
            column: 'id',
            direction: 'after',
            allowedColumns: ['id'],
            placeholderStart: f,
          }),
          {
            field: 'placeholderStart',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects NaN, Infinity, and -Infinity as placeholderStart', () => {
      const badNumbers = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
      for (const num of badNumbers) {
        assertValidationError(
          untypedBuild({
            column: 'id',
            direction: 'after',
            allowedColumns: ['id'],
            placeholderStart: num,
          }),
          {
            field: 'placeholderStart',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects string representations of numbers as placeholderStart', () => {
      const stringNums = ['1', '0', '5', '10'];
      for (const s of stringNums) {
        assertValidationError(
          untypedBuild({
            column: 'id',
            direction: 'after',
            allowedColumns: ['id'],
            placeholderStart: s,
          }),
          {
            field: 'placeholderStart',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects null, undefined, boolean, and objects as placeholderStart', () => {
      const badTypes = [null, undefined, true, false, {}, []];
      for (const b of badTypes) {
        assertValidationError(
          untypedBuild({
            column: 'id',
            direction: 'after',
            allowedColumns: ['id'],
            placeholderStart: b,
          }),
          {
            field: 'placeholderStart',
            reason: 'invalid_value',
          },
        );
      }
    });

    it('rejects placeholderStart beyond Number.MAX_SAFE_INTEGER', () => {
      assertValidationError(
        untypedBuild({
          column: 'id',
          direction: 'after',
          allowedColumns: ['id'],
          placeholderStart: Number.MAX_SAFE_INTEGER + 1,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 6, 7, 8: SQL injection safety, immutability, no data reflection
  // -------------------------------------------------------------------------
  describe('Requirement 6, 7, 8: SQL injection safety, immutability, no data reflection', () => {
    it('does not embed key values into clause (only placeholder)', () => {
      const opts: KeysetWhereOptions = {
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      };
      const res = buildKeysetWhere(opts);
      assertOk(res, '"id" > $1');
      if (isOk(res)) {
        expect(res.value.clause).not.toContain('01J00000000000000000000000');
      }
    });

    it('does not reflect user-supplied column names in error reason, field, or message', () => {
      const confidentialColumn = 'secret_password_hash_column';
      const res = buildKeysetWhere({
        column: confidentialColumn,
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      });

      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const rawJson = JSON.stringify(res.error);
        expect(rawJson).not.toContain(confidentialColumn);
        expect(res.error.message).not.toContain(confidentialColumn);
      }
    });

    it('error details only contain field and reason properties', () => {
      const resCol = buildKeysetWhere({
        column: 'secret',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 1,
      });
      expect(isErr(resCol)).toBe(true);
      if (isErr(resCol)) {
        const details = resCol.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details.field).toBe('column');
          expect(details.reason).toBe('column_not_allowed');
          const keys = Object.keys(details);
          for (const key of keys) {
            expect(['field', 'reason']).toContain(key);
          }
        }
      }

      const resDir = untypedBuild({
        column: 'id',
        direction: 'invalid',
        allowedColumns: ['id'],
        placeholderStart: 1,
      });
      expect(isErr(resDir)).toBe(true);
      if (isErr(resDir)) {
        const details = resDir.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details.field).toBe('direction');
          expect(details.reason).toBe('invalid_value');
        }
      }

      const resStart = untypedBuild({
        column: 'id',
        direction: 'after',
        allowedColumns: ['id'],
        placeholderStart: 0,
      });
      expect(isErr(resStart)).toBe(true);
      if (isErr(resStart)) {
        const details = resStart.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details.field).toBe('placeholderStart');
          expect(details.reason).toBe('invalid_value');
        }
      }
    });

    it('does not mutate frozen input options or frozen allowedColumns', () => {
      const allowed = Object.freeze(['id', 'created_at']);
      const opts: KeysetWhereOptions = Object.freeze({
        column: 'id',
        direction: 'after',
        allowedColumns: allowed,
        placeholderStart: 1,
      });

      expect(() => buildKeysetWhere(opts)).not.toThrow();
      const res = buildKeysetWhere(opts);
      assertOk(res, '"id" > $1');
    });

    it('works correctly with Object.create(null) options (prototype safety)', () => {
      const nullProtoOpts = Object.create(null);
      nullProtoOpts.column = 'id';
      nullProtoOpts.direction = 'after';
      nullProtoOpts.allowedColumns = ['id'];
      nullProtoOpts.placeholderStart = 1;

      const res = buildKeysetWhere(nullProtoOpts as KeysetWhereOptions);
      assertOk(res, '"id" > $1');
    });

    it('never throws exceptions on completely malformed or arbitrary inputs', () => {
      const malformedCases = [
        null,
        undefined,
        123,
        'hello',
        [],
        {},
        { column: null },
        { column: 'id' },
        { column: 'id', direction: 'after' },
        { column: 'id', allowedColumns: 'not-array' },
        { column: 'id', direction: 'after', allowedColumns: ['id'], placeholderStart: null },
        { column: 'id', direction: 'after', allowedColumns: ['id'], placeholderStart: -1 },
        { column: 42, direction: 42, allowedColumns: 42, placeholderStart: '42' },
      ];

      for (const c of malformedCases) {
        expect(() => untypedBuild(c)).not.toThrow();
      }
    });
  });
});
