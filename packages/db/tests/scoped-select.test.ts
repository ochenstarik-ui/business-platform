import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildScopedSelectQuery,
  buildScopedTable,
  buildScopedWhere,
  type ScopedSelect,
  type ScopedSelectSpec,
} from '../src/index.js';

describe('FND-DB-9 & FND-DB-12 — buildScopedSelectQuery: tenant-scoped select with soft-delete filtering', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<ScopedSelect, ValidationError>,
    expectedSql: string,
    expectedParameterOrder: readonly string[],
  ): void {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(result.value.sql).toBe(expectedSql);
    expect(result.value.parameterOrder).toEqual(expectedParameterOrder);
  }

  function assertValidationError(
    result: Result<ScopedSelect, ValidationError>,
    expected: { field?: string; reason: string },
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
      expect(field).toBe(expected.field);
    }
    expect(reason).toBe(expected.reason);

    if (result.error.details) {
      const keys = Object.keys(result.error.details);
      for (const key of keys) {
        expect(['field', 'reason']).toContain(key);
      }
      expect(result.error.details).not.toHaveProperty('column');
      expect(result.error.details).not.toHaveProperty('value');
    }
  }

  const untypedBuild = (spec: unknown): Result<ScopedSelect, ValidationError> =>
    buildScopedSelectQuery(spec);

  describe('Requirement 1 & 6: Basic scoped SELECT queries, default IS NULL and parameter ordering', () => {
    it('builds minimal scoped query with tenant condition and default IS NULL', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('builds scoped query with one whereEquals condition starting placeholder after tenant ($2)', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'total_cents'],
        allowedColumns: ['id', 'total_cents', 'tenant_id', 'status', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "total_cents" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2',
        ['tenant_id', 'status'],
      );
    });

    it('builds scoped query with multiple whereEquals conditions numbered sequentially ($2, $3)', () => {
      const spec: ScopedSelectSpec = {
        table: 'invoices',
        columns: ['id', 'number'],
        allowedColumns: ['id', 'number', 'org_id', 'currency', 'state', 'deleted_at'],
        tenantColumn: 'org_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['currency', 'state'],
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "number" FROM "invoices" WHERE "org_id" = $1 AND "deleted_at" IS NULL AND "currency" = $2 AND "state" = $3',
        ['org_id', 'currency', 'state'],
      );
    });

    it('preserves whereEquals order in parameterOrder and in SQL WHERE clause', () => {
      const spec1: ScopedSelectSpec = {
        table: 'items',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'a', 'b', 'c', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['c', 'a', 'b'],
      };
      assertOk(
        buildScopedSelectQuery(spec1),
        'SELECT "id" FROM "items" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "c" = $2 AND "a" = $3 AND "b" = $4',
        ['tenant_id', 'c', 'a', 'b'],
      );
    });

    it('supports full query with orderBy, limit and offset', () => {
      const spec: ScopedSelectSpec = {
        table: 'documents',
        columns: ['id', 'title'],
        allowedColumns: ['id', 'title', 'company_id', 'status', 'created_at', 'deleted_at'],
        tenantColumn: 'company_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
        orderBy: [{ field: 'created_at', direction: 'DESC' }],
        limit: 25,
        offset: 50,
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "title" FROM "documents" WHERE "company_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 ORDER BY "created_at" DESC LIMIT 25 OFFSET 50',
        ['company_id', 'status'],
      );
    });
  });

  describe('Requirement 2: Spec validation (not object or is array)', () => {
    it('rejects null spec', () => {
      assertValidationError(untypedBuild(null), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects undefined spec', () => {
      assertValidationError(untypedBuild(undefined), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects number spec', () => {
      assertValidationError(untypedBuild(123), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects string spec', () => {
      assertValidationError(untypedBuild('SELECT * FROM users'), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects boolean spec', () => {
      assertValidationError(untypedBuild(true), {
        field: 'spec',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild(false), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects array spec', () => {
      assertValidationError(untypedBuild([]), {
        field: 'spec',
        reason: 'invalid_type',
      });
      assertValidationError(untypedBuild([1, 2, 3]), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects function spec', () => {
      assertValidationError(untypedBuild(() => ({})), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });

    it('rejects symbol spec', () => {
      assertValidationError(untypedBuild(Symbol('test')), {
        field: 'spec',
        reason: 'invalid_type',
      });
    });
  });

  describe('Requirement 3: tenantColumn required validation', () => {
    it('rejects missing tenantColumn property', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects undefined tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: undefined,
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects null tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: null,
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects empty string tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', '', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: '',
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects untrimmed tenantColumn with leading whitespace', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', ' tenant_id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: ' tenant_id',
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects numeric tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: 123,
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects boolean tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: true,
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects object tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: { name: 'tenant_id' },
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });

    it('rejects array tenantColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: ['tenant_id'],
        }),
        {
          field: 'tenantColumn',
          reason: 'required',
        },
      );
    });
  });

  describe('Requirement 4: tenantColumn allowedColumns validation', () => {
    it('rejects tenantColumn not present in allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'name', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: 'tenant_id',
        }),
        {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        },
      );
    });

    it('is case-sensitive when checking tenantColumn against allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: 'TENANT_ID',
        }),
        {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        },
      );

      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'TENANT_ID', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: 'tenant_id',
        }),
        {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        },
      );
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-12: deletedAtColumn required and allowedColumns validation
  // -------------------------------------------------------------------------
  describe('FND-DB-12: deletedAtColumn required and allowedColumns validation', () => {
    it('rejects missing deletedAtColumn property', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects undefined deletedAtColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: undefined,
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects null deletedAtColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: null,
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects empty string deletedAtColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', ''],
          tenantColumn: 'tenant_id',
          deletedAtColumn: '',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects whitespace-only deletedAtColumn', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', '   '],
          tenantColumn: 'tenant_id',
          deletedAtColumn: '   ',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects untrimmed deletedAtColumn with leading whitespace', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', ' deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: ' deleted_at',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects untrimmed deletedAtColumn with trailing whitespace', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at '],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at ',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'required',
        },
      );
    });

    it('rejects non-string deletedAtColumn values', () => {
      const badValues = [123, true, false, {}, [], Symbol('del')];
      for (const val of badValues) {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: val,
          }),
          {
            field: 'deletedAtColumn',
            reason: 'required',
          },
        );
      }
    });

    it('rejects deletedAtColumn not present in allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'column_not_allowed',
        },
      );
    });

    it('checks deletedAtColumn against allowedColumns with case sensitivity', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'DELETED_AT',
        }),
        {
          field: 'deletedAtColumn',
          reason: 'column_not_allowed',
        },
      );
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-12: includeDeleted validation and behavior
  // -------------------------------------------------------------------------
  describe('FND-DB-12: includeDeleted validation and behavior', () => {
    it('omits IS NULL condition when includeDeleted is true', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id" FROM "users" WHERE "tenant_id" = $1',
        ['tenant_id'],
      );
    });

    it('omits IS NULL condition when includeDeleted is true with whereEquals', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
        whereEquals: ['status'],
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "status" = $2',
        ['tenant_id', 'status'],
      );
    });

    it('includes IS NULL condition when includeDeleted is explicitly false', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: false,
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('rejects string "true" with invalid_type', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          includeDeleted: 'true',
        }),
        {
          field: 'includeDeleted',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects string "false" with invalid_type', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          includeDeleted: 'false',
        }),
        {
          field: 'includeDeleted',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects string "yes" with invalid_type', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          includeDeleted: 'yes',
        }),
        {
          field: 'includeDeleted',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects number 1 and 0 with invalid_type', () => {
      for (const val of [1, 0, -1]) {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            includeDeleted: val,
          }),
          {
            field: 'includeDeleted',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects null, object, and array with invalid_type', () => {
      for (const val of [null, {}, [], { value: true }]) {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            includeDeleted: val,
          }),
          {
            field: 'includeDeleted',
            reason: 'invalid_type',
          },
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 5 & FND-DB-12: whereEquals rejection rules
  // -------------------------------------------------------------------------
  describe('whereEquals rejection rules (tenantColumn duplicated & deletedAtColumn in whereEquals)', () => {
    it('rejects when tenantColumn is in whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['tenant_id'],
        }),
        {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        },
      );
    });

    it('rejects when deletedAtColumn is in whereEquals alone', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['deleted_at'],
        }),
        {
          field: 'whereEquals',
          reason: 'deleted_at_in_where',
        },
      );
    });

    it('rejects when deletedAtColumn is at start of whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['deleted_at', 'status'],
        }),
        {
          field: 'whereEquals',
          reason: 'deleted_at_in_where',
        },
      );
    });

    it('rejects when deletedAtColumn is at end of whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status', 'deleted_at'],
        }),
        {
          field: 'whereEquals',
          reason: 'deleted_at_in_where',
        },
      );
    });

    it('rejects when deletedAtColumn is in middle of whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'role', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status', 'deleted_at', 'role'],
        }),
        {
          field: 'whereEquals',
          reason: 'deleted_at_in_where',
        },
      );
    });

    it('rejects when whereEquals contains column not in allowedColumns with field whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['disallowed_col'],
        }),
        {
          field: 'whereEquals',
          reason: 'column_not_allowed',
        },
      );
    });

    it('rejects when whereEquals contains duplicate columns with field whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status', 'status'],
        }),
        {
          field: 'whereEquals',
          reason: 'duplicate_column',
        },
      );
    });
  });

  describe('Requirement 7: WHERE clause is ALWAYS present', () => {
    it('includes WHERE when whereEquals is undefined', () => {
      const res = buildScopedSelectQuery({
        table: 'accounts',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: undefined,
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toContain('WHERE "tenant_id" = $1 AND "deleted_at" IS NULL');
        expect(res.value.parameterOrder).toEqual(['tenant_id']);
      }
    });

    it('includes WHERE when whereEquals is empty array', () => {
      const res = buildScopedSelectQuery({
        table: 'accounts',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: [],
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toContain('WHERE "tenant_id" = $1 AND "deleted_at" IS NULL');
        expect(res.value.parameterOrder).toEqual(['tenant_id']);
      }
    });

    it('includes WHERE even when includeDeleted is true and whereEquals is undefined', () => {
      const res = buildScopedSelectQuery({
        table: 'accounts',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
        whereEquals: undefined,
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toContain('WHERE "tenant_id" = $1');
        expect(res.value.parameterOrder).toEqual(['tenant_id']);
      }
    });
  });

  describe('Requirement 8: Inherited rules from select-query', () => {
    describe('table qualification and validation', () => {
      it('quotes schema-qualified table names', () => {
        const res = buildScopedSelectQuery({
          table: 'billing.invoices',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertOk(
          res,
          'SELECT "id" FROM "billing"."invoices" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
          ['tenant_id'],
        );
      });

      it('quotes 3-part qualified table names', () => {
        const res = buildScopedSelectQuery({
          table: 'krona.billing.invoices',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertOk(
          res,
          'SELECT "id" FROM "krona"."billing"."invoices" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
          ['tenant_id'],
        );
      });

      it('rejects empty table name', () => {
        assertValidationError(
          untypedBuild({
            table: '',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          {
            reason: 'empty_part',
          },
        );
      });

      it('rejects table name containing null byte', () => {
        assertValidationError(
          untypedBuild({
            table: 'users\0',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          {
            reason: 'invalid_char',
          },
        );
      });
    });

    describe('columns validation', () => {
      it('rejects empty columns array', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: [],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          {
            field: 'columns',
            reason: 'empty_columns',
          },
        );
      });

      it('rejects columns containing duplicate fields', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id', 'id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          {
            field: 'columns',
            reason: 'duplicate_column',
          },
        );
      });

      it('rejects columns containing field not in allowedColumns', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id', 'secret'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          {
            field: 'columns',
            reason: 'field_not_allowed',
          },
        );
      });

      it('allows tenantColumn itself to be selected in columns', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id', 'tenant_id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertOk(
          res,
          'SELECT "id", "tenant_id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
          ['tenant_id'],
        );
      });

      it('allows deletedAtColumn itself to be selected in columns', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id', 'deleted_at'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertOk(
          res,
          'SELECT "id", "deleted_at" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
          ['tenant_id'],
        );
      });
    });

    describe('whereEquals validation', () => {
      it('rejects whereEquals column not in allowedColumns', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            whereEquals: ['disallowed_col'],
          }),
          {
            field: 'whereEquals',
            reason: 'column_not_allowed',
          },
        );
      });

      it('rejects duplicate columns in whereEquals', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            whereEquals: ['status', 'status'],
          }),
          {
            reason: 'duplicate_column',
          },
        );
      });
    });

    describe('orderBy validation and generation', () => {
      it('adds ORDER BY with default direction ASC', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'name', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'name' }],
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL ORDER BY "name" ASC',
          ['tenant_id'],
        );
      });

      it('adds ORDER BY with explicit DESC direction', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'created_at', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'created_at', direction: 'DESC' }],
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL ORDER BY "created_at" DESC',
          ['tenant_id'],
        );
      });

      it('rejects orderBy column not in allowedColumns', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            orderBy: [{ field: 'not_allowed' }],
          }),
          {
            reason: 'field_not_allowed',
          },
        );
      });
    });

    describe('limit and offset', () => {
      it('supports limit and offset', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          limit: 10,
          offset: 20,
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL LIMIT 10 OFFSET 20',
          ['tenant_id'],
        );
      });

      it('rejects negative limit', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            limit: -5,
          }),
          {
            reason: 'invalid_limit',
          },
        );
      });

      it('rejects negative offset when limit is provided', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            limit: 10,
            offset: -10,
          }),
          {
            field: 'offset',
            reason: 'invalid_offset',
          },
        );
      });
    });
  });

  describe('Requirement 9: Error payload purity (only field and reason)', () => {
    it('contains strictly field and reason in details for spec error', () => {
      const res = untypedBuild(123);
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason in details for tenantColumn required', () => {
      const res = untypedBuild({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason in details for deletedAtColumn required', () => {
      const res = untypedBuild({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason in details for tenant_column_duplicated', () => {
      const res = untypedBuild({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['tenant_id'],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason in details for deleted_at_in_where', () => {
      const res = untypedBuild({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['deleted_at'],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });
  });

  describe('Requirement 10: Immutability, freezing and no throws', () => {
    it('freezes the returned ScopedSelect object and parameterOrder array', () => {
      const res = buildScopedSelectQuery({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('does not mutate input spec or arrays', () => {
      const columns = ['id', 'name'];
      const allowedColumns = ['id', 'name', 'tenant_id', 'status', 'deleted_at'];
      const whereEquals = ['status'];
      const orderBy = [{ field: 'id', direction: 'ASC' as const }];

      const spec: ScopedSelectSpec = {
        table: 'users',
        columns,
        allowedColumns,
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals,
        orderBy,
        limit: 10,
        offset: 5,
      };

      const columnsClone = [...columns];
      const allowedClone = [...allowedColumns];
      const whereEqualsClone = [...whereEquals];

      const res = buildScopedSelectQuery(spec);
      expect(isOk(res)).toBe(true);

      expect(spec.columns).toEqual(columnsClone);
      expect(spec.allowedColumns).toEqual(allowedClone);
      expect(spec.whereEquals).toEqual(whereEqualsClone);
    });

    it('never throws on unexpected inputs, returning Err instead', () => {
      const evilInputs = [
        null,
        undefined,
        NaN,
        Infinity,
        '',
        false,
        {},
        { table: null },
        { table: 'users', columns: null },
        { table: 'users', columns: ['id'], allowedColumns: null },
        { table: 'users', columns: ['id'], allowedColumns: ['id'], tenantColumn: null },
        { table: 'users', columns: ['id'], allowedColumns: ['id', 'tenant_id'], tenantColumn: 'tenant_id', deletedAtColumn: null },
        { table: 'users', columns: ['id'], allowedColumns: ['id', 'tenant_id', 'del'], tenantColumn: 'tenant_id', deletedAtColumn: 'del', whereEquals: null },
        { table: 'users', columns: ['id'], allowedColumns: ['id', 'tenant_id', 'del'], tenantColumn: 'tenant_id', deletedAtColumn: 'del', orderBy: [{ field: 'not_allowed' }] },
      ];

      for (const input of evilInputs) {
        expect(() => untypedBuild(input)).not.toThrow();
        const res = untypedBuild(input);
        expect(isErr(res)).toBe(true);
      }
    });
  });

  describe('Invariant Gate: Condition ordering and tenant + soft-delete cannot be bypassed', () => {
    const whereOptions = [
      { name: 'omitted whereEquals', whereEquals: undefined },
      { name: 'empty whereEquals', whereEquals: [] as readonly string[] },
      { name: 'single whereEquals', whereEquals: ['status'] as readonly string[] },
      { name: 'multi whereEquals', whereEquals: ['status', 'category'] as readonly string[] },
    ];

    const orderOptions = [
      { name: 'omitted orderBy', orderBy: undefined },
      { name: 'empty orderBy', orderBy: [] },
      { name: 'single orderBy', orderBy: [{ field: 'id', direction: 'ASC' as const }] },
    ];

    const paginationOptions = [
      { name: 'no pagination', limit: undefined, offset: undefined },
      { name: 'with limit only', limit: 50, offset: undefined },
      { name: 'with limit and offset', limit: 50, offset: 100 },
    ];

    for (const w of whereOptions) {
      for (const o of orderOptions) {
        for (const p of paginationOptions) {
          it(`guarantees tenant condition is first and deletedAt IS NULL is second: ${w.name}, ${o.name}, ${p.name}`, () => {
            const res = buildScopedSelectQuery({
              table: 'audit_logs',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'status', 'category', 'deleted_at'],
              tenantColumn: 'tenant_id',
              deletedAtColumn: 'deleted_at',
              whereEquals: w.whereEquals,
              orderBy: o.orderBy,
              limit: p.limit,
              offset: p.offset,
            });

            expect(isOk(res)).toBe(true);
            if (isOk(res)) {
              // Must have WHERE
              expect(res.value.sql).toMatch(/\bWHERE\b/);
              // Tenant condition must be first in WHERE with placeholder $1, followed immediately by IS NULL
              expect(res.value.sql).toMatch(/WHERE\s+"tenant_id"\s*=\s*\$1\s+AND\s+"deleted_at"\s+IS\s+NULL/);
              // parameterOrder must begin with tenantColumn
              expect(res.value.parameterOrder[0]).toBe('tenant_id');
              // Number of placeholders matches parameterOrder length
              const placeholders = res.value.sql.match(/\$\d+/g) ?? [];
              expect(placeholders.length).toBe(res.value.parameterOrder.length);
            }
          });

          it(`guarantees tenant condition is first and IS NULL is absent when includeDeleted is true: ${w.name}, ${o.name}, ${p.name}`, () => {
            const res = buildScopedSelectQuery({
              table: 'audit_logs',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'status', 'category', 'deleted_at'],
              tenantColumn: 'tenant_id',
              deletedAtColumn: 'deleted_at',
              includeDeleted: true,
              whereEquals: w.whereEquals,
              orderBy: o.orderBy,
              limit: p.limit,
              offset: p.offset,
            });

            expect(isOk(res)).toBe(true);
            if (isOk(res)) {
              expect(res.value.sql).toMatch(/\bWHERE\b/);
              expect(res.value.sql).not.toContain('IS NULL');
              expect(res.value.sql).toMatch(/WHERE\s+"tenant_id"\s*=\s*\$1/);
              expect(res.value.parameterOrder[0]).toBe('tenant_id');
              const placeholders = res.value.sql.match(/\$\d+/g) ?? [];
              expect(placeholders.length).toBe(res.value.parameterOrder.length);
            }
          });
        }
      }
    }
  });

  // =========================================================================
  // FND-DB-14: Keyset pagination in buildScopedSelectQuery
  // =========================================================================
  describe('FND-DB-14 — keyset pagination (cursor) in buildScopedSelectQuery', () => {
    describe('Positive: Output without cursor remains unchanged (full string equality via toBe)', () => {
      it('matches exact full SQL string without cursor for minimal query', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
          ['tenant_id'],
        );
      });

      it('matches exact full SQL string without cursor with whereEquals, orderBy, limit and offset', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'amount'],
          allowedColumns: ['id', 'amount', 'tenant_id', 'status', 'created_at', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status'],
          orderBy: [{ field: 'created_at', direction: 'DESC' }],
          limit: 10,
          offset: 20,
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "amount" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 ORDER BY "created_at" DESC LIMIT 10 OFFSET 20',
          ['tenant_id', 'status'],
        );
      });
    });

    describe('Single-column cursor with ASC and DESC operators', () => {
      it('builds single-column cursor with ASC direction using > operator', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('builds single-column cursor with default (omitted) direction using > operator', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('builds single-column cursor with DESC direction using < operator', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'DESC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" < $2 ORDER BY "id" DESC',
          ['tenant_id', 'id'],
        );
      });

      it('rejects string token for after with invalid_type', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: 'cursor_token_value',
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'invalid_type',
        });
      });
    });

    describe('Multi-column (tuple) cursor comparison', () => {
      it('builds two-column tuple cursor with ASC direction: ("created_at", "id") > ($2, $3)', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") > ($2, $3) ORDER BY "created_at" ASC, "id" ASC',
          ['tenant_id', 'created_at', 'id'],
        );
      });

      it('builds two-column tuple cursor with DESC direction: ("created_at", "id") < ($2, $3)', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'DESC' },
            { field: 'id', direction: 'DESC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") < ($2, $3) ORDER BY "created_at" DESC, "id" DESC',
          ['tenant_id', 'created_at', 'id'],
        );
      });

      it('builds three-column tuple cursor with ASC direction: ("priority", "created_at", "id") > ($2, $3, $4)', () => {
        const spec: ScopedSelectSpec = {
          table: 'tasks',
          columns: ['id', 'priority', 'created_at'],
          allowedColumns: ['id', 'priority', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'priority', direction: 'ASC' },
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['priority', 'created_at', 'id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "priority", "created_at" FROM "tasks" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("priority", "created_at", "id") > ($2, $3, $4) ORDER BY "priority" ASC, "created_at" ASC, "id" ASC',
          ['tenant_id', 'priority', 'created_at', 'id'],
        );
      });

      it('builds three-column tuple cursor with DESC direction: ("priority", "created_at", "id") < ($2, $3, $4)', () => {
        const spec: ScopedSelectSpec = {
          table: 'tasks',
          columns: ['id', 'priority', 'created_at'],
          allowedColumns: ['id', 'priority', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'priority', direction: 'DESC' },
            { field: 'created_at', direction: 'DESC' },
            { field: 'id', direction: 'DESC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['priority', 'created_at', 'id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "priority", "created_at" FROM "tasks" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("priority", "created_at", "id") < ($2, $3, $4) ORDER BY "priority" DESC, "created_at" DESC, "id" DESC',
          ['tenant_id', 'priority', 'created_at', 'id'],
        );
      });
    });

    describe('Sequential placeholder numbering across whereEquals + cursor + limit', () => {
      it('sequences placeholders: tenant ($1), whereEquals ($2, $3), cursor ($4, $5), limit 25', () => {
        const spec: ScopedSelectSpec = {
          table: 'tickets',
          columns: ['id', 'title'],
          allowedColumns: ['id', 'title', 'tenant_id', 'status', 'category', 'created_at', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status', 'category'],
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
          limit: 25,
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "title" FROM "tickets" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 AND "category" = $3 AND ("created_at", "id") > ($4, $5) ORDER BY "created_at" ASC, "id" ASC LIMIT 25',
          ['tenant_id', 'status', 'category', 'created_at', 'id'],
        );
      });

      it('sequences placeholders with includeDeleted: true (omits IS NULL condition)', () => {
        const spec: ScopedSelectSpec = {
          table: 'tickets',
          columns: ['id', 'title'],
          allowedColumns: ['id', 'title', 'tenant_id', 'status', 'created_at', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          includeDeleted: true,
          whereEquals: ['status'],
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
          limit: 50,
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id", "title" FROM "tickets" WHERE "tenant_id" = $1 AND "status" = $2 AND ("created_at", "id") > ($3, $4) ORDER BY "created_at" ASC, "id" ASC LIMIT 50',
          ['tenant_id', 'status', 'created_at', 'id'],
        );
      });
    });

    describe('FND-DB-15: Unique key validation (single way to declare uniqueness)', () => {
      it('accepts uniqueKey when matching last key of orderBy', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'name'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'name', direction: 'ASC' }, { field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['name', 'id'],
        };
        const res = buildScopedSelectQuery(spec);
        expect(isOk(res)).toBe(true);
      });

      it('rejects when uniqueColumn is provided instead of uniqueKey (removed field has no effect)', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'name'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'name', direction: 'ASC' as const }, { field: 'id', direction: 'ASC' as const }],
          after: true,
          uniqueColumn: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('rejects when isLastKeyUnique: true is provided instead of uniqueKey (removed field has no effect)', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: true,
          isLastKeyUnique: true,
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('rejects when uniqueColumns array is provided instead of uniqueKey (removed field has no effect)', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'email'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'email', direction: 'ASC' as const }, { field: 'id', direction: 'ASC' as const }],
          after: true,
          uniqueColumns: ['id', 'email'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('rejects when all removed uniqueness fields are provided together without uniqueKey', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: true,
          uniqueColumn: 'id',
          isLastKeyUnique: true,
          uniqueColumns: ['id'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('rejects when after is used without declaring uniqueKey (default is reject)', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('rejects when uniqueKey does not match last key of orderBy', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'name', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });
    });

    describe('Rejection: after conflicts with offset', () => {
      it('rejects when both after and offset are specified (offset positive)', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          offset: 10,
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'conflicts_with_offset',
        });
      });

      it('rejects when both after and offset are specified (offset 0)', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          offset: 0,
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'conflicts_with_offset',
        });
      });
    });

    describe('Rejection: after without orderBy or empty orderBy', () => {
      it('rejects when after is specified but orderBy is undefined', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'required',
        });
      });

      it('rejects when after is specified but orderBy is empty array', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'required',
        });
      });
    });

    describe('Rejection: mixed order directions in composite key', () => {
      it('rejects composite orderBy with ASC and DESC mixed directions', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'created_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'DESC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'mixed_order_directions',
        });
      });

      it('rejects 3-column composite orderBy with mixed directions', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'a', 'b'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'a', direction: 'ASC' },
            { field: 'b', direction: 'DESC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'mixed_order_directions',
        });
      });
    });

    describe('FND-DB-15: after single form (boolean only) validation', () => {
      it('works when after is explicitly true', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('does not enable cursor mode when after is explicitly false', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: false,
        };
        const res = buildScopedSelectQuery(spec);
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL ORDER BY "id" ASC',
          ['tenant_id'],
        );
      });

      it('rejects empty string after with invalid_type', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: '',
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'invalid_type',
        });
      });

      it('rejects non-empty string token after with invalid_type', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: 'cursor_token_123',
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'invalid_type',
        });
      });

      it('rejects array after with invalid_type', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: ['id'],
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'invalid_type',
        });
      });

      it('rejects empty array after with invalid_type', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: [],
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'after',
          reason: 'invalid_type',
        });
      });

      it('rejects numeric after values with invalid_type', () => {
        for (const val of [1, 0, -1]) {
          assertValidationError(
            buildScopedSelectQuery({
              table: 'users',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'deleted_at'],
              tenantColumn: 'tenant_id',
              deletedAtColumn: 'deleted_at',
              orderBy: [{ field: 'id', direction: 'ASC' as const }],
              after: val,
              uniqueKey: 'id',
            }),
            {
              field: 'after',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects object after with invalid_type', () => {
        assertValidationError(
          buildScopedSelectQuery({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            orderBy: [{ field: 'id', direction: 'ASC' as const }],
            after: {},
            uniqueKey: 'id',
          }),
          {
            field: 'after',
            reason: 'invalid_type',
          },
        );
      });

      it('rejects null after with invalid_type', () => {
        assertValidationError(
          buildScopedSelectQuery({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            orderBy: [{ field: 'id', direction: 'ASC' as const }],
            after: null,
            uniqueKey: 'id',
          }),
          {
            field: 'after',
            reason: 'invalid_type',
          },
        );
      });
    });

    describe('FND-DB-15: Prototype pollution / own properties validation', () => {
      it('rejects spec where all required properties are on the prototype', () => {
        const proto = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        };
        const spec = Object.create(proto);
        const res = buildScopedSelectQuery(spec);
        expect(isErr(res)).toBe(true);
      });

      it('rejects when tenantColumn is inherited from prototype', () => {
        const proto = { tenantColumn: 'tenant_id' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
        });
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'tenantColumn',
          reason: 'required',
        });
      });

      it('rejects when deletedAtColumn is inherited from prototype', () => {
        const proto = { deletedAtColumn: 'deleted_at' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
        });
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'deletedAtColumn',
          reason: 'required',
        });
      });

      it('rejects when table is inherited from prototype', () => {
        const proto = { table: 'users' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'table',
          reason: 'required',
        });
      });

      it('rejects when columns is inherited from prototype', () => {
        const proto = { columns: ['id'] };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'columns',
          reason: 'empty_columns',
        });
      });

      it('rejects when allowedColumns is inherited from prototype', () => {
        const proto = { allowedColumns: ['id', 'tenant_id', 'deleted_at'] };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        const res = buildScopedSelectQuery(spec);
        expect(isErr(res)).toBe(true);
      });

      it('ignores uniqueKey on prototype so cursor is rejected with last_key_not_unique', () => {
        const proto = { uniqueKey: 'id' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
          after: true,
        });
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'last_key_not_unique',
        });
      });

      it('ignores after on prototype so cursor mode is not enabled', () => {
        const proto = { after: true, uniqueKey: 'id' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' as const }],
        });
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL ORDER BY "id" ASC',
          ['tenant_id'],
        );
      });
    });

    describe('FND-DB-15: Error field pointing to exact location in spec', () => {
      it('rejects orderBy column not in allowedColumns with field orderBy (not after) when after is true', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'forbidden_col', direction: 'ASC' }],
          after: true,
          uniqueKey: 'forbidden_col',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_not_allowed',
        });
      });

      it('rejects composite orderBy column not in allowedColumns with field orderBy (not after)', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'created_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'forbidden_col', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'forbidden_col',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_not_allowed',
        });
      });

      it('rejects invalid order direction with field orderBy (not sort)', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'INVALID_DIR' }],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'invalid_direction',
        });
      });

      it('rejects non-string order direction with field orderBy (not sort)', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 123 }],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'invalid_direction',
        });
      });
    });

    describe('FND-DB-14 Invariant Gate: condition ordering, placeholders and parameterOrder', () => {
      it('guarantees WHERE clause condition order: tenant, deletedAt IS NULL, whereEquals, cursor', () => {
        const spec: ScopedSelectSpec = {
          table: 'records',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'w1', 'w2', 'c1'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['w1', 'w2'],
          orderBy: [
            { field: 'c1', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['c1', 'id'],
          limit: 10,
        };
        const res = buildScopedSelectQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const sql = res.value.sql;
          expect(sql).toBe(
            'SELECT "id" FROM "records" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "w1" = $2 AND "w2" = $3 AND ("c1", "id") > ($4, $5) ORDER BY "c1" ASC, "id" ASC LIMIT 10',
          );
          expect(res.value.parameterOrder).toEqual(['tenant_id', 'w1', 'w2', 'c1', 'id']);
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
        }
      });
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-17: Non-null columns requirement for cursor pagination (Method A)
  // -------------------------------------------------------------------------
  describe('FND-DB-17 — nonNullColumns declaration required for keyset pagination (Method A)', () => {
    describe('Rejection rules when cursor columns are not declared non-null', () => {
      it('rejects single-column cursor when nonNullColumns is omitted with field orderBy and reason column_nullable', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });

      it('rejects single-column cursor when cursor column is not in nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['name'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });

      it('rejects multi-column cursor when nonNullColumns is empty', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: [],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });

      it('rejects multi-column cursor when first column is missing from nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });

      it('rejects multi-column cursor when last column (uniqueKey) is missing from nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });

      it('rejects three-column cursor when middle column is missing from nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'tasks',
          columns: ['id', 'priority', 'created_at'],
          allowedColumns: ['id', 'priority', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'priority', direction: 'ASC' },
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['priority', 'id'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });
    });

    describe('Validation of nonNullColumns itself', () => {
      it('rejects nonNullColumns as a non-array value with field nonNullColumns and reason invalid_type', () => {
        const invalidTypes = ['id', 123, true, {}, null];
        for (const val of invalidTypes) {
          assertValidationError(
            untypedBuild({
              table: 'users',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'deleted_at'],
              tenantColumn: 'tenant_id',
              deletedAtColumn: 'deleted_at',
              orderBy: [{ field: 'id', direction: 'ASC' }],
              after: true,
              uniqueKey: 'id',
              nonNullColumns: val,
            }),
            {
              field: 'nonNullColumns',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects nonNullColumns containing non-string items with field nonNullColumns and reason invalid_type', () => {
        const invalidArrays = [[123], [null], [{}], ['id', 456]];
        for (const val of invalidArrays) {
          assertValidationError(
            untypedBuild({
              table: 'users',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'deleted_at'],
              tenantColumn: 'tenant_id',
              deletedAtColumn: 'deleted_at',
              orderBy: [{ field: 'id', direction: 'ASC' }],
              after: true,
              uniqueKey: 'id',
              nonNullColumns: val,
            }),
            {
              field: 'nonNullColumns',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects nonNullColumns containing column not in allowedColumns with field nonNullColumns and reason column_not_allowed', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            orderBy: [{ field: 'id', direction: 'ASC' }],
            after: true,
            uniqueKey: 'id',
            nonNullColumns: ['id', 'unknown_column'],
          }),
          {
            field: 'nonNullColumns',
            reason: 'column_not_allowed',
          },
        );
      });
    });

    describe('Scope of nonNullColumns declaration', () => {
      it('declaration applies specifically to cursor columns, not all columns in allowedColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name', 'status'],
          allowedColumns: ['id', 'name', 'status', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "name", "status" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('permits non-cursor columns from allowedColumns to be listed in nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id', 'name', 'tenant_id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('declaring non-cursor columns non-null does not allow an undeclared cursor column to pass', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['name', 'tenant_id'],
        };
        assertValidationError(buildScopedSelectQuery(spec), {
          field: 'orderBy',
          reason: 'column_nullable',
        });
      });
    });

    describe('Positive execution with full query string comparison', () => {
      it('builds single-column cursor with ASC direction when column is declared non-null', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'ASC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" > $2 ORDER BY "id" ASC',
          ['tenant_id', 'id'],
        );
      });

      it('builds single-column cursor with DESC direction when column is declared non-null', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'id', direction: 'DESC' }],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "id" < $2 ORDER BY "id" DESC',
          ['tenant_id', 'id'],
        );
      });

      it('builds two-column tuple cursor with ASC direction when both columns are declared non-null', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") > ($2, $3) ORDER BY "created_at" ASC, "id" ASC',
          ['tenant_id', 'created_at', 'id'],
        );
      });

      it('builds two-column tuple cursor with DESC direction when both columns are declared non-null', () => {
        const spec: ScopedSelectSpec = {
          table: 'orders',
          columns: ['id', 'created_at'],
          allowedColumns: ['id', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'created_at', direction: 'DESC' },
            { field: 'id', direction: 'DESC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['created_at', 'id'],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "created_at" FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("created_at", "id") < ($2, $3) ORDER BY "created_at" DESC, "id" DESC',
          ['tenant_id', 'created_at', 'id'],
        );
      });

      it('builds three-column tuple cursor with ASC direction and limit when all cursor columns are declared non-null', () => {
        const spec: ScopedSelectSpec = {
          table: 'tasks',
          columns: ['id', 'priority', 'created_at'],
          allowedColumns: ['id', 'priority', 'created_at', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [
            { field: 'priority', direction: 'ASC' },
            { field: 'created_at', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['priority', 'created_at', 'id'],
          limit: 25,
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "priority", "created_at" FROM "tasks" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND ("priority", "created_at", "id") > ($2, $3, $4) ORDER BY "priority" ASC, "created_at" ASC, "id" ASC LIMIT 25',
          ['tenant_id', 'priority', 'created_at', 'id'],
        );
      });

      it('preserves condition ordering, placeholders and parameterOrder with whereEquals and nonNullColumns cursor', () => {
        const spec: ScopedSelectSpec = {
          table: 'records',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'w1', 'w2', 'c1'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['w1', 'w2'],
          orderBy: [
            { field: 'c1', direction: 'ASC' },
            { field: 'id', direction: 'ASC' },
          ],
          after: true,
          uniqueKey: 'id',
          nonNullColumns: ['c1', 'id'],
          limit: 10,
        };
        const res = buildScopedSelectQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe(
            'SELECT "id" FROM "records" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "w1" = $2 AND "w2" = $3 AND ("c1", "id") > ($4, $5) ORDER BY "c1" ASC, "id" ASC LIMIT 10',
          );
          expect(res.value.parameterOrder).toEqual(['tenant_id', 'w1', 'w2', 'c1', 'id']);
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
        }
      });

      it('allows query without cursor (after omitted) without nonNullColumns', () => {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id', 'name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          orderBy: [{ field: 'name', direction: 'ASC' }],
        };
        assertOk(
          buildScopedSelectQuery(spec),
          'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL ORDER BY "name" ASC',
          ['tenant_id'],
        );
      });
    });

    describe('FND-DB-16 / FND-DB-21 — buildScopedTable and buildScopedWhere unit coverage', () => {
      describe('buildScopedTable', () => {
        it('accepts simple table name string and returns quoted identifier', () => {
          const res = buildScopedTable('users');
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value).toBe('"users"');
          }
        });

        it('accepts schema-qualified table name string and returns quoted identifiers', () => {
          const res = buildScopedTable('public.orders');
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value).toBe('"public"."orders"');
          }
        });

        it('accepts spec object with table property', () => {
          const res = buildScopedTable({ table: 'audit_logs' });
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value).toBe('"audit_logs"');
          }
        });

        it('rejects invalid specOrTable type (null, undefined, number, array)', () => {
          const badInputs = [null, undefined, 123, true, []];
          for (const input of badInputs) {
            const res = buildScopedTable(input);
            expect(isErr(res)).toBe(true);
            if (isErr(res)) {
              expect(res.error.details).toEqual({ field: 'spec', reason: 'invalid_type' });
            }
          }
        });

        it('rejects spec object without table property with required reason', () => {
          const res = buildScopedTable({});
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'table', reason: 'required' });
          }
        });

        it('rejects spec object with non-string table property', () => {
          const res = buildScopedTable({ table: 123 });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'table', reason: 'invalid_type' });
          }
        });

        it('returns quoteQualifiedIdentifier errors as-is for invalid table names', () => {
          const resEmpty = buildScopedTable('');
          expect(isErr(resEmpty)).toBe(true);
          if (isErr(resEmpty)) {
            expect(resEmpty.error.details).toEqual({ field: 'identifier', reason: 'empty_part' });
          }

          const resBadChar = buildScopedTable('public.\0users');
          expect(isErr(resBadChar)).toBe(true);
          if (isErr(resBadChar)) {
            expect(resBadChar.error.details).toEqual({ field: 'identifier', reason: 'invalid_char' });
          }

          const resTooMany = buildScopedTable('a.b.c.d');
          expect(isErr(resTooMany)).toBe(true);
          if (isErr(resTooMany)) {
            expect(resTooMany.error.details).toEqual({ field: 'identifier', reason: 'too_many_parts' });
          }
        });
      });

      describe('buildScopedWhere', () => {
        it('builds scoped WHERE with tenant and deletedAt filtering', () => {
          const spec = {
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            includeDeleted: false,
          };
          const res = buildScopedWhere(spec);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.whereClause).toBe('WHERE "tenant_id" = $1 AND "deleted_at" IS NULL');
            expect(res.value.parameterOrder).toEqual(['tenant_id']);
            expect(Object.isFrozen(res.value)).toBe(true);
            expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
          }
        });

        it('omits deleted_at check when includeDeleted is true', () => {
          const spec = {
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            includeDeleted: true,
          };
          const res = buildScopedWhere(spec);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.whereClause).toBe('WHERE "tenant_id" = $1');
            expect(res.value.parameterOrder).toEqual(['tenant_id']);
          }
        });

        it('builds scoped WHERE with whereEquals conditions', () => {
          const spec = {
            allowedColumns: ['id', 'tenant_id', 'deleted_at', 'status', 'category'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            whereEquals: ['status', 'category'],
          };
          const res = buildScopedWhere(spec);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.whereClause).toBe(
              'WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 AND "category" = $3',
            );
            expect(res.value.parameterOrder).toEqual(['tenant_id', 'status', 'category']);
          }
        });

        it('builds scoped WHERE with cursor clause appended', () => {
          const spec = {
            allowedColumns: ['id', 'tenant_id', 'deleted_at', 'status'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            whereEquals: ['status'],
          };
          const cursor = {
            clause: '("id") > ($3)',
            columns: ['id'],
          };
          const res = buildScopedWhere(spec, cursor);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.whereClause).toBe(
              'WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 AND ("id") > ($3)',
            );
            expect(res.value.parameterOrder).toEqual(['tenant_id', 'status', 'id']);
          }
        });

        it('rejects invalid spec type', () => {
          const res = buildScopedWhere(null);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'spec', reason: 'invalid_type' });
          }
        });

        it('rejects missing or empty allowedColumns', () => {
          const resMissing = buildScopedWhere({});
          expect(isErr(resMissing)).toBe(true);
          if (isErr(resMissing)) {
            expect(resMissing.error.details).toEqual({ field: 'allowedColumns', reason: 'invalid_type' });
          }

          const resEmpty = buildScopedWhere({ allowedColumns: [] });
          expect(isErr(resEmpty)).toBe(true);
          if (isErr(resEmpty)) {
            expect(resEmpty.error.details).toEqual({ field: 'allowedColumns', reason: 'empty_columns' });
          }
        });

        it('rejects tenantColumn not in allowedColumns', () => {
          const res = buildScopedWhere({
            allowedColumns: ['id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'tenantColumn', reason: 'column_not_allowed' });
          }
        });

        it('rejects missing deletedAtColumn', () => {
          const res = buildScopedWhere({
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
          });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details).toEqual({ field: 'deletedAtColumn', reason: 'required' });
          }
        });
      });
    });
  });
});
