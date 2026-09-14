import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildSoftDeleteQuery,
  type SoftDeleteSpec,
  type SoftDelete,
} from '../src/index.js';

describe('FND-DB-11 — Soft Delete Query Builder (buildSoftDeleteQuery)', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<SoftDelete, ValidationError>,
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
    expect([...result.value.parameterOrder]).toEqual([...expectedParameterOrder]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parameterOrder)).toBe(true);
  }

  function assertValidationError(
    result: Result<SoftDelete, ValidationError>,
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
      const keys = Object.keys(result.error.details);
      for (const key of keys) {
        expect(['field', 'reason']).toContain(key);
      }
      expect(result.error.details).not.toHaveProperty('column');
      expect(result.error.details).not.toHaveProperty('value');
    }
  }

  const untyped = (spec: unknown): Result<SoftDelete, ValidationError> =>
    buildSoftDeleteQuery(spec);

  // =========================================================================
  // Suite 1: Spec Object Validation
  // =========================================================================
  describe('Spec object validation', () => {
    const badSpecs = [
      null,
      undefined,
      123,
      'UPDATE users',
      true,
      false,
      [],
      [1, 2],
      Symbol('spec'),
    ];

    it('rejects non-object spec with invalid_type', () => {
      for (const bad of badSpecs) {
        assertValidationError(untyped(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });
  });

  // =========================================================================
  // Suite 2: Requirements 1, 2, 6, 7: Query generation & parameter ordering
  // =========================================================================
  describe('Requirements 1, 2, 6, 7: Query generation and parameter ordering', () => {
    it('builds minimal valid UPDATE with tenant condition and 1 whereEquals condition', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "users" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3',
        ['deleted_at', 'tenant_id', 'id'],
      );
    });

    it('builds UPDATE with tenant condition and 2 whereEquals conditions', () => {
      const spec: SoftDeleteSpec = {
        table: 'orders',
        allowedColumns: ['id', 'org_id', 'status', 'deleted_at'],
        tenantColumn: 'org_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id', 'status'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "orders" SET "deleted_at" = $1 WHERE "org_id" = $2 AND "id" = $3 AND "status" = $4',
        ['deleted_at', 'org_id', 'id', 'status'],
      );
    });

    it('builds UPDATE with tenant condition and 3 whereEquals conditions', () => {
      const spec: SoftDeleteSpec = {
        table: 'catalog',
        allowedColumns: ['id', 'tenant_id', 'category', 'sku', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id', 'category', 'sku'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "catalog" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3 AND "category" = $4 AND "sku" = $5',
        ['deleted_at', 'tenant_id', 'id', 'category', 'sku'],
      );
    });

    it('preserves exact whereEquals order in both SQL WHERE clause and parameterOrder', () => {
      const spec: SoftDeleteSpec = {
        table: 'items',
        allowedColumns: ['company_id', 'sku', 'batch', 'archived_at'],
        tenantColumn: 'company_id',
        deletedAtColumn: 'archived_at',
        whereEquals: ['batch', 'sku'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "items" SET "archived_at" = $1 WHERE "company_id" = $2 AND "batch" = $3 AND "sku" = $4',
        ['archived_at', 'company_id', 'batch', 'sku'],
      );
    });

    it('supports custom deletedAtColumn and tenantColumn identifiers', () => {
      const spec: SoftDeleteSpec = {
        table: 'documents',
        allowedColumns: ['doc_id', 'workspace_id', 'purged_at'],
        tenantColumn: 'workspace_id',
        deletedAtColumn: 'purged_at',
        whereEquals: ['doc_id'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "documents" SET "purged_at" = $1 WHERE "workspace_id" = $2 AND "doc_id" = $3',
        ['purged_at', 'workspace_id', 'doc_id'],
      );
    });

    it('supports schema-qualified table name', () => {
      const spec: SoftDeleteSpec = {
        table: 'public.users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "public"."users" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3',
        ['deleted_at', 'tenant_id', 'id'],
      );
    });

    it('supports RETURNING clause with single column', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
        returning: ['id'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "users" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3 RETURNING "id"',
        ['deleted_at', 'tenant_id', 'id'],
      );
    });

    it('supports RETURNING clause with multiple columns', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
        returning: ['id', 'deleted_at'],
      };
      assertOk(
        buildSoftDeleteQuery(spec),
        'UPDATE "users" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3 RETURNING "id", "deleted_at"',
        ['deleted_at', 'tenant_id', 'id'],
      );
    });
  });

  // =========================================================================
  // Suite 3: SQL Structure Invariants (Requirements 2, 7)
  // =========================================================================
  describe('Requirements 2, 7: SQL structure and security invariants', () => {
    const validSpecs: SoftDeleteSpec[] = [
      {
        table: 'records',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      },
      {
        table: 'billing.invoices',
        allowedColumns: ['id', 'org_id', 'status', 'removed_at'],
        tenantColumn: 'org_id',
        deletedAtColumn: 'removed_at',
        whereEquals: ['id', 'status'],
        returning: ['id'],
      },
    ];

    it('generates UPDATE and NEVER DELETE or DELETE FROM in SQL', () => {
      for (const spec of validSpecs) {
        const res = buildSoftDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql.startsWith('UPDATE ')).toBe(true);
          expect(res.value.sql).not.toMatch(/\bDELETE\b/i);
          expect(res.value.sql).not.toMatch(/\bDELETE\s+FROM\b/i);
        }
      }
    });

    it('never embeds NOW(), CURRENT_TIMESTAMP, or Date.now() in SQL', () => {
      for (const spec of validSpecs) {
        const res = buildSoftDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toMatch(/\bNOW\(\)/i);
          expect(res.value.sql).not.toMatch(/\bCURRENT_TIMESTAMP\b/i);
          expect(res.value.sql).not.toMatch(/\bDate\.now\b/i);
        }
      }
    });

    it('always puts tenantColumn condition immediately after WHERE as first condition', () => {
      for (const spec of validSpecs) {
        const res = buildSoftDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const tenantRegex = new RegExp(`WHERE\\s+"${spec.tenantColumn}"\\s*=\\s*\\$2`);
          expect(res.value.sql).toMatch(tenantRegex);
        }
      }
    });

    it('always places deletedAtColumn in SET clause parameterized by $1', () => {
      for (const spec of validSpecs) {
        const res = buildSoftDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const setRegex = new RegExp(`SET\\s+"${spec.deletedAtColumn}"\\s*=\\s*\\$1`);
          expect(res.value.sql).toMatch(setRegex);
        }
      }
    });

    it('ensures parameterOrder strictly starts with deletedAtColumn then tenantColumn then whereEquals', () => {
      for (const spec of validSpecs) {
        const res = buildSoftDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.parameterOrder[0]).toBe(spec.deletedAtColumn);
          expect(res.value.parameterOrder[1]).toBe(spec.tenantColumn);
          expect(res.value.parameterOrder.slice(2)).toEqual([...spec.whereEquals]);
        }
      }
    });
  });

  // =========================================================================
  // Suite 4: tenantColumn Validation (Requirement 3)
  // =========================================================================
  describe('Requirement 3: tenantColumn validation', () => {
    const invalidTenantColumns = [
      undefined,
      null,
      123,
      true,
      false,
      '',
      '   ',
      ' tenant_id',
      'tenant_id ',
      ['tenant_id'],
      { name: 'tenant_id' },
    ];

    it('rejects invalid or missing tenantColumn with required error', () => {
      for (const bad of invalidTenantColumns) {
        const spec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: bad,
          deletedAtColumn: 'deleted_at',
          whereEquals: ['id'],
        };
        assertValidationError(untyped(spec), {
          field: 'tenantColumn',
          reason: 'required',
        });
      }
    });

    it('rejects missing tenantColumn property with required error', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertValidationError(untyped(spec), {
        field: 'tenantColumn',
        reason: 'required',
      });
    });

    it('rejects tenantColumn not in allowedColumns with column_not_allowed error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: ['tenantColumn', 'column'],
        reason: ['column_not_allowed', 'field_not_allowed'],
      });
    });
  });

  // =========================================================================
  // Suite 5: deletedAtColumn Validation (Requirement 3)
  // =========================================================================
  describe('Requirement 3: deletedAtColumn validation', () => {
    const invalidDeletedAtColumns = [
      undefined,
      null,
      123,
      true,
      false,
      '',
      '   ',
      ' deleted_at',
      'deleted_at ',
      ['deleted_at'],
      { name: 'deleted_at' },
    ];

    it('rejects invalid or missing deletedAtColumn with required error', () => {
      for (const bad of invalidDeletedAtColumns) {
        const spec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: bad,
          whereEquals: ['id'],
        };
        assertValidationError(untyped(spec), {
          field: 'deletedAtColumn',
          reason: 'required',
        });
      }
    });

    it('rejects missing deletedAtColumn property with required error', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertValidationError(untyped(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('rejects deletedAtColumn not in allowedColumns with column_not_allowed error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: ['deletedAtColumn', 'column'],
        reason: ['column_not_allowed', 'field_not_allowed'],
      });
    });
  });

  // =========================================================================
  // Suite 6: whereEquals Validation (Requirements 4, 5)
  // =========================================================================
  describe('Requirements 4, 5: whereEquals validation', () => {
    it('rejects missing whereEquals property with required error', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(untyped(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects whereEquals as null, undefined, or non-array with required error', () => {
      const badValues = [null, undefined, 123, 'id', true, false, { id: 1 }];
      for (const bad of badValues) {
        const spec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: bad,
        };
        assertValidationError(untyped(spec), {
          field: 'whereEquals',
          reason: 'required',
        });
      }
    });

    it('rejects empty whereEquals array with required error (prevents tenant-wide soft delete)', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: [],
      };
      assertValidationError(untyped(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects whereEquals containing deletedAtColumn with deleted_at_in_where error (sole condition)', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['deleted_at'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('rejects whereEquals containing deletedAtColumn with deleted_at_in_where error (multiple conditions)', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id', 'deleted_at'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('rejects whereEquals containing custom deletedAtColumn with deleted_at_in_where error', () => {
      const spec: SoftDeleteSpec = {
        table: 'items',
        allowedColumns: ['id', 'tenant_id', 'archived_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'archived_at',
        whereEquals: ['archived_at'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('rejects whereEquals containing tenantColumn with tenant_column_duplicated error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['tenant_id'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: ['whereEquals', 'tenantColumn'],
        reason: 'tenant_column_duplicated',
      });
    });

    it('rejects whereEquals containing tenantColumn among other columns with tenant_column_duplicated error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id', 'tenant_id'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        field: ['whereEquals', 'tenantColumn'],
        reason: 'tenant_column_duplicated',
      });
    });

    it('rejects whereEquals column not in allowedColumns with column_not_allowed error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['unknown_column'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        reason: ['field_not_allowed', 'column_not_allowed'],
      });
    });

    it('rejects duplicate columns in whereEquals with duplicate_column error', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id', 'id'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        reason: 'duplicate_column',
      });
    });
  });

  // =========================================================================
  // Suite 7: Table Name and allowedColumns Validation
  // =========================================================================
  describe('Table name and allowedColumns validation', () => {
    it('rejects empty or whitespace table name', () => {
      const spec = {
        table: '',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertValidationError(untyped(spec), {
        reason: ['empty_part', 'required', 'invalid_name'],
      });
    });

    it('rejects null byte in table name', () => {
      const spec = {
        table: 'users\0',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      };
      assertValidationError(untyped(spec), {
        reason: ['invalid_char', 'invalid_name'],
      });
    });

  });

  // =========================================================================
  // Suite 8: RETURNING Clause Validation
  // =========================================================================
  describe('RETURNING clause validation', () => {
    it('rejects empty returning array with empty_returning or empty_columns', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
        returning: [],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        reason: ['empty_columns', 'empty_returning'],
      });
    });

    it('rejects returning column not in allowedColumns', () => {
      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
        returning: ['secret_token'],
      };
      assertValidationError(buildSoftDeleteQuery(spec), {
        reason: ['field_not_allowed', 'column_not_allowed'],
      });
    });
  });

  // =========================================================================
  // Suite 9: Requirement 8: Error Payload Purity
  // =========================================================================
  describe('Requirement 8: Error payload purity (strictly field and reason)', () => {
    it('contains strictly field and reason for deleted_at_in_where error', () => {
      const res = buildSoftDeleteQuery({
        table: 'users',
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

    it('contains strictly field and reason for whereEquals required error', () => {
      const res = buildSoftDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: [],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason for tenant_column_duplicated error', () => {
      const res = buildSoftDeleteQuery({
        table: 'users',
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

    it('never leaks column names or values in error details', () => {
      const res = buildSoftDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['nonexistent_secret_key'],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(res.error.details).not.toHaveProperty('column');
        expect(res.error.details).not.toHaveProperty('value');
      }
    });
  });

  // =========================================================================
  // Suite 10: Requirement 9: Immutability, Freezing and No Throws
  // =========================================================================
  describe('Requirement 9: Immutability, freezing and no throws', () => {
    it('freezes the returned SoftDelete object and parameterOrder array', () => {
      const res = buildSoftDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['id'],
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('does not mutate input spec or arrays', () => {
      const allowedColumns = ['id', 'tenant_id', 'deleted_at', 'status'];
      const whereEquals = ['id', 'status'];
      const returning = ['id'];

      const spec: SoftDeleteSpec = {
        table: 'users',
        allowedColumns,
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals,
        returning,
      };

      const allowedSnapshot = [...allowedColumns];
      const whereSnapshot = [...whereEquals];
      const returningSnapshot = [...returning];

      const res = buildSoftDeleteQuery(spec);
      expect(isOk(res)).toBe(true);

      expect(allowedColumns).toEqual(allowedSnapshot);
      expect(whereEquals).toEqual(whereSnapshot);
      expect(returning).toEqual(returningSnapshot);
    });

    it('does not throw when spec getters throw, returns Result', () => {
      const throwingSpec = {
        get table(): string {
          throw new Error('unexpected error in getter');
        },
      };
      expect(() => untyped(throwingSpec)).not.toThrow();
    });
  });
});
