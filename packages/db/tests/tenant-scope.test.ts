import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildTenantScope,
  type TenantScope,
  type TenantScopeOptions,
} from '../src/index.js';

describe('FND-DB-8 — buildTenantScope: tenant isolation scope condition', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<TenantScope, ValidationError>,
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
    result: Result<TenantScope, ValidationError>,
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

  const untypedBuild = (options: unknown): Result<TenantScope, ValidationError> =>
    (buildTenantScope as unknown as (o: unknown) => Result<TenantScope, ValidationError>)(options);

  // -------------------------------------------------------------------------
  // Requirement 1, 6, 7, 9, 10: Valid Tenant Scope clause generation
  // -------------------------------------------------------------------------
  describe('Requirement 1, 6, 7, 9, 10: Valid Tenant Scope clause generation', () => {
    it('generates clause for default tenant_id column with placeholderStart 1', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id', 'org_id'],
        placeholderStart: 1,
      };
      assertOk(buildTenantScope(opts), '"tenant_id" = $1', 1);
    });

    it('generates clause for custom column (org_id) with placeholderStart 1', () => {
      const opts: TenantScopeOptions = {
        column: 'org_id',
        allowedColumns: ['org_id'],
        placeholderStart: 1,
      };
      assertOk(buildTenantScope(opts), '"org_id" = $1', 1);
    });

    it('substitutes given placeholderStart number, not always $1 (e.g. $2, $3)', () => {
      const opts2: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 2,
      };
      assertOk(buildTenantScope(opts2), '"tenant_id" = $2', 1);

      const opts3: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 3,
      };
      assertOk(buildTenantScope(opts3), '"tenant_id" = $3', 1);
    });

    it('substitutes higher placeholder numbers (e.g. $10, $100, $1000)', () => {
      const opts10: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 10,
      };
      assertOk(buildTenantScope(opts10), '"tenant_id" = $10', 1);

      const opts100: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 100,
      };
      assertOk(buildTenantScope(opts100), '"tenant_id" = $100', 1);

      const opts1000: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 1000,
      };
      assertOk(buildTenantScope(opts1000), '"tenant_id" = $1000', 1);
    });

    it('quotes column names with camelCase and PascalCase', () => {
      const opts1: TenantScopeOptions = {
        column: 'tenantId',
        allowedColumns: ['tenantId'],
        placeholderStart: 1,
      };
      assertOk(buildTenantScope(opts1), '"tenantId" = $1', 1);

      const opts2: TenantScopeOptions = {
        column: 'OrganizationId',
        allowedColumns: ['OrganizationId'],
        placeholderStart: 4,
      };
      assertOk(buildTenantScope(opts2), '"OrganizationId" = $4', 1);
    });

    it('quotes column names containing double quotes safely via quoteIdentifier', () => {
      const col = 'tenant"id';
      const opts: TenantScopeOptions = {
        column: col,
        allowedColumns: [col],
        placeholderStart: 1,
      };
      assertOk(buildTenantScope(opts), '"tenant""id" = $1', 1);
    });

    it('quotes Unicode column names correctly', () => {
      const opts: TenantScopeOptions = {
        column: 'организация',
        allowedColumns: ['организация'],
        placeholderStart: 1,
      };
      assertOk(buildTenantScope(opts), '"организация" = $1', 1);
    });

    it('safely quotes SQL reserved keywords used as column names', () => {
      const keywords = ['group', 'user', 'order', 'select', 'where', 'from'];
      for (const kw of keywords) {
        const opts: TenantScopeOptions = {
          column: kw,
          allowedColumns: [kw],
          placeholderStart: 1,
        };
        assertOk(buildTenantScope(opts), `"${kw}" = $1`, 1);
      }
    });

    it('always sets parameterCount to exactly 1', () => {
      const testStarts = [1, 2, 5, 42, 999];
      for (const start of testStarts) {
        const res = buildTenantScope({
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: start,
        });
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.parameterCount).toBe(1);
        }
      }
    });

    it('has exact spacing in clause: "<quoted_col>" = $<num>', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 1,
      };
      const res = buildTenantScope(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.clause).toBe('"tenant_id" = $1');
        const parts = res.value.clause.split(' ');
        expect(parts).toEqual(['"tenant_id"', '=', '$1']);
      }
    });

    it('strictly uses "=" comparison operator, never IN, LIKE, !=, <>, or inequalities', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 1,
      };
      const res = buildTenantScope(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const clause = res.value.clause;
        expect(clause).toContain(' = ');
        expect(clause).not.toContain('IN');
        expect(clause).not.toContain('in');
        expect(clause).not.toContain('LIKE');
        expect(clause).not.toContain('!=');
        expect(clause).not.toContain('<>');
        expect(clause).not.toContain('>');
        expect(clause).not.toContain('<');
      }
    });

    it('clause contains nothing except quoted column, "=" operator, and placeholder', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 7,
      };
      const res = buildTenantScope(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.clause).toMatch(/^"[^"\\]*(?:""[^"\\]*)*" = \$\d+$/);
      }
    });

    it('returns frozen result object', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 1,
      };
      const res = buildTenantScope(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 2: options validation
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
      assertValidationError(untypedBuild(['tenant_id']), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild([{ column: 'tenant_id' }]), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects string options', () => {
      assertValidationError(untypedBuild('tenant_id = $1'), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(''), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects number options', () => {
      assertValidationError(untypedBuild(42), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(0), {
        field: 'options',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(Number.NaN), {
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
      assertValidationError(untypedBuild(Symbol('options')), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects bigint options', () => {
      assertValidationError(untypedBuild(100n), {
        field: 'options',
        reason: 'invalid_type',
      });
    });

    it('rejects function options', () => {
      assertValidationError(untypedBuild(() => ({})), {
        field: 'options',
        reason: 'invalid_type',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3: allowedColumns validation
  // -------------------------------------------------------------------------
  describe('Requirement 3: allowedColumns validation', () => {
    it('rejects missing (undefined) allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          column: 'tenant_id',
          placeholderStart: 1,
        }),
        {
          field: 'allowedColumns',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects null allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          column: 'tenant_id',
          allowedColumns: null,
          placeholderStart: 1,
        }),
        {
          field: 'allowedColumns',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects non-array allowedColumns (object, string, number, boolean)', () => {
      const badTypes = [
        'tenant_id',
        42,
        true,
        false,
        { 0: 'tenant_id' },
        new Set(['tenant_id']),
      ];
      for (const bad of badTypes) {
        assertValidationError(
          untypedBuild({
            column: 'tenant_id',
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

    it('rejects empty allowedColumns array', () => {
      assertValidationError(
        buildTenantScope({
          column: 'tenant_id',
          allowedColumns: [],
          placeholderStart: 1,
        }),
        {
          field: 'allowedColumns',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects allowedColumns containing non-string elements', () => {
      const badLists = [
        [123],
        [null],
        [undefined],
        [true],
        [{}],
        [[]],
        ['tenant_id', 42],
        ['tenant_id', null],
        ['tenant_id', undefined],
        ['tenant_id', {}],
        ['tenant_id', true],
        [1, 'tenant_id'],
      ];

      for (const badList of badLists) {
        assertValidationError(
          untypedBuild({
            column: 'tenant_id',
            allowedColumns: badList,
            placeholderStart: 1,
          }),
          {
            field: 'allowedColumns',
            reason: 'invalid_type',
          },
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 4: column validation
  // -------------------------------------------------------------------------
  describe('Requirement 4: column validation', () => {
    it('rejects column missing or not in allowedColumns', () => {
      assertValidationError(
        buildTenantScope({
          column: 'unknown_col',
          allowedColumns: ['tenant_id', 'org_id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
      assertValidationError(
        buildTenantScope({
          column: 'user_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
    });

    it('rejects empty string column when not in allowedColumns', () => {
      assertValidationError(
        buildTenantScope({
          column: '',
          allowedColumns: ['tenant_id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
    });

    it('validates column with strict case sensitivity', () => {
      assertValidationError(
        buildTenantScope({
          column: 'Tenant_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
      assertValidationError(
        buildTenantScope({
          column: 'TENANT_ID',
          allowedColumns: ['tenant_id'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
      assertValidationError(
        buildTenantScope({
          column: 'tenant_id',
          allowedColumns: ['TENANT_ID'],
          placeholderStart: 1,
        }),
        {
          field: 'column',
          reason: 'column_not_allowed',
        },
      );
    });

    it('rejects non-string column values', () => {
      const nonStrings = [null, undefined, 123, true, false, {}, [], () => 'tenant_id'];
      for (const bad of nonStrings) {
        assertValidationError(
          untypedBuild({
            column: bad,
            allowedColumns: ['tenant_id'],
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
        buildTenantScope({
          column: badCol,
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
      const longCol = 't'.repeat(64);
      assertValidationError(
        buildTenantScope({
          column: longCol,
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
  // Requirement 5: placeholderStart validation
  // -------------------------------------------------------------------------
  describe('Requirement 5: placeholderStart validation', () => {
    it('rejects 0 as placeholderStart', () => {
      assertValidationError(
        untypedBuild({
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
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
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: -1,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
      assertValidationError(
        untypedBuild({
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: -100,
        }),
        {
          field: 'placeholderStart',
          reason: 'invalid_value',
        },
      );
    });

    it('rejects floating-point fractional numbers as placeholderStart', () => {
      const floats = [1.5, 0.5, 0.99, 2.0001, 10.7, Math.PI];
      for (const f of floats) {
        assertValidationError(
          untypedBuild({
            column: 'tenant_id',
            allowedColumns: ['tenant_id'],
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
            column: 'tenant_id',
            allowedColumns: ['tenant_id'],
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
      const stringNums = ['1', '0', '5', '10', '$1'];
      for (const s of stringNums) {
        assertValidationError(
          untypedBuild({
            column: 'tenant_id',
            allowedColumns: ['tenant_id'],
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
            column: 'tenant_id',
            allowedColumns: ['tenant_id'],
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
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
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
  // Requirement 7 & Dedicated Security: Tenant value never enters SQL
  // -------------------------------------------------------------------------
  describe('Requirement 7 & Dedicated Security: Tenant value never enters SQL', () => {
    it('does not embed any tenant value or identifier into clause (only placeholder)', () => {
      const arbitraryValues = [
        'org_12345',
        'tenant_abc',
        '01J00000000000000000000000',
        "' OR '1'='1",
        'admin',
      ];

      for (const val of arbitraryValues) {
        // Even if an attacker or buggy caller passed extra fields
        const opts = {
          column: 'tenant_id',
          allowedColumns: ['tenant_id'],
          placeholderStart: 1,
          tenantId: val,
          value: val,
        };
        const res = untypedBuild(opts);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.clause).toBe('"tenant_id" = $1');
          expect(res.value.clause).not.toContain(val);
        }
      }
    });

    it('dedicated fail-test: fails if implementation attempts to inline tenant value into clause', () => {
      const opts: TenantScopeOptions = {
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 3,
      };
      const res = buildTenantScope(opts);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        // Must match exactly quoted column, single space, "=", single space, "$" followed only by digits
        expect(res.value.clause).toBe('"tenant_id" = $3');
        // No single quotes (string literals) anywhere in the clause
        expect(res.value.clause).not.toContain("'");
        // No comma-separated lists or multiple placeholders
        expect(res.value.clause).not.toContain(',');
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 8: Error secrecy and details format
  // -------------------------------------------------------------------------
  describe('Requirement 8: Error secrecy and details format', () => {
    it('does not reflect user-supplied column names in error reason, field, or message', () => {
      const confidentialColumn = 'secret_confidential_tenant_col';
      const res = buildTenantScope({
        column: confidentialColumn,
        allowedColumns: ['tenant_id'],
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
      const resCol = buildTenantScope({
        column: 'secret',
        allowedColumns: ['tenant_id'],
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

      const resAllowed = untypedBuild({
        column: 'tenant_id',
        allowedColumns: [],
        placeholderStart: 1,
      });
      expect(isErr(resAllowed)).toBe(true);
      if (isErr(resAllowed)) {
        const details = resAllowed.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details.field).toBe('allowedColumns');
          expect(details.reason).toBe('invalid_type');
          const keys = Object.keys(details);
          for (const key of keys) {
            expect(['field', 'reason']).toContain(key);
          }
        }
      }

      const resStart = untypedBuild({
        column: 'tenant_id',
        allowedColumns: ['tenant_id'],
        placeholderStart: 0,
      });
      expect(isErr(resStart)).toBe(true);
      if (isErr(resStart)) {
        const details = resStart.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details.field).toBe('placeholderStart');
          expect(details.reason).toBe('invalid_value');
          const keys = Object.keys(details);
          for (const key of keys) {
            expect(['field', 'reason']).toContain(key);
          }
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 9: Immutability, prototype safety, and exception safety
  // -------------------------------------------------------------------------
  describe('Requirement 9: Immutability, prototype safety, and exception safety', () => {
    it('does not mutate frozen input options or frozen allowedColumns', () => {
      const allowed = Object.freeze(['tenant_id', 'org_id']);
      const opts: TenantScopeOptions = Object.freeze({
        column: 'tenant_id',
        allowedColumns: allowed,
        placeholderStart: 1,
      });

      expect(() => buildTenantScope(opts)).not.toThrow();
      const res = buildTenantScope(opts);
      assertOk(res, '"tenant_id" = $1');
      expect(allowed).toEqual(['tenant_id', 'org_id']);
    });

    it('works correctly with Object.create(null) options (prototype safety)', () => {
      const nullProtoOpts = Object.create(null);
      nullProtoOpts.column = 'tenant_id';
      nullProtoOpts.allowedColumns = ['tenant_id'];
      nullProtoOpts.placeholderStart = 1;

      const res = buildTenantScope(nullProtoOpts as TenantScopeOptions);
      assertOk(res, '"tenant_id" = $1');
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
        { column: 'tenant_id' },
        { column: 'tenant_id', allowedColumns: 'not-array' },
        { column: 'tenant_id', allowedColumns: ['tenant_id'], placeholderStart: null },
        { column: 'tenant_id', allowedColumns: ['tenant_id'], placeholderStart: -1 },
        { column: 42, allowedColumns: 42, placeholderStart: '42' },
      ];

      for (const c of malformedCases) {
        expect(() => untypedBuild(c)).not.toThrow();
      }
    });
  });
});
