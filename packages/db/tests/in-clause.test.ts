import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildInClause } from '../src/index.js';

describe('DB-4 — buildInClause', () => {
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
    expected: { field?: string; reason: string },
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
      expect(field).toBe(expected.field);
    } else {
      expect(typeof field).toBe('string');
      expect(field).toBeDefined();
    }
    expect(reason).toBe(expected.reason);

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(['field', 'reason']);
    }
  }

  const untypedBuild = (count: unknown, startIndex?: unknown): Result<string, ValidationError> =>
    (buildInClause as unknown as (c: unknown, s?: unknown) => Result<string, ValidationError>)(
      count,
      startIndex,
    );

  describe('Requirement 1 & 2: Valid counts with default startIndex (1)', () => {
    it('generates placeholder list for count 1: ($1)', () => {
      assertOk(buildInClause(1), '($1)');
    });

    it('generates placeholder list for count 2: ($1, $2)', () => {
      assertOk(buildInClause(2), '($1, $2)');
    });

    it('generates placeholder list for count 3: ($1, $2, $3)', () => {
      assertOk(buildInClause(3), '($1, $2, $3)');
    });

    it('generates placeholder list for count 5: ($1, $2, $3, $4, $5)', () => {
      assertOk(buildInClause(5), '($1, $2, $3, $4, $5)');
    });

    it('generates placeholder list for count 10', () => {
      assertOk(buildInClause(10), '($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)');
    });

    it('handles larger counts within safe limits', () => {
      const res = buildInClause(100);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.startsWith('($1, $2, ')).toBe(true);
        expect(res.value.endsWith(', $99, $100)')).toBe(true);
        const placeholders = res.value.slice(1, -1).split(', ');
        expect(placeholders).toHaveLength(100);
        expect(placeholders[0]).toBe('$1');
        expect(placeholders[99]).toBe('$100');
      }
    });

    it('treats explicit undefined for startIndex as default (1)', () => {
      assertOk(buildInClause(3, undefined), '($1, $2, $3)');
      assertOk(buildInClause(1, undefined), '($1)');
    });
  });

  describe('Requirement 3: startIndex offsets placeholder numbering', () => {
    it('shifts numbering when startIndex is 5: buildInClause(3, 5) -> ($5, $6, $7)', () => {
      assertOk(buildInClause(3, 5), '($5, $6, $7)');
    });

    it('works when startIndex is 1 explicitly', () => {
      assertOk(buildInClause(3, 1), '($1, $2, $3)');
      assertOk(buildInClause(1, 1), '($1)');
    });

    it('works with single item and custom offset', () => {
      assertOk(buildInClause(1, 10), '($10)');
      assertOk(buildInClause(1, 42), '($42)');
    });

    it('works with multi-item and two-digit / three-digit offsets', () => {
      assertOk(buildInClause(4, 10), '($10, $11, $12, $13)');
      assertOk(buildInClause(3, 100), '($100, $101, $102)');
    });

    it('correctly handles boundary safe integer values without overflow', () => {
      assertOk(buildInClause(1, Number.MAX_SAFE_INTEGER), `($${Number.MAX_SAFE_INTEGER})`);
      assertOk(
        buildInClause(2, Number.MAX_SAFE_INTEGER - 1),
        `($${Number.MAX_SAFE_INTEGER - 1}, $${Number.MAX_SAFE_INTEGER})`,
      );
    });
  });

  describe('Requirement 4: count validation (positive integer)', () => {
    it('rejects count === 0 with invalid_count', () => {
      assertValidationError(buildInClause(0), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    it('rejects count === -0 with invalid_count', () => {
      assertValidationError(buildInClause(-0), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    it('rejects negative counts with invalid_count', () => {
      assertValidationError(buildInClause(-1), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(-10), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(-100), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    it('rejects fractional / non-integer counts with invalid_count', () => {
      assertValidationError(buildInClause(0.5), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(1.5), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(3.14), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(2.00001), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(Number.EPSILON), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    it('rejects NaN count with invalid_count', () => {
      assertValidationError(buildInClause(NaN), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    it('rejects Infinity and -Infinity count with invalid_count', () => {
      assertValidationError(buildInClause(Infinity), {
        field: 'count',
        reason: 'invalid_count',
      });
      assertValidationError(buildInClause(-Infinity), {
        field: 'count',
        reason: 'invalid_count',
      });
    });

    describe('count type defense (untyped / non-number inputs)', () => {
      it('rejects null and undefined count', () => {
        assertValidationError(untypedBuild(null), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(undefined), {
          field: 'count',
          reason: 'invalid_count',
        });
      });

      it('rejects string counts (no implicit type coercion)', () => {
        assertValidationError(untypedBuild('3'), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild('1'), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(''), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild('foo'), {
          field: 'count',
          reason: 'invalid_count',
        });
      });

      it('rejects boolean counts', () => {
        assertValidationError(untypedBuild(true), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(false), {
          field: 'count',
          reason: 'invalid_count',
        });
      });

      it('rejects objects, arrays, symbols and functions', () => {
        assertValidationError(untypedBuild({}), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild([]), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild([1]), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(Symbol('count')), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(() => 3), {
          field: 'count',
          reason: 'invalid_count',
        });
        assertValidationError(untypedBuild(10n), {
          field: 'count',
          reason: 'invalid_count',
        });
      });
    });
  });

  describe('Requirement 5: startIndex validation (positive integer >= 1)', () => {
    it('rejects startIndex === 0 with invalid_start', () => {
      assertValidationError(buildInClause(3, 0), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects startIndex === -0 with invalid_start', () => {
      assertValidationError(buildInClause(3, -0), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects negative startIndex with invalid_start', () => {
      assertValidationError(buildInClause(3, -1), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, -10), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(1, -100), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects fractional / non-integer startIndex with invalid_start', () => {
      assertValidationError(buildInClause(3, 0.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, 1.5), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, 2.7), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, 3.14), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, Number.EPSILON), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects NaN startIndex with invalid_start', () => {
      assertValidationError(buildInClause(3, NaN), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    it('rejects Infinity and -Infinity startIndex with invalid_start', () => {
      assertValidationError(buildInClause(3, Infinity), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
      assertValidationError(buildInClause(3, -Infinity), {
        field: 'startIndex',
        reason: 'invalid_start',
      });
    });

    describe('startIndex type defense (untyped / non-number inputs)', () => {
      it('rejects null for startIndex', () => {
        assertValidationError(untypedBuild(3, null), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
      });

      it('rejects string startIndex (no implicit coercion)', () => {
        assertValidationError(untypedBuild(3, '1'), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, '5'), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, ''), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
      });

      it('rejects boolean startIndex', () => {
        assertValidationError(untypedBuild(3, true), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, false), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
      });

      it('rejects objects, arrays, symbols and bigints', () => {
        assertValidationError(untypedBuild(3, {}), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, []), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, Symbol('start')), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
        assertValidationError(untypedBuild(3, 1n), {
          field: 'startIndex',
          reason: 'invalid_start',
        });
      });
    });
  });

  describe('Requirement 6: Overflow protection (startIndex + count - 1 > MAX_SAFE_INTEGER)', () => {
    it('rejects when startIndex + count - 1 strictly exceeds Number.MAX_SAFE_INTEGER', () => {
      assertValidationError(buildInClause(2, Number.MAX_SAFE_INTEGER), {
        reason: 'overflow',
      });
      assertValidationError(buildInClause(Number.MAX_SAFE_INTEGER, 2), {
        reason: 'overflow',
      });
      assertValidationError(buildInClause(10, Number.MAX_SAFE_INTEGER), {
        reason: 'overflow',
      });
      assertValidationError(buildInClause(3, Number.MAX_SAFE_INTEGER - 1), {
        reason: 'overflow',
      });
      assertValidationError(buildInClause(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER), {
        reason: 'overflow',
      });
    });

    it('allows boundary calculation when startIndex + count - 1 exactly equals MAX_SAFE_INTEGER', () => {
      const res = buildInClause(1, Number.MAX_SAFE_INTEGER);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toBe(`($${Number.MAX_SAFE_INTEGER})`);
      }

      const res2 = buildInClause(2, Number.MAX_SAFE_INTEGER - 1);
      expect(isOk(res2)).toBe(true);
      if (isOk(res2)) {
        expect(res2.value).toBe(`($${Number.MAX_SAFE_INTEGER - 1}, $${Number.MAX_SAFE_INTEGER})`);
      }
    });

    it('overflow error details contain field and reason without extra fields', () => {
      const res = buildInClause(2, Number.MAX_SAFE_INTEGER);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const { reason, field } = getFieldAndReason(res.error);
        expect(reason).toBe('overflow');
        expect(typeof field).toBe('string');
        if (res.error.details) {
          expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
        }
      }
    });
  });

  describe('Requirement 7: Counter and SQL safety invariants', () => {
    it('ensures output matches safe PostgreSQL IN-clause syntax strictly', () => {
      const testCases = [
        buildInClause(1),
        buildInClause(3),
        buildInClause(5, 10),
        buildInClause(20, 100),
      ];

      for (const res of testCases) {
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toMatch(/^\(\$(?:[1-9]\d*)(?:, \$(?:[1-9]\d*))*\)$/);
        }
      }
    });

    it('prevents any non-placeholder characters or delimiter distortion', () => {
      const res = buildInClause(4, 2);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toBe('($2, $3, $4, $5)');
        expect(res.value.includes(';')).toBe(false);
        expect(res.value.includes('--')).toBe(false);
        expect(res.value.includes("'")).toBe(false);
        expect(res.value.includes('"')).toBe(false);
      }
    });
  });

  describe('Requirement 8: Result purity and error contract', () => {
    it('never throws exceptions, always returns Result', () => {
      expect(() => buildInClause(0)).not.toThrow();
      expect(() => buildInClause(-1, -1)).not.toThrow();
      expect(() => buildInClause(NaN, NaN)).not.toThrow();
      expect(() => buildInClause(Infinity, Infinity)).not.toThrow();
      expect(() => untypedBuild(null, null)).not.toThrow();
      expect(() => untypedBuild({}, {})).not.toThrow();
      expect(() => untypedBuild(undefined, undefined)).not.toThrow();
    });

    it('returns ValidationError instance with code VALIDATION_ERROR on failure', () => {
      const res = buildInClause(0);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('error details only contain { field, reason } and do not leak user input', () => {
      const res1 = buildInClause(-5);
      expect(isErr(res1)).toBe(true);
      if (isErr(res1) && res1.error.details) {
        expect(Object.keys(res1.error.details).sort()).toEqual(['field', 'reason']);
        expect((res1.error.details as Record<string, unknown>).value).toBeUndefined();
      }

      const res2 = buildInClause(3, 0);
      expect(isErr(res2)).toBe(true);
      if (isErr(res2) && res2.error.details) {
        expect(Object.keys(res2.error.details).sort()).toEqual(['field', 'reason']);
        expect((res2.error.details as Record<string, unknown>).value).toBeUndefined();
      }
    });
  });
});
