import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildLimitOffsetClause } from '../src/index.js';
import type { LimitOffsetOptions } from '../src/index.js';

describe('DB-2 — buildLimitOffsetClause', () => {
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

  const untypedBuild = (limit: unknown, offset: unknown, opts?: unknown): Result<string, ValidationError> =>
    (buildLimitOffsetClause as unknown as (l: unknown, o: unknown, opt?: unknown) => Result<string, ValidationError>)(
      limit,
      offset,
      opts,
    );

  describe('Requirement 1: Valid values (integers >= 0)', () => {
    it('generates clause for typical pagination values (20, 40)', () => {
      assertOk(buildLimitOffsetClause(20, 40), 'LIMIT 20 OFFSET 40');
    });

    it('generates clause when offset is 0', () => {
      assertOk(buildLimitOffsetClause(1, 0), 'LIMIT 1 OFFSET 0');
      assertOk(buildLimitOffsetClause(50, 0), 'LIMIT 50 OFFSET 0');
    });

    it('generates clause for various valid limit and offset combinations', () => {
      assertOk(buildLimitOffsetClause(10, 5), 'LIMIT 10 OFFSET 5');
      assertOk(buildLimitOffsetClause(100, 1000), 'LIMIT 100 OFFSET 1000');
      assertOk(buildLimitOffsetClause(25, 250), 'LIMIT 25 OFFSET 250');
    });

    it('supports maximum safe integer values for limit and offset', () => {
      assertOk(
        buildLimitOffsetClause(Number.MAX_SAFE_INTEGER, 0),
        `LIMIT ${Number.MAX_SAFE_INTEGER} OFFSET 0`,
      );
      assertOk(
        buildLimitOffsetClause(0, Number.MAX_SAFE_INTEGER),
        `LIMIT 0 OFFSET ${Number.MAX_SAFE_INTEGER}`,
      );
      assertOk(
        buildLimitOffsetClause(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
        `LIMIT ${Number.MAX_SAFE_INTEGER} OFFSET ${Number.MAX_SAFE_INTEGER}`,
      );
    });
  });

  describe('Requirement 2: limit === 0 is allowed', () => {
    it('allows limit === 0 with offset 0', () => {
      assertOk(buildLimitOffsetClause(0, 0), 'LIMIT 0 OFFSET 0');
    });

    it('allows limit === 0 with positive offset', () => {
      assertOk(buildLimitOffsetClause(0, 1), 'LIMIT 0 OFFSET 1');
      assertOk(buildLimitOffsetClause(0, 50), 'LIMIT 0 OFFSET 50');
      assertOk(buildLimitOffsetClause(0, 1000), 'LIMIT 0 OFFSET 1000');
    });
  });

  describe('Requirement 3: Invalid limit', () => {
    it('rejects negative integers for limit', () => {
      assertValidationError(buildLimitOffsetClause(-1, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(-100, 20), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('rejects non-integer floating point numbers for limit', () => {
      assertValidationError(buildLimitOffsetClause(1.5, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(0.1, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(10.0001, 5), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(-0.5, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(Math.PI, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('rejects NaN and Infinity for limit', () => {
      assertValidationError(buildLimitOffsetClause(NaN, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(Infinity, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(-Infinity, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('rejects non-number types for limit (runtime bypass)', () => {
      assertValidationError(untypedBuild('20', 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild(null, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild(undefined, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild(true, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild(false, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild({}, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild([], 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(untypedBuild(10n, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });
  });

  describe('Requirement 4: Invalid offset', () => {
    it('rejects negative integers for offset', () => {
      assertValidationError(buildLimitOffsetClause(10, -1), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(0, -50), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });

    it('rejects non-integer floating point numbers for offset', () => {
      assertValidationError(buildLimitOffsetClause(10, 0.5), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, 1.99), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(0, -0.1), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, Math.E), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });

    it('rejects NaN and Infinity for offset', () => {
      assertValidationError(buildLimitOffsetClause(10, NaN), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, Infinity), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, -Infinity), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });

    it('rejects non-number types for offset (runtime bypass)', () => {
      assertValidationError(untypedBuild(10, '40'), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, null), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, undefined), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, true), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, {}), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, []), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(untypedBuild(10, 20n), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });
  });

  describe('Requirement 5: Beyond Number.isSafeInteger', () => {
    it('rejects limit beyond Number.MAX_SAFE_INTEGER', () => {
      assertValidationError(buildLimitOffsetClause(Number.MAX_SAFE_INTEGER + 2, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(2 ** 53, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(1e25, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('rejects limit at or below Number.MIN_SAFE_INTEGER', () => {
      assertValidationError(buildLimitOffsetClause(Number.MIN_SAFE_INTEGER, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
      assertValidationError(buildLimitOffsetClause(Number.MIN_SAFE_INTEGER - 1, 0), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('rejects offset beyond Number.MAX_SAFE_INTEGER', () => {
      assertValidationError(buildLimitOffsetClause(10, Number.MAX_SAFE_INTEGER + 2), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, 2 ** 53), {
        field: 'offset',
        reason: 'invalid_offset',
      });
      assertValidationError(buildLimitOffsetClause(10, 1e25), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });

    it('rejects offset at or below Number.MIN_SAFE_INTEGER', () => {
      assertValidationError(buildLimitOffsetClause(0, Number.MIN_SAFE_INTEGER), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });
  });

  describe('Requirement 6: opts.maxLimit validation', () => {
    it('allows any valid limit when opts is not provided or empty', () => {
      assertOk(buildLimitOffsetClause(100, 0), 'LIMIT 100 OFFSET 0');
      assertOk(buildLimitOffsetClause(1000, 0, {}), 'LIMIT 1000 OFFSET 0');
    });

    it('allows any valid limit when opts.maxLimit is explicitly undefined', () => {
      assertOk(buildLimitOffsetClause(100, 0, { maxLimit: undefined }), 'LIMIT 100 OFFSET 0');
    });

    it('allows limit when limit <= maxLimit', () => {
      assertOk(buildLimitOffsetClause(50, 0, { maxLimit: 50 }), 'LIMIT 50 OFFSET 0');
      assertOk(buildLimitOffsetClause(20, 10, { maxLimit: 50 }), 'LIMIT 20 OFFSET 10');
      assertOk(buildLimitOffsetClause(0, 0, { maxLimit: 0 }), 'LIMIT 0 OFFSET 0');
      assertOk(buildLimitOffsetClause(0, 5, { maxLimit: 100 }), 'LIMIT 0 OFFSET 5');
    });

    it('rejects limit with limit_too_large when limit > maxLimit', () => {
      assertValidationError(buildLimitOffsetClause(51, 0, { maxLimit: 50 }), {
        field: 'limit',
        reason: 'limit_too_large',
      });
      assertValidationError(buildLimitOffsetClause(1, 0, { maxLimit: 0 }), {
        field: 'limit',
        reason: 'limit_too_large',
      });
      assertValidationError(buildLimitOffsetClause(500, 10, { maxLimit: 100 }), {
        field: 'limit',
        reason: 'limit_too_large',
      });
    });

    it('works with frozen options objects', () => {
      const frozenOpts: LimitOffsetOptions = Object.freeze({ maxLimit: 25 });
      assertOk(buildLimitOffsetClause(25, 0, frozenOpts), 'LIMIT 25 OFFSET 0');
      assertValidationError(buildLimitOffsetClause(26, 0, frozenOpts), {
        field: 'limit',
        reason: 'limit_too_large',
      });
    });
  });

  describe('Requirement 7: SQL generation format and safety', () => {
    it('formats SQL clause exactly as "LIMIT n OFFSET m"', () => {
      const result = buildLimitOffsetClause(25, 75);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toMatch(/^LIMIT \d+ OFFSET \d+$/);
        expect(result.value).toBe('LIMIT 25 OFFSET 75');
      }
    });

    it('has exact spacing with no leading or trailing whitespace', () => {
      const result = buildLimitOffsetClause(10, 20);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.trim()).toBe(result.value);
        const tokens = result.value.split(' ');
        expect(tokens).toEqual(['LIMIT', '10', 'OFFSET', '20']);
      }
    });
  });

  describe('Requirement 8: Result pattern and no throw', () => {
    it('never throws for valid inputs', () => {
      expect(() => buildLimitOffsetClause(20, 40)).not.toThrow();
      expect(() => buildLimitOffsetClause(0, 0)).not.toThrow();
    });

    it('never throws for invalid inputs', () => {
      expect(() => untypedBuild(null, null)).not.toThrow();
      expect(() => untypedBuild(undefined, undefined)).not.toThrow();
      expect(() => untypedBuild({}, {})).not.toThrow();
      expect(() => untypedBuild(-1, -1)).not.toThrow();
      expect(() => untypedBuild(NaN, NaN)).not.toThrow();
      expect(() => untypedBuild(Infinity, Infinity)).not.toThrow();
    });

    it('error details only contain field and reason properties', () => {
      const resLimit = buildLimitOffsetClause(-1, 0);
      expect(isErr(resLimit)).toBe(true);
      if (isErr(resLimit)) {
        const details = resLimit.error.details ?? (resLimit.error as unknown as Record<string, unknown>);
        expect(details.field).toBe('limit');
        expect(details.reason).toBe('invalid_limit');
      }

      const resOffset = buildLimitOffsetClause(0, -1);
      expect(isErr(resOffset)).toBe(true);
      if (isErr(resOffset)) {
        const details = resOffset.error.details ?? (resOffset.error as unknown as Record<string, unknown>);
        expect(details.field).toBe('offset');
        expect(details.reason).toBe('invalid_offset');
      }

      const resTooLarge = buildLimitOffsetClause(100, 0, { maxLimit: 50 });
      expect(isErr(resTooLarge)).toBe(true);
      if (isErr(resTooLarge)) {
        const details = resTooLarge.error.details ?? (resTooLarge.error as unknown as Record<string, unknown>);
        expect(details.field).toBe('limit');
        expect(details.reason).toBe('limit_too_large');
      }
    });
  });
});
