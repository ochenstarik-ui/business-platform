import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildValuesPlaceholders } from '../src/index.js';

describe('DB-7 — buildValuesPlaceholders', () => {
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
    } else {
      expect(typeof field).toBe('string');
      expect(field).toBeDefined();
    }
    expect(reason).toBe(expected.reason);

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(expect.arrayContaining(['reason']));
      // No reflected input in details
      for (const [k, v] of Object.entries(result.error.details)) {
        expect(typeof v).toBe('string');
        expect(k === 'field' || k === 'reason').toBe(true);
      }
    }
  }

  const untypedBuild = (
    rows: unknown,
    columns: unknown,
    startIndex?: unknown,
  ): Result<string, ValidationError> =>
    (
      buildValuesPlaceholders as unknown as (
        r: unknown,
        c: unknown,
        s?: unknown,
      ) => Result<string, ValidationError>
    )(rows, columns, startIndex);

  describe('Requirements 1 & 2: Valid rows and columns with default startIndex (1)', () => {
    it('generates 2 rows and 3 columns: ($1, $2, $3), ($4, $5, $6)', () => {
      assertOk(buildValuesPlaceholders(2, 3), '($1, $2, $3), ($4, $5, $6)');
    });

    it('generates 1 row and 2 columns: ($1, $2)', () => {
      assertOk(buildValuesPlaceholders(1, 2), '($1, $2)');
    });

    it('generates 1 row and 1 column: ($1)', () => {
      assertOk(buildValuesPlaceholders(1, 1), '($1)');
    });

    it('generates 3 rows and 1 column: ($1), ($2), ($3)', () => {
      assertOk(buildValuesPlaceholders(3, 1), '($1), ($2), ($3)');
    });

    it('generates 1 row and 4 columns: ($1, $2, $3, $4)', () => {
      assertOk(buildValuesPlaceholders(1, 4), '($1, $2, $3, $4)');
    });

    it('generates 3 rows and 3 columns: ($1, $2, $3), ($4, $5, $6), ($7, $8, $9)', () => {
      assertOk(
        buildValuesPlaceholders(3, 3),
        '($1, $2, $3), ($4, $5, $6), ($7, $8, $9)',
      );
    });

    it('generates 4 rows and 2 columns: ($1, $2), ($3, $4), ($5, $6), ($7, $8)', () => {
      assertOk(
        buildValuesPlaceholders(4, 2),
        '($1, $2), ($3, $4), ($5, $6), ($7, $8)',
      );
    });

    it('generates 2 rows and 4 columns: ($1, $2, $3, $4), ($5, $6, $7, $8)', () => {
      assertOk(
        buildValuesPlaceholders(2, 4),
        '($1, $2, $3, $4), ($5, $6, $7, $8)',
      );
    });

    it('distinguishes rows and columns layout (mutation check for rows vs columns inversion)', () => {
      const res2x3 = buildValuesPlaceholders(2, 3);
      const res3x2 = buildValuesPlaceholders(3, 2);
      assertOk(res2x3, '($1, $2, $3), ($4, $5, $6)');
      assertOk(res3x2, '($1, $2), ($3, $4), ($5, $6)');
      if (isOk(res2x3) && isOk(res3x2)) {
        expect(res2x3.value).not.toBe(res3x2.value);
      }
    });
  });

  describe('Requirement 3: startIndex parameter', () => {
    it('uses 1 when startIndex is explicitly passed as undefined', () => {
      assertOk(buildValuesPlaceholders(1, 2, undefined), '($1, $2)');
    });

    it('shifts numbering with custom startIndex: buildValuesPlaceholders(1, 2, 5) -> ($5, $6)', () => {
      assertOk(buildValuesPlaceholders(1, 2, 5), '($5, $6)');
    });

    it('shifts numbering across multiple rows and columns: buildValuesPlaceholders(2, 3, 10)', () => {
      assertOk(
        buildValuesPlaceholders(2, 3, 10),
        '($10, $11, $12), ($13, $14, $15)',
      );
    });

    it('handles single item with large startIndex: buildValuesPlaceholders(1, 1, 100)', () => {
      assertOk(buildValuesPlaceholders(1, 1, 100), '($100)');
    });

    it('handles 3 rows, 2 columns with startIndex 50', () => {
      assertOk(
        buildValuesPlaceholders(3, 2, 50),
        '($50, $51), ($52, $53), ($54, $55)',
      );
    });
  });

  describe('Requirement 4: Invalid rows validation', () => {
    it('rejects rows = 0 with invalid_rows', () => {
      assertValidationError(buildValuesPlaceholders(0, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects negative rows: -1', () => {
      assertValidationError(buildValuesPlaceholders(-1, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects negative rows: -100', () => {
      assertValidationError(buildValuesPlaceholders(-100, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects non-integer rows: 1.5', () => {
      assertValidationError(buildValuesPlaceholders(1.5, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects non-integer rows: 0.99', () => {
      assertValidationError(buildValuesPlaceholders(0.99, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects rows = NaN', () => {
      assertValidationError(buildValuesPlaceholders(Number.NaN, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects rows = Infinity', () => {
      assertValidationError(buildValuesPlaceholders(Number.POSITIVE_INFINITY, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects rows = -Infinity', () => {
      assertValidationError(buildValuesPlaceholders(Number.NEGATIVE_INFINITY, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects rows = Number.MAX_SAFE_INTEGER + 1 (unsafe integer)', () => {
      assertValidationError(buildValuesPlaceholders(Number.MAX_SAFE_INTEGER + 1, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: undefined', () => {
      assertValidationError(untypedBuild(undefined, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: null', () => {
      assertValidationError(untypedBuild(null, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: string "2"', () => {
      assertValidationError(untypedBuild('2', 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: boolean true', () => {
      assertValidationError(untypedBuild(true, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: object {}', () => {
      assertValidationError(untypedBuild({}, 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });

    it('rejects untyped rows: array [1]', () => {
      assertValidationError(untypedBuild([1], 2), {
        field: 'rows',
        reason: 'invalid_rows',
      });
    });
  });

  describe('Requirement 5: Invalid columns validation', () => {
    it('rejects columns = 0 with invalid_columns', () => {
      assertValidationError(buildValuesPlaceholders(2, 0), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects negative columns: -1', () => {
      assertValidationError(buildValuesPlaceholders(2, -1), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects negative columns: -50', () => {
      assertValidationError(buildValuesPlaceholders(2, -50), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects non-integer columns: 2.5', () => {
      assertValidationError(buildValuesPlaceholders(2, 2.5), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects non-integer columns: 0.1', () => {
      assertValidationError(buildValuesPlaceholders(2, 0.1), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects columns = NaN', () => {
      assertValidationError(buildValuesPlaceholders(2, Number.NaN), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects columns = Infinity', () => {
      assertValidationError(buildValuesPlaceholders(2, Number.POSITIVE_INFINITY), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects columns = -Infinity', () => {
      assertValidationError(buildValuesPlaceholders(2, Number.NEGATIVE_INFINITY), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects columns = Number.MAX_SAFE_INTEGER + 1 (unsafe integer)', () => {
      assertValidationError(buildValuesPlaceholders(2, Number.MAX_SAFE_INTEGER + 1), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: undefined', () => {
      assertValidationError(untypedBuild(2, undefined), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: null', () => {
      assertValidationError(untypedBuild(2, null), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: string "3"', () => {
      assertValidationError(untypedBuild(2, '3'), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: boolean false', () => {
      assertValidationError(untypedBuild(2, false), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: object {}', () => {
      assertValidationError(untypedBuild(2, {}), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });

    it('rejects untyped columns: array []', () => {
      assertValidationError(untypedBuild(2, []), {
        field: 'columns',
        reason: 'invalid_columns',
      });
    });
  });

  describe('Requirement 6: Invalid startIndex validation', () => {
    it('rejects startIndex = 0 with invalid_start', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, 0), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects negative startIndex: -1', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, -1), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects negative startIndex: -100', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, -100), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects non-integer startIndex: 1.5', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, 1.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects non-integer startIndex: 0.5', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, 0.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex = NaN', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, Number.NaN), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex = Infinity', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, Number.POSITIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex = -Infinity', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, Number.NEGATIVE_INFINITY), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex = Number.MAX_SAFE_INTEGER + 1 (unsafe integer)', () => {
      assertValidationError(buildValuesPlaceholders(2, 3, Number.MAX_SAFE_INTEGER + 1), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped startIndex: null', () => {
      assertValidationError(untypedBuild(2, 3, null), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped startIndex: string "1"', () => {
      assertValidationError(untypedBuild(2, 3, '1'), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped startIndex: boolean true', () => {
      assertValidationError(untypedBuild(2, 3, true), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped startIndex: object {}', () => {
      assertValidationError(untypedBuild(2, 3, {}), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects untyped startIndex: array [1]', () => {
      assertValidationError(untypedBuild(2, 3, [1]), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });
  });

  describe('Requirement 7: Overflow validation (startIndex + rows*columns - 1 > Number.MAX_SAFE_INTEGER)', () => {
    it('allows exactly the maximum safe integer limit: startIndex + rows*columns - 1 === Number.MAX_SAFE_INTEGER', () => {
      const res = buildValuesPlaceholders(1, 1, Number.MAX_SAFE_INTEGER);
      assertOk(res, `($${Number.MAX_SAFE_INTEGER})`);
    });

    it('allows boundary calculation for 2 columns: startIndex = MAX_SAFE_INTEGER - 1, rows = 1, columns = 2', () => {
      const res = buildValuesPlaceholders(1, 2, Number.MAX_SAFE_INTEGER - 1);
      assertOk(res, `($${Number.MAX_SAFE_INTEGER - 1}, $${Number.MAX_SAFE_INTEGER})`);
    });

    it('allows boundary calculation for 2 rows, 1 col: startIndex = MAX_SAFE_INTEGER - 1, rows = 2, columns = 1', () => {
      const res = buildValuesPlaceholders(2, 1, Number.MAX_SAFE_INTEGER - 1);
      assertOk(res, `($${Number.MAX_SAFE_INTEGER - 1}), ($${Number.MAX_SAFE_INTEGER})`);
    });

    it('rejects overflow by 1: startIndex = MAX_SAFE_INTEGER, rows = 1, columns = 2', () => {
      assertValidationError(buildValuesPlaceholders(1, 2, Number.MAX_SAFE_INTEGER), {
        reason: 'overflow',
      });
    });

    it('rejects overflow by 1: startIndex = MAX_SAFE_INTEGER, rows = 2, columns = 1', () => {
      assertValidationError(buildValuesPlaceholders(2, 1, Number.MAX_SAFE_INTEGER), {
        reason: 'overflow',
      });
    });

    it('rejects overflow when rows * columns causes BigInt overflow beyond MAX_SAFE_INTEGER', () => {
      assertValidationError(buildValuesPlaceholders(10_000_000, 1_000_000_000, 1), {
        reason: 'overflow',
      });
    });

    it('rejects overflow when rows is MAX_SAFE_INTEGER and columns is 2', () => {
      assertValidationError(buildValuesPlaceholders(Number.MAX_SAFE_INTEGER, 2, 1), {
        reason: 'overflow',
      });
    });

    it('rejects overflow when startIndex = 2 and rows = MAX_SAFE_INTEGER, columns = 1', () => {
      assertValidationError(buildValuesPlaceholders(Number.MAX_SAFE_INTEGER, 1, 2), {
        reason: 'overflow',
      });
    });
  });

  describe('Requirement 8: Security, purity, invariants and output shape', () => {
    it('never throws an uncaught exception for unexpected inputs', () => {
      expect(() => untypedBuild(undefined, undefined)).not.toThrow();
      expect(() => untypedBuild(-5, -5, -5)).not.toThrow();
      expect(() => untypedBuild('sql', 'injection', 'drop table')).not.toThrow();
    });

    it('returns an instance of Result (isOk or isErr is true)', () => {
      const okRes = buildValuesPlaceholders(1, 1);
      const errRes = buildValuesPlaceholders(0, 1);
      expect(isOk(okRes) || isErr(okRes)).toBe(true);
      expect(isOk(errRes) || isErr(errRes)).toBe(true);
    });

    it('produces strictly formatted placeholders conforming to ($n, $m), ($p, $q) without SQL injection', () => {
      const res = buildValuesPlaceholders(3, 4);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        // Regex strictly matches comma-space separated tuples of comma-space separated $digits
        const tupleRegex = /^\(\$(\d+)(?:,\s*\$(\d+))*\)(?:,\s*\(\$(\d+)(?:,\s*\$(\d+))*\))*$/;
        expect(tupleRegex.test(res.value)).toBe(true);
        expect(res.value).toBe(
          '($1, $2, $3, $4), ($5, $6, $7, $8), ($9, $10, $11, $12)',
        );
      }
    });

    it('contains no reflected input in error details', () => {
      const evilInput = "'; DROP TABLE users; --";
      const res = untypedBuild(evilInput, 2);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const str = JSON.stringify(res.error);
        expect(str).not.toContain(evilInput);
      }
    });
  });
});
