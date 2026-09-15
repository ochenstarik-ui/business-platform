import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildScopedUpdateQuery,
  buildScopedDeleteQuery,
  buildScopedInsertQuery,
  buildScopedUpsertQuery,
  type ScopedUpdateSpec,
  type ScopedDeleteSpec,
  type ScopedInsertSpec,
  type ScopedUpsertSpec,
  type ScopedWrite,
} from '../src/index.js';

describe('FND-DB-10, FND-DB-18 & FND-DB-19 — Scoped Write Queries', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<ScopedWrite, ValidationError>,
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
    result: Result<ScopedWrite, ValidationError>,
    expected: { field: string; reason: string },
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
    expect(field).toBe(expected.field);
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

  const untypedUpdate = (spec: unknown): Result<ScopedWrite, ValidationError> =>
    buildScopedUpdateQuery(spec);

  const untypedDelete = (spec: unknown): Result<ScopedWrite, ValidationError> =>
    buildScopedDeleteQuery(spec);

  const untypedInsert = (spec: unknown): Result<ScopedWrite, ValidationError> =>
    buildScopedInsertQuery(spec);

  const untypedUpsert = (spec: unknown): Result<ScopedWrite, ValidationError> =>
    buildScopedUpsertQuery(spec);

  // =========================================================================
  // Spec Object Validation (Requirement 8 & general validation)
  // =========================================================================
  describe('Spec object validation for both functions', () => {
    const badSpecs = [null, undefined, 123, 'UPDATE users', true, false, [], [1, 2], Symbol('spec')];

    it('buildScopedUpdateQuery rejects non-object spec with invalid_type', () => {
      for (const bad of badSpecs) {
        assertValidationError(untypedUpdate(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });

    it('buildScopedDeleteQuery rejects non-object spec with invalid_type', () => {
      for (const bad of badSpecs) {
        assertValidationError(untypedDelete(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });
  });

  // =========================================================================
  // Requirement 1, 3, 6: buildScopedUpdateQuery SQL & Parameter Ordering
  // =========================================================================
  describe('Requirement 1, 3, 6: buildScopedUpdateQuery query generation and parameter ordering', () => {
    it('builds UPDATE with 1 SET column and only tenant condition (SET $1, WHERE tenant $2)', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "users" SET "name" = $1 WHERE "tenant_id" = $2',
        ['name', 'tenant_id'],
      );
    });

    it('builds UPDATE with 2 SET columns and only tenant condition (SET $1, $2, WHERE tenant $3)', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name', 'email'],
        allowedColumns: ['id', 'name', 'email', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "users" SET "name" = $1, "email" = $2 WHERE "tenant_id" = $3',
        ['name', 'email', 'tenant_id'],
      );
    });

    it('builds UPDATE with 1 SET column, tenant condition, and 1 whereEquals condition ($1, $2, $3)', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "users" SET "name" = $1 WHERE "tenant_id" = $2 AND "id" = $3',
        ['name', 'tenant_id', 'id'],
      );
    });

    it('builds UPDATE with 2 SET columns, tenant condition, and 2 whereEquals conditions ($1..$5)', () => {
      const spec: ScopedUpdateSpec = {
        table: 'orders',
        setColumns: ['status', 'notes'],
        allowedColumns: ['id', 'org_id', 'status', 'notes', 'user_id'],
        tenantColumn: 'org_id',
        whereEquals: ['id', 'user_id'],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "orders" SET "status" = $1, "notes" = $2 WHERE "org_id" = $3 AND "id" = $4 AND "user_id" = $5',
        ['status', 'notes', 'org_id', 'id', 'user_id'],
      );
    });

    it('preserves whereEquals order in both SQL WHERE and parameterOrder for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'items',
        setColumns: ['price'],
        allowedColumns: ['id', 'tenant_id', 'price', 'code', 'category'],
        tenantColumn: 'tenant_id',
        whereEquals: ['category', 'code'],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "items" SET "price" = $1 WHERE "tenant_id" = $2 AND "category" = $3 AND "code" = $4',
        ['price', 'tenant_id', 'category', 'code'],
      );
    });

    it('handles whereEquals as empty array equivalently to undefined for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: [],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "users" SET "name" = $1 WHERE "tenant_id" = $2',
        ['name', 'tenant_id'],
      );
    });

    it('supports schema-qualified table in UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'public.users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "public"."users" SET "name" = $1 WHERE "tenant_id" = $2 AND "id" = $3',
        ['name', 'tenant_id', 'id'],
      );
    });

    it('supports RETURNING clause in UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id', 'updated_at'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
        returning: ['id', 'updated_at'],
      };
      assertOk(
        buildScopedUpdateQuery(spec),
        'UPDATE "users" SET "name" = $1 WHERE "tenant_id" = $2 AND "id" = $3 RETURNING "id", "updated_at"',
        ['name', 'tenant_id', 'id'],
      );
    });
  });

  // =========================================================================
  // Requirement 1, 3, 4, 6: buildScopedDeleteQuery SQL & Parameter Ordering
  // =========================================================================
  describe('Requirement 1, 3, 4, 6: buildScopedDeleteQuery query generation and parameter ordering', () => {
    it('builds minimal valid DELETE with tenant condition ($1) and one whereEquals condition ($2)', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertOk(
        buildScopedDeleteQuery(spec),
        'DELETE FROM "users" WHERE "tenant_id" = $1 AND "id" = $2',
        ['tenant_id', 'id'],
      );
    });

    it('builds DELETE with tenant condition ($1) and multiple whereEquals conditions ($2, $3)', () => {
      const spec: ScopedDeleteSpec = {
        table: 'sessions',
        allowedColumns: ['tenant_id', 'user_id', 'session_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['user_id', 'session_id'],
      };
      assertOk(
        buildScopedDeleteQuery(spec),
        'DELETE FROM "sessions" WHERE "tenant_id" = $1 AND "user_id" = $2 AND "session_id" = $3',
        ['tenant_id', 'user_id', 'session_id'],
      );
    });

    it('preserves whereEquals order in both SQL WHERE and parameterOrder for DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'items',
        allowedColumns: ['org_id', 'sku', 'batch'],
        tenantColumn: 'org_id',
        whereEquals: ['batch', 'sku'],
      };
      assertOk(
        buildScopedDeleteQuery(spec),
        'DELETE FROM "items" WHERE "org_id" = $1 AND "batch" = $2 AND "sku" = $3',
        ['org_id', 'batch', 'sku'],
      );
    });

    it('supports schema-qualified table in DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'billing.invoices',
        allowedColumns: ['org_id', 'id'],
        tenantColumn: 'org_id',
        whereEquals: ['id'],
      };
      assertOk(
        buildScopedDeleteQuery(spec),
        'DELETE FROM "billing"."invoices" WHERE "org_id" = $1 AND "id" = $2',
        ['org_id', 'id'],
      );
    });

    it('supports RETURNING clause in DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
        returning: ['id'],
      };
      assertOk(
        buildScopedDeleteQuery(spec),
        'DELETE FROM "users" WHERE "tenant_id" = $1 AND "id" = $2 RETURNING "id"',
        ['tenant_id', 'id'],
      );
    });
  });

  // =========================================================================
  // Requirement 2: tenantColumn validation (both functions)
  // =========================================================================
  describe('Requirement 2: tenantColumn validation for buildScopedUpdateQuery & buildScopedDeleteQuery', () => {
    describe('tenantColumn missing, non-string, empty or whitespace', () => {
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
        ' tenant_id ',
        ['tenant_id'],
        { name: 'tenant_id' },
      ];

      it('buildScopedUpdateQuery rejects invalid tenantColumn with required', () => {
        for (const bad of invalidTenantColumns) {
          const spec = {
            table: 'users',
            setColumns: ['name'],
            allowedColumns: ['id', 'name', 'tenant_id'],
            tenantColumn: bad,
            whereEquals: ['id'],
          };
          assertValidationError(untypedUpdate(spec), {
            field: 'tenantColumn',
            reason: 'required',
          });
        }
      });

      it('buildScopedUpdateQuery rejects missing tenantColumn property with required', () => {
        const spec = {
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['id', 'name', 'tenant_id'],
          whereEquals: ['id'],
        };
        assertValidationError(untypedUpdate(spec), {
          field: 'tenantColumn',
          reason: 'required',
        });
      });

      it('buildScopedDeleteQuery rejects invalid tenantColumn with required', () => {
        for (const bad of invalidTenantColumns) {
          const spec = {
            table: 'users',
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: bad,
            whereEquals: ['id'],
          };
          assertValidationError(untypedDelete(spec), {
            field: 'tenantColumn',
            reason: 'required',
          });
        }
      });

      it('buildScopedDeleteQuery rejects missing tenantColumn property with required', () => {
        const spec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id'],
          whereEquals: ['id'],
        };
        assertValidationError(untypedDelete(spec), {
          field: 'tenantColumn',
          reason: 'required',
        });
      });
    });

    describe('tenantColumn not in allowedColumns (column_not_allowed)', () => {
      it('buildScopedUpdateQuery rejects tenantColumn not in allowedColumns', () => {
        const spec: ScopedUpdateSpec = {
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpdateQuery(spec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });

      it('buildScopedDeleteQuery rejects tenantColumn not in allowedColumns', () => {
        const spec: ScopedDeleteSpec = {
          table: 'users',
          allowedColumns: ['id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['id'],
        };
        assertValidationError(buildScopedDeleteQuery(spec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });

      it('is case-sensitive when checking tenantColumn in allowedColumns', () => {
        const updateSpec: ScopedUpdateSpec = {
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['id', 'name', 'TENANT_ID'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpdateQuery(updateSpec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });

        const deleteSpec: ScopedDeleteSpec = {
          table: 'users',
          allowedColumns: ['id', 'TENANT_ID'],
          tenantColumn: 'tenant_id',
          whereEquals: ['id'],
        };
        assertValidationError(buildScopedDeleteQuery(deleteSpec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });
    });

    describe('tenantColumn duplicated in whereEquals (tenant_column_duplicated)', () => {
      it('buildScopedUpdateQuery rejects when tenantColumn is in whereEquals alone', () => {
        const spec: ScopedUpdateSpec = {
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['id', 'name', 'tenant_id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['tenant_id'],
        };
        assertValidationError(buildScopedUpdateQuery(spec), {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        });
      });

      it('buildScopedUpdateQuery rejects when tenantColumn is in whereEquals among other columns', () => {
        const spec: ScopedUpdateSpec = {
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['id', 'name', 'tenant_id', 'status'],
          tenantColumn: 'tenant_id',
          whereEquals: ['id', 'tenant_id', 'status'],
        };
        assertValidationError(buildScopedUpdateQuery(spec), {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        });
      });

      it('buildScopedDeleteQuery rejects when tenantColumn is in whereEquals alone', () => {
        const spec: ScopedDeleteSpec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['tenant_id'],
        };
        assertValidationError(buildScopedDeleteQuery(spec), {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        });
      });

      it('buildScopedDeleteQuery rejects when tenantColumn is in whereEquals among other columns', () => {
        const spec: ScopedDeleteSpec = {
          table: 'users',
          allowedColumns: ['id', 'tenant_id', 'status'],
          tenantColumn: 'tenant_id',
          whereEquals: ['id', 'tenant_id'],
        };
        assertValidationError(buildScopedDeleteQuery(spec), {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        });
      });
    });
  });

  // =========================================================================
  // Requirement 4: whereEquals requirement for buildScopedDeleteQuery
  // =========================================================================
  describe('Requirement 4: whereEquals is mandatory and non-empty for buildScopedDeleteQuery', () => {
    it('rejects DELETE when whereEquals is missing from spec', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(untypedDelete(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects DELETE when whereEquals is undefined', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: undefined as unknown as readonly string[],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects DELETE when whereEquals is null', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: null,
      };
      assertValidationError(untypedDelete(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects DELETE when whereEquals is an empty array', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: [],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });

    it('rejects DELETE when whereEquals is not an array', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: 'id',
      };
      assertValidationError(untypedDelete(spec), {
        field: 'whereEquals',
        reason: 'required',
      });
    });
  });

  // =========================================================================
  // Requirement 5: setColumns validation for buildScopedUpdateQuery
  // =========================================================================
  describe('Requirement 5: setColumns validation and tenantColumn immutability', () => {
    it('rejects UPDATE when setColumns contains tenantColumn (tenant_column_immutable)', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['tenant_id'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'setColumns',
        reason: 'tenant_column_immutable',
      });
    });

    it('rejects UPDATE when setColumns contains tenantColumn along with other columns', () => {
      const spec1: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name', 'tenant_id'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec1), {
        field: 'setColumns',
        reason: 'tenant_column_immutable',
      });

      const spec2: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['tenant_id', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec2), {
        field: 'setColumns',
        reason: 'tenant_column_immutable',
      });
    });

    it('rejects UPDATE when setColumns is empty array', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: [],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'setColumns',
        reason: 'empty_columns',
      });
    });

    it('rejects UPDATE when setColumns is missing or not array', () => {
      const badSetColumns = [undefined, null, 123, 'name', true, false];
      for (const bad of badSetColumns) {
        const spec = {
          table: 'users',
          setColumns: bad,
          allowedColumns: ['id', 'name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(untypedUpdate(spec), {
          field: 'setColumns',
          reason: 'empty_columns',
        });
      }
    });

    it('rejects UPDATE when setColumns contains field not in allowedColumns', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['secret'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'setColumns',
        reason: 'column_not_allowed',
      });
    });

    it('rejects UPDATE when setColumns contains duplicate fields', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'setColumns',
        reason: 'duplicate_column',
      });
    });

    it('rejects UPDATE when setColumns contains invalid characters', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name\0'],
        allowedColumns: ['name\0', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'setColumns',
        reason: 'invalid_char',
      });
    });
  });

  // =========================================================================
  // Additional whereEquals & returning validation for both functions
  // =========================================================================
  describe('Additional whereEquals, returning, and table validations', () => {
    it('rejects whereEquals column not in allowedColumns for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['unknown_col'],
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'whereEquals',
        reason: 'column_not_allowed',
      });
    });

    it('rejects duplicate columns in whereEquals for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id', 'id'],
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'whereEquals',
        reason: 'duplicate_column',
      });
    });

    it('rejects whereEquals column not in allowedColumns for DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['unknown_col'],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'column_not_allowed',
      });
    });

    it('rejects duplicate columns in whereEquals for DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id', 'id'],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'duplicate_column',
      });
    });

    it('rejects returning column not in allowedColumns for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        returning: ['secret'],
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'returning',
        reason: 'column_not_allowed',
      });
    });

    it('rejects empty returning array for UPDATE', () => {
      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        returning: [],
      };
      assertValidationError(buildScopedUpdateQuery(spec), {
        field: 'returning',
        reason: 'empty_returning',
      });
    });

    it('rejects returning column not in allowedColumns for DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
        returning: ['secret'],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'returning',
        reason: 'column_not_allowed',
      });
    });

    it('rejects empty returning array for DELETE', () => {
      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
        returning: [],
      };
      assertValidationError(buildScopedDeleteQuery(spec), {
        field: 'returning',
        reason: 'empty_returning',
      });
    });

    it('rejects empty table name for UPDATE and DELETE', () => {
      const updateSpec = {
        table: '',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(untypedUpdate(updateSpec), {
        field: 'table',
        reason: 'empty_part',
      });

      const deleteSpec = {
        table: '',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertValidationError(untypedDelete(deleteSpec), {
        field: 'table',
        reason: 'empty_part',
      });
    });

    it('rejects null byte in table name for UPDATE and DELETE', () => {
      const updateSpec = {
        table: 'users\0',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertValidationError(untypedUpdate(updateSpec), {
        field: 'table',
        reason: 'invalid_char',
      });

      const deleteSpec = {
        table: 'users\0',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      };
      assertValidationError(untypedDelete(deleteSpec), {
        field: 'table',
        reason: 'invalid_char',
      });
    });
  });

  // =========================================================================
  // Requirement 7: Error payload purity
  // =========================================================================
  describe('Requirement 7: Error payload purity (strictly field and reason)', () => {
    it('contains strictly field and reason for tenant_column_immutable error in UPDATE', () => {
      const res = buildScopedUpdateQuery({
        table: 'users',
        setColumns: ['tenant_id'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason for whereEquals required error in DELETE', () => {
      const res = buildScopedDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: [],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('contains strictly field and reason for tenant_column_duplicated in DELETE', () => {
      const res = buildScopedDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['tenant_id'],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res) && res.error.details) {
        expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      }
    });
  });

  // =========================================================================
  // Requirement 8: Immutability, freezing and no throws
  // =========================================================================
  describe('Requirement 8: Immutability, freezing and no throws', () => {
    it('freezes the returned ScopedWrite object and parameterOrder in buildScopedUpdateQuery', () => {
      const res = buildScopedUpdateQuery({
        table: 'users',
        setColumns: ['name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('freezes the returned ScopedWrite object and parameterOrder in buildScopedDeleteQuery', () => {
      const res = buildScopedDeleteQuery({
        table: 'users',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('does not mutate input spec or arrays in buildScopedUpdateQuery', () => {
      const setColumns = ['name'];
      const allowedColumns = ['id', 'name', 'tenant_id', 'status'];
      const whereEquals = ['status'];
      const returning = ['id'];

      const spec: ScopedUpdateSpec = {
        table: 'users',
        setColumns,
        allowedColumns,
        tenantColumn: 'tenant_id',
        whereEquals,
        returning,
      };

      const setColumnsSnapshot = [...setColumns];
      const allowedSnapshot = [...allowedColumns];
      const whereSnapshot = [...whereEquals];
      const returningSnapshot = [...returning];

      const res = buildScopedUpdateQuery(spec);
      expect(isOk(res)).toBe(true);

      expect(setColumns).toEqual(setColumnsSnapshot);
      expect(allowedColumns).toEqual(allowedSnapshot);
      expect(whereEquals).toEqual(whereSnapshot);
      expect(returning).toEqual(returningSnapshot);
    });

    it('does not mutate input spec or arrays in buildScopedDeleteQuery', () => {
      const allowedColumns = ['id', 'tenant_id', 'status'];
      const whereEquals = ['status'];
      const returning = ['id'];

      const spec: ScopedDeleteSpec = {
        table: 'users',
        allowedColumns,
        tenantColumn: 'tenant_id',
        whereEquals,
        returning,
      };

      const allowedSnapshot = [...allowedColumns];
      const whereSnapshot = [...whereEquals];
      const returningSnapshot = [...returning];

      const res = buildScopedDeleteQuery(spec);
      expect(isOk(res)).toBe(true);

      expect(allowedColumns).toEqual(allowedSnapshot);
      expect(whereEquals).toEqual(whereSnapshot);
      expect(returning).toEqual(returningSnapshot);
    });

    it('does not throw on invalid objects or getters throwing in UPDATE', () => {
      const throwingUpdateSpec = {
        get table(): string {
          throw new Error('boom');
        },
        tenantColumn: 'tenant_id',
        allowedColumns: ['id', 'name', 'tenant_id'],
        setColumns: ['name'],
        whereEquals: ['id'],
      };
      expect(() => untypedUpdate(throwingUpdateSpec)).not.toThrow();
      assertValidationError(untypedUpdate(throwingUpdateSpec), {
        field: 'table',
        reason: 'invalid_type',
      });
    });

    it('does not throw on invalid objects or getters throwing in DELETE', () => {
      const throwingDeleteSpec = {
        get table(): string {
          throw new Error('boom');
        },
        tenantColumn: 'tenant_id',
        allowedColumns: ['id', 'tenant_id'],
        whereEquals: ['id'],
      };
      expect(() => untypedDelete(throwingDeleteSpec)).not.toThrow();
      assertValidationError(untypedDelete(throwingDeleteSpec), {
        field: 'table',
        reason: 'invalid_type',
      });
    });
  });

  // =========================================================================
  // Gate Invariant: No combination of inputs produces SQL missing tenant condition
  // =========================================================================
  describe('Gate Invariant: No combination of inputs produces SQL missing tenantColumn condition', () => {
    const testCasesUpdate: ScopedUpdateSpec[] = [
      {
        table: 'accounts',
        setColumns: ['balance'],
        allowedColumns: ['id', 'balance', 'org_id'],
        tenantColumn: 'org_id',
      },
      {
        table: 'accounts',
        setColumns: ['balance'],
        allowedColumns: ['id', 'balance', 'org_id'],
        tenantColumn: 'org_id',
        whereEquals: [],
      },
      {
        table: 'accounts',
        setColumns: ['balance'],
        allowedColumns: ['id', 'balance', 'org_id'],
        tenantColumn: 'org_id',
        whereEquals: ['id'],
      },
      {
        table: 'billing.payments',
        setColumns: ['status', 'amount'],
        allowedColumns: ['id', 'status', 'amount', 'tenant_uuid', 'user_id'],
        tenantColumn: 'tenant_uuid',
        whereEquals: ['id', 'user_id'],
        returning: ['id'],
      },
    ];

    it('verifies buildScopedUpdateQuery ALWAYS includes WHERE and tenantColumn condition', () => {
      for (const spec of testCasesUpdate) {
        const res = buildScopedUpdateQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toMatch(/WHERE/);
          const tenantConditionRegex = new RegExp(`"${spec.tenantColumn}"\\s*=\\s*\\$\\d+`);
          expect(res.value.sql).toMatch(tenantConditionRegex);
          expect(res.value.parameterOrder).toContain(spec.tenantColumn);
        }
      }
    });

    const testCasesDelete: ScopedDeleteSpec[] = [
      {
        table: 'orders',
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id'],
      },
      {
        table: 'orders',
        allowedColumns: ['id', 'tenant_id', 'status'],
        tenantColumn: 'tenant_id',
        whereEquals: ['id', 'status'],
      },
      {
        table: 'public.events',
        allowedColumns: ['id', 'org_uuid', 'event_type'],
        tenantColumn: 'org_uuid',
        whereEquals: ['event_type'],
        returning: ['id'],
      },
    ];

    it('verifies buildScopedDeleteQuery ALWAYS includes WHERE and tenantColumn condition', () => {
      for (const spec of testCasesDelete) {
        const res = buildScopedDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toMatch(/WHERE/);
          const tenantConditionRegex = new RegExp(`"${spec.tenantColumn}"\\s*=\\s*\\$\\d+`);
          expect(res.value.sql).toMatch(tenantConditionRegex);
          expect(res.value.parameterOrder).toContain(spec.tenantColumn);
        }
      }
    });
  });

  // =========================================================================
  // FND-DB-18 — buildScopedInsertQuery
  // =========================================================================
  describe('FND-DB-18 — Scoped Insert Query (buildScopedInsertQuery)', () => {
    describe('Spec object validation', () => {
      const badSpecs = [null, undefined, 123, 'INSERT users', true, false, [], [1, 2], Symbol('spec')];

      it('buildScopedInsertQuery rejects non-object spec with invalid_type', () => {
        for (const bad of badSpecs) {
          assertValidationError(untypedInsert(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('Requirement 1: SQL generation and parameter ordering (tenantColumn first)', () => {
      it('builds minimal INSERT with tenantColumn and 1 payload column (tenantColumn first)', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertOk(
          buildScopedInsertQuery(spec),
          'INSERT INTO "users" ("tenant_id", "name") VALUES ($1, $2)',
          ['tenant_id', 'name'],
        );
      });

      it('builds INSERT with multiple payload columns preserving order (tenantColumn first)', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name', 'email', 'status'],
          allowedColumns: ['id', 'name', 'email', 'status', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertOk(
          buildScopedInsertQuery(spec),
          'INSERT INTO "users" ("tenant_id", "name", "email", "status") VALUES ($1, $2, $3, $4)',
          ['tenant_id', 'name', 'email', 'status'],
        );
      });

      it('builds INSERT with RETURNING clause', () => {
        const spec: ScopedInsertSpec = {
          table: 'orders',
          columns: ['amount', 'currency'],
          allowedColumns: ['id', 'amount', 'currency', 'tenant_id', 'created_at'],
          tenantColumn: 'tenant_id',
          returning: ['id', 'created_at'],
        };
        assertOk(
          buildScopedInsertQuery(spec),
          'INSERT INTO "orders" ("tenant_id", "amount", "currency") VALUES ($1, $2, $3) RETURNING "id", "created_at"',
          ['tenant_id', 'amount', 'currency'],
        );
      });

      it('builds INSERT without returning clause when returning is undefined', () => {
        const spec: ScopedInsertSpec = {
          table: 'items',
          columns: ['title'],
          allowedColumns: ['title', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        const res = buildScopedInsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "items" ("tenant_id", "title") VALUES ($1, $2)',
          ['tenant_id', 'title'],
        );
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('RETURNING');
        }
      });

      it('supports schema-qualified table in INSERT', () => {
        const spec: ScopedInsertSpec = {
          table: 'public.accounts',
          columns: ['account_number'],
          allowedColumns: ['account_number', 'org_id'],
          tenantColumn: 'org_id',
        };
        assertOk(
          buildScopedInsertQuery(spec),
          'INSERT INTO "public"."accounts" ("org_id", "account_number") VALUES ($1, $2)',
          ['org_id', 'account_number'],
        );
      });
    });

    describe('Requirement 2: tenantColumn in columns rejection (tenant_column_duplicated)', () => {
      it('rejects when tenantColumn is the only column in columns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['tenant_id'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'tenant_column_duplicated',
        });
      });

      it('rejects when tenantColumn is among other columns in columns (at start)', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['tenant_id', 'name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'tenant_column_duplicated',
        });
      });

      it('rejects when tenantColumn is among other columns in columns (in middle or end)', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name', 'tenant_id', 'email'],
          allowedColumns: ['name', 'tenant_id', 'email'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'tenant_column_duplicated',
        });
      });
    });

    describe('Requirement 3: tenantColumn absent from allowedColumns (column_not_allowed)', () => {
      it('rejects when tenantColumn is not present in allowedColumns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });

      it('is case-sensitive when checking tenantColumn in allowedColumns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'TENANT_ID'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });
    });

    describe('Requirement 4: tenantColumn required / string validation', () => {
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
        ' tenant_id ',
        ['tenant_id'],
        { name: 'tenant_id' },
      ];

      it('rejects invalid or blank tenantColumn with required', () => {
        for (const bad of invalidTenantColumns) {
          const spec = {
            table: 'users',
            columns: ['name'],
            allowedColumns: ['id', 'name', 'tenant_id'],
            tenantColumn: bad,
          };
          assertValidationError(untypedInsert(spec), {
            field: 'tenantColumn',
            reason: 'required',
          });
        }
      });

      it('rejects spec object missing tenantColumn property with required', () => {
        const spec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['id', 'name', 'tenant_id'],
        };
        assertValidationError(untypedInsert(spec), {
          field: 'tenantColumn',
          reason: 'required',
        });
      });
    });

    describe('Requirement 5: empty columns and empty returning validation', () => {
      it('rejects empty columns array with empty_columns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: [],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'empty_columns',
        });
      });

      it('rejects missing or non-array columns with empty_columns or required/invalid_type', () => {
        const badColumns = [undefined, null, 123, 'name', true, false, {}];
        for (const bad of badColumns) {
          const spec = {
            table: 'users',
            columns: bad,
            allowedColumns: ['name', 'tenant_id'],
            tenantColumn: 'tenant_id',
          };
          assertValidationError(untypedInsert(spec), {
            field: 'columns',
            reason: 'empty_columns',
          });
        }
      });

      it('rejects empty returning array with empty_returning', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
          returning: [],
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'returning',
          reason: 'empty_returning',
        });
      });
    });

    describe('Requirement 6: Delegated validations from buildInsertQuery', () => {
      it('rejects column in columns not in allowedColumns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['secret'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'column_not_allowed',
        });
      });

      it('rejects duplicate column in columns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name', 'name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'duplicate_column',
        });
      });

      it('rejects returning column not in allowedColumns', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
          returning: ['unknown_col'],
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'returning',
          reason: 'column_not_allowed',
        });
      });

      it('rejects duplicate column in returning', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
          returning: ['name', 'name'],
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'returning',
          reason: 'duplicate_column',
        });
      });

      it('rejects empty table name', () => {
        const spec = {
          table: '',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(untypedInsert(spec), {
          field: 'table',
          reason: 'empty_part',
        });
      });

      it('rejects null byte in table name', () => {
        const spec = {
          table: 'users\0',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(untypedInsert(spec), {
          field: 'table',
          reason: 'invalid_char',
        });
      });

      it('rejects invalid characters in column names', () => {
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns: ['name\0'],
          allowedColumns: ['name\0', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedInsertQuery(spec), {
          field: 'columns',
          reason: 'invalid_char',
        });
      });
    });

    describe('Requirement 7: Freezing, immutability, and error purity', () => {
      it('freezes the returned ScopedWrite object and parameterOrder', () => {
        const res = buildScopedInsertQuery({
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name', 'tenant_id'],
          tenantColumn: 'tenant_id',
        });
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
        }
      });

      it('does not mutate input spec or arrays', () => {
        const columns = ['name', 'email'];
        const allowedColumns = ['name', 'email', 'tenant_id', 'id'];
        const returning = ['id'];
        const spec: ScopedInsertSpec = {
          table: 'users',
          columns,
          allowedColumns,
          tenantColumn: 'tenant_id',
          returning,
        };

        const columnsSnapshot = [...columns];
        const allowedSnapshot = [...allowedColumns];
        const returningSnapshot = [...returning];

        const res = buildScopedInsertQuery(spec);
        expect(isOk(res)).toBe(true);

        expect(columns).toEqual(columnsSnapshot);
        expect(allowedColumns).toEqual(allowedSnapshot);
        expect(returning).toEqual(returningSnapshot);
      });

      it('does not throw on invalid objects or throwing getters', () => {
        const throwingSpec = {
          get table(): string {
            throw new Error('boom');
          },
          tenantColumn: 'tenant_id',
          allowedColumns: ['tenant_id', 'name'],
          columns: ['name'],
        };
        expect(() => untypedInsert(throwingSpec)).not.toThrow();
        assertValidationError(untypedInsert(throwingSpec), {
          field: 'table',
          reason: 'invalid_type',
        });
      });

      it('contains strictly field and reason in error details', () => {
        const res = buildScopedInsertQuery({
          table: 'users',
          columns: ['tenant_id'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res) && res.error.details) {
          expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
        }
      });
    });

    describe('Gate Invariant: buildScopedInsertQuery ALWAYS includes tenantColumn first in columns and parameterOrder', () => {
      const testCases: ScopedInsertSpec[] = [
        {
          table: 'accounts',
          columns: ['balance'],
          allowedColumns: ['balance', 'org_id'],
          tenantColumn: 'org_id',
        },
        {
          table: 'billing.payments',
          columns: ['amount', 'currency'],
          allowedColumns: ['amount', 'currency', 'tenant_uuid', 'id'],
          tenantColumn: 'tenant_uuid',
          returning: ['id'],
        },
      ];

      it('verifies tenantColumn is first column in INSERT and first parameter', () => {
        for (const spec of testCases) {
          const res = buildScopedInsertQuery(spec);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.parameterOrder[0]).toBe(spec.tenantColumn);
            const tableName = spec.table.split('.').pop();
            const expectedStartRegex = new RegExp(`INSERT INTO (?:".+"\\.)?"${tableName}" \\("${spec.tenantColumn}"`);
            expect(res.value.sql).toMatch(expectedStartRegex);
          }
        }
      });
    });
  });

  // =========================================================================
  // FND-DB-19: buildScopedUpsertQuery
  // =========================================================================
  describe('FND-DB-19: buildScopedUpsertQuery', () => {
    const validBaseSpec: ScopedUpsertSpec = {
      table: 'users',
      columns: ['name', 'email'],
      conflictColumns: ['tenant_id', 'email'],
      updateColumns: ['name'],
      allowedColumns: ['tenant_id', 'name', 'email', 'id', 'created_at'],
      tenantColumn: 'tenant_id',
    };

    // -----------------------------------------------------------------------
    // Spec object validation
    // -----------------------------------------------------------------------
    describe('Spec object validation', () => {
      const badSpecs = [null, undefined, 123, 'INSERT INTO users', true, false, [], [1, 2], Symbol('spec')];

      it('rejects non-object spec with invalid_type', () => {
        for (const bad of badSpecs) {
          assertValidationError(untypedUpsert(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });
    });

    // -----------------------------------------------------------------------
    // Rule 3: conflictColumns MUST contain tenantColumn (Heart of FND-DB-19)
    // -----------------------------------------------------------------------
    describe('Heart of task: conflictColumns MUST contain tenantColumn', () => {
      it('rejects when conflictColumns does not include tenantColumn with literal field and reason', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email'],
          conflictColumns: ['email'], // missing tenant_id!
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name', 'email'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertValidationError(res, {
          field: 'conflictColumns',
          reason: 'tenant_column_required',
        });
      });

      it('rejects when conflictColumns has other columns but lacks tenantColumn', () => {
        const testCases = [
          ['external_id'],
          ['id'],
          ['email', 'name'],
        ];

        for (const conflictCols of testCases) {
          const spec: ScopedUpsertSpec = {
            table: 'accounts',
            columns: ['name'],
            conflictColumns: conflictCols,
            updateColumns: ['name'],
            allowedColumns: ['org_id', 'name', 'external_id', 'id', 'email'],
            tenantColumn: 'org_id',
          };
          assertValidationError(buildScopedUpsertQuery(spec), {
            field: 'conflictColumns',
            reason: 'tenant_column_required',
          });
        }
      });

      it('accepts when conflictColumns contains tenantColumn anywhere in the list', () => {
        const spec1: ScopedUpsertSpec = {
          ...validBaseSpec,
          conflictColumns: ['tenant_id', 'email'],
        };
        expect(isOk(buildScopedUpsertQuery(spec1))).toBe(true);

        const spec2: ScopedUpsertSpec = {
          ...validBaseSpec,
          conflictColumns: ['email', 'tenant_id'],
        };
        expect(isOk(buildScopedUpsertQuery(spec2))).toBe(true);

        const spec3: ScopedUpsertSpec = {
          ...validBaseSpec,
          conflictColumns: ['tenant_id'],
        };
        expect(isOk(buildScopedUpsertQuery(spec3))).toBe(true);
      });
    });

    // -----------------------------------------------------------------------
    // Rule 1: parameterOrder and column order in SQL
    // -----------------------------------------------------------------------
    describe('Rule 1: parameterOrder has tenantColumn first and matches SQL column order', () => {
      it('places tenantColumn first in parameterOrder and in INSERT columns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email'],
          conflictColumns: ['tenant_id', 'email'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name', 'email'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name", "email") VALUES ($1, $2, $3) ON CONFLICT ("tenant_id", "email") DO UPDATE SET "name" = EXCLUDED."name"',
          ['tenant_id', 'name', 'email'],
        );
      });

      it('preserves order of remaining columns after tenantColumn', () => {
        const spec: ScopedUpsertSpec = {
          table: 'metrics',
          columns: ['val_c', 'val_a', 'val_b'],
          conflictColumns: ['tenant_id', 'metric_name'],
          updateColumns: ['val_c', 'val_a', 'val_b'],
          allowedColumns: ['tenant_id', 'metric_name', 'val_c', 'val_a', 'val_b'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "metrics" ("tenant_id", "val_c", "val_a", "val_b") VALUES ($1, $2, $3, $4) ON CONFLICT ("tenant_id", "metric_name") DO UPDATE SET "val_c" = EXCLUDED."val_c", "val_a" = EXCLUDED."val_a", "val_b" = EXCLUDED."val_b"',
          ['tenant_id', 'val_c', 'val_a', 'val_b'],
        );
      });
    });

    // -----------------------------------------------------------------------
    // DO NOTHING vs DO UPDATE
    // -----------------------------------------------------------------------
    describe('DO NOTHING when updateColumns is empty vs DO UPDATE when non-empty', () => {
      it('generates DO NOTHING when updateColumns is empty array []', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email'],
          conflictColumns: ['tenant_id', 'email'],
          updateColumns: [],
          allowedColumns: ['tenant_id', 'name', 'email'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name", "email") VALUES ($1, $2, $3) ON CONFLICT ("tenant_id", "email") DO NOTHING',
          ['tenant_id', 'name', 'email'],
        );
      });

      it('generates DO UPDATE SET when updateColumns is non-empty', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email'],
          conflictColumns: ['tenant_id', 'email'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name', 'email'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name", "email") VALUES ($1, $2, $3) ON CONFLICT ("tenant_id", "email") DO UPDATE SET "name" = EXCLUDED."name"',
          ['tenant_id', 'name', 'email'],
        );
      });

      it('verifies DO NOTHING and DO UPDATE produce two strictly different queries', () => {
        const doNothingSpec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email'],
          conflictColumns: ['tenant_id', 'email'],
          updateColumns: [],
          allowedColumns: ['tenant_id', 'name', 'email'],
          tenantColumn: 'tenant_id',
        };

        const doUpdateSpec: ScopedUpsertSpec = {
          ...doNothingSpec,
          updateColumns: ['name'],
        };

        const nothingRes = buildScopedUpsertQuery(doNothingSpec);
        const updateRes = buildScopedUpsertQuery(doUpdateSpec);

        expect(isOk(nothingRes)).toBe(true);
        expect(isOk(updateRes)).toBe(true);
        if (isOk(nothingRes) && isOk(updateRes)) {
          expect(nothingRes.value.sql).not.toBe(updateRes.value.sql);
          expect(nothingRes.value.sql).toContain('DO NOTHING');
          expect(updateRes.value.sql).toContain('DO UPDATE SET');
        }
      });

      it('preserves order of updateColumns in DO UPDATE SET clause', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'email', 'status'],
          conflictColumns: ['tenant_id', 'email'],
          updateColumns: ['status', 'name'],
          allowedColumns: ['tenant_id', 'name', 'email', 'status'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name", "email", "status") VALUES ($1, $2, $3, $4) ON CONFLICT ("tenant_id", "email") DO UPDATE SET "status" = EXCLUDED."status", "name" = EXCLUDED."name"',
          ['tenant_id', 'name', 'email', 'status'],
        );
      });
    });

    // -----------------------------------------------------------------------
    // Rule 4: updateColumns containing tenantColumn is rejected
    // -----------------------------------------------------------------------
    describe('Rule 4: updateColumns cannot mutate tenantColumn', () => {
      it('rejects updateColumns containing tenantColumn with tenant_column_immutable', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'name'],
          updateColumns: ['tenant_id'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertValidationError(res, {
          field: 'updateColumns',
          reason: 'tenant_column_immutable',
        });
      });

      it('rejects updateColumns containing tenantColumn alongside other columns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'name'],
          updateColumns: ['name', 'tenant_id'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertValidationError(res, {
          field: 'updateColumns',
          reason: 'tenant_column_immutable',
        });
      });
    });

    // -----------------------------------------------------------------------
    // Rule 2: tenantColumn in columns is rejected
    // -----------------------------------------------------------------------
    describe('Rule 2: tenantColumn duplicated in columns', () => {
      it('rejects when columns contains tenantColumn with tenant_column_duplicated', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['tenant_id', 'name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertValidationError(res, {
          field: 'columns',
          reason: 'tenant_column_duplicated',
        });
      });
    });

    // -----------------------------------------------------------------------
    // Rule 5: tenantColumn validation
    // -----------------------------------------------------------------------
    describe('Rule 5: tenantColumn validation', () => {
      it('rejects missing or non-string tenantColumn with required', () => {
        const badTenants = [undefined, null, 123, '', '   ', ' tenant_id', 'tenant_id ', '  tenant_id  '];
        for (const tenant of badTenants) {
          const spec = {
            ...validBaseSpec,
            tenantColumn: tenant,
          };
          assertValidationError(untypedUpsert(spec), {
            field: 'tenantColumn',
            reason: 'required',
          });
        }
      });

      it('rejects tenantColumn not in allowedColumns with column_not_allowed', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['name'], // tenant_id is NOT allowed
          tenantColumn: 'tenant_id',
        };

        const res = buildScopedUpsertQuery(spec);
        assertValidationError(res, {
          field: 'tenantColumn',
          reason: 'column_not_allowed',
        });
      });
    });

    // -----------------------------------------------------------------------
    // Rule 6: Itemized empty checks
    // -----------------------------------------------------------------------
    describe('Rule 6: itemized empty checks', () => {
      it('rejects empty columns with { field: "columns", reason: "empty_columns" }', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: [],
          conflictColumns: ['tenant_id'],
          updateColumns: [],
          allowedColumns: ['tenant_id'],
          tenantColumn: 'tenant_id',
        };

        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'columns',
          reason: 'empty_columns',
        });
      });

      it('rejects empty conflictColumns with { field: "conflictColumns", reason: "empty_columns" }', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: [],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };

        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'empty_columns',
        });
      });

      it('rejects empty returning with { field: "returning", reason: "empty_returning" }', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: [],
        };

        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'returning',
          reason: 'empty_returning',
        });
      });
    });

    // -----------------------------------------------------------------------
    // Returning clause & Schema qualification
    // -----------------------------------------------------------------------
    describe('Returning clause and schema qualification', () => {
      it('supports single column returning', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'name'],
          updateColumns: [],
          allowedColumns: ['tenant_id', 'name', 'id'],
          tenantColumn: 'tenant_id',
          returning: ['id'],
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name") VALUES ($1, $2) ON CONFLICT ("tenant_id", "name") DO NOTHING RETURNING "id"',
          ['tenant_id', 'name'],
        );
      });

      it('supports multiple columns returning', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'name'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name', 'id', 'updated_at'],
          tenantColumn: 'tenant_id',
          returning: ['id', 'updated_at'],
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "users" ("tenant_id", "name") VALUES ($1, $2) ON CONFLICT ("tenant_id", "name") DO UPDATE SET "name" = EXCLUDED."name" RETURNING "id", "updated_at"',
          ['tenant_id', 'name'],
        );
      });

      it('supports schema-qualified table name', () => {
        const spec: ScopedUpsertSpec = {
          table: 'billing.subscriptions',
          columns: ['plan_id', 'status'],
          conflictColumns: ['tenant_id', 'plan_id'],
          updateColumns: ['status'],
          allowedColumns: ['tenant_id', 'plan_id', 'status', 'id'],
          tenantColumn: 'tenant_id',
          returning: ['id'],
        };

        const res = buildScopedUpsertQuery(spec);
        assertOk(
          res,
          'INSERT INTO "billing"."subscriptions" ("tenant_id", "plan_id", "status") VALUES ($1, $2, $3) ON CONFLICT ("tenant_id", "plan_id") DO UPDATE SET "status" = EXCLUDED."status" RETURNING "id"',
          ['tenant_id', 'plan_id', 'status'],
        );
      });
    });

    // -----------------------------------------------------------------------
    // AllowedColumns and Duplicates Rejections (Rule 7 delegation to buildUpsertQuery)
    // -----------------------------------------------------------------------
    describe('AllowedColumns and duplicate column validations', () => {
      it('rejects column in columns not in allowedColumns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['forbidden'],
          conflictColumns: ['tenant_id'],
          updateColumns: [],
          allowedColumns: ['tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'columns',
          reason: 'column_not_allowed',
        });
      });

      it('rejects column in conflictColumns not in allowedColumns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'forbidden'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'column_not_allowed',
        });
      });

      it('rejects column in updateColumns not in columns with column_not_allowed', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['not_in_columns'],
          allowedColumns: ['tenant_id', 'name', 'not_in_columns'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'column_not_allowed',
        });
      });

      it('rejects column in returning not in allowedColumns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: ['forbidden'],
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'returning',
          reason: 'column_not_allowed',
        });
      });

      it('rejects duplicate column in columns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name', 'name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'columns',
          reason: 'duplicate_column',
        });
      });

      it('rejects duplicate column in conflictColumns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'duplicate_column',
        });
      });

      it('rejects duplicate column in updateColumns', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name', 'name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'duplicate_column',
        });
      });

      it('rejects duplicate column in returning', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: ['name', 'name'],
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'returning',
          reason: 'duplicate_column',
        });
      });

      it('rejects empty or invalid table names', () => {
        const emptyTable = {
          ...validBaseSpec,
          table: '',
        };
        assertValidationError(untypedUpsert(emptyTable), {
          field: 'table',
          reason: 'empty_part',
        });

        const nullByteTable = {
          ...validBaseSpec,
          table: 'users\0',
        };
        assertValidationError(untypedUpsert(nullByteTable), {
          field: 'table',
          reason: 'invalid_char',
        });
      });

      it('rejects invalid characters in column names', () => {
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name\0'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name\0'],
          allowedColumns: ['name\0', 'tenant_id'],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'columns',
          reason: 'invalid_char',
        });
      });

      it('rejects invalid characters in conflictColumns with { field: "conflictColumns", reason: "invalid_char" }', () => {
        const nullByteCol = 'col_' + String.fromCharCode(0);
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', nullByteCol],
          updateColumns: ['name'],
          allowedColumns: ['tenant_id', 'name', nullByteCol],
          tenantColumn: 'tenant_id',
        };
        assertValidationError(buildScopedUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'invalid_char',
        });
      });
    });

    // -----------------------------------------------------------------------
    // Rule 8: Result freezing, immutability, error purity
    // -----------------------------------------------------------------------
    describe('Rule 8: Freezing, immutability and error purity', () => {
      it('freezes the returned ScopedWrite object and parameterOrder', () => {
        const res = buildScopedUpsertQuery(validBaseSpec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
        }
      });

      it('does not mutate input spec or arrays', () => {
        const columns = ['name', 'email'];
        const conflictColumns = ['tenant_id', 'email'];
        const updateColumns = ['name'];
        const allowedColumns = ['tenant_id', 'name', 'email', 'id'];
        const returning = ['id'];
        const spec: ScopedUpsertSpec = {
          table: 'users',
          columns,
          conflictColumns,
          updateColumns,
          allowedColumns,
          tenantColumn: 'tenant_id',
          returning,
        };

        const columnsSnapshot = [...columns];
        const conflictSnapshot = [...conflictColumns];
        const updateSnapshot = [...updateColumns];
        const allowedSnapshot = [...allowedColumns];
        const returningSnapshot = [...returning];

        const res = buildScopedUpsertQuery(spec);
        expect(isOk(res)).toBe(true);

        expect(columns).toEqual(columnsSnapshot);
        expect(conflictColumns).toEqual(conflictSnapshot);
        expect(updateColumns).toEqual(updateSnapshot);
        expect(allowedColumns).toEqual(allowedSnapshot);
        expect(returning).toEqual(returningSnapshot);
      });

      it('does not throw on invalid objects or throwing getters', () => {
        const throwingSpec = {
          get table(): string {
            throw new Error('boom');
          },
          tenantColumn: 'tenant_id',
          allowedColumns: ['tenant_id', 'name'],
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['name'],
        };
        expect(() => untypedUpsert(throwingSpec)).not.toThrow();
        assertValidationError(untypedUpsert(throwingSpec), {
          field: 'table',
          reason: 'invalid_type',
        });
      });

      it('contains strictly field and reason in error details', () => {
        const res = buildScopedUpsertQuery({
          ...validBaseSpec,
          conflictColumns: ['email'], // missing tenant_id
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res) && res.error.details) {
          expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
        }
      });
    });

    // -----------------------------------------------------------------------
    // Gate Invariant
    // -----------------------------------------------------------------------
    describe('Gate Invariant: buildScopedUpsertQuery ALWAYS includes tenantColumn first in columns and parameterOrder', () => {
      const testCases: ScopedUpsertSpec[] = [
        {
          table: 'accounts',
          columns: ['balance'],
          conflictColumns: ['org_id', 'account_num'],
          updateColumns: ['balance'],
          allowedColumns: ['balance', 'org_id', 'account_num'],
          tenantColumn: 'org_id',
        },
        {
          table: 'billing.payments',
          columns: ['amount', 'currency'],
          conflictColumns: ['tenant_uuid', 'payment_ref'],
          updateColumns: [],
          allowedColumns: ['amount', 'currency', 'tenant_uuid', 'payment_ref', 'id'],
          tenantColumn: 'tenant_uuid',
          returning: ['id'],
        },
      ];

      it('verifies tenantColumn is first column in INSERT and first parameter', () => {
        for (const spec of testCases) {
          const res = buildScopedUpsertQuery(spec);
          expect(isOk(res)).toBe(true);
          if (isOk(res)) {
            expect(res.value.parameterOrder[0]).toBe(spec.tenantColumn);
            const tableName = spec.table.split('.').pop();
            const expectedStartRegex = new RegExp(`INSERT INTO (?:".+"\\.)?"${tableName}" \\("${spec.tenantColumn}"`);
            expect(res.value.sql).toMatch(expectedStartRegex);
          }
        }
      });
    });
  });

  // =========================================================================
  // FND-DB-20: Unified error vocabulary across scoped write builders
  // Requirement: Column not in allowedColumns via columns, conflictColumns,
  // updateColumns, setColumns, whereEquals, returning yields reason: 'column_not_allowed'
  // with respective distinct field.
  // =========================================================================
  describe('FND-DB-20: Unified error vocabulary across scoped write builders', () => {
    it('gives same reason (column_not_allowed) and distinct fields across all builders', () => {
      // 1. columns in INSERT
      assertValidationError(
        buildScopedInsertQuery({
          table: 'users',
          columns: ['forbidden'],
          allowedColumns: ['tenant_id'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'columns', reason: 'column_not_allowed' },
      );

      // 2. columns in UPSERT
      assertValidationError(
        buildScopedUpsertQuery({
          table: 'users',
          columns: ['forbidden'],
          conflictColumns: ['tenant_id'],
          updateColumns: [],
          allowedColumns: ['tenant_id'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'columns', reason: 'column_not_allowed' },
      );

      // 3. conflictColumns in UPSERT
      assertValidationError(
        buildScopedUpsertQuery({
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id', 'forbidden'],
          updateColumns: [],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'conflictColumns', reason: 'column_not_allowed' },
      );

      // 4. updateColumns in UPSERT
      assertValidationError(
        buildScopedUpsertQuery({
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: ['forbidden'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'updateColumns', reason: 'column_not_allowed' },
      );

      // 5. setColumns in UPDATE
      assertValidationError(
        buildScopedUpdateQuery({
          table: 'users',
          setColumns: ['forbidden'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'setColumns', reason: 'column_not_allowed' },
      );

      // 6. whereEquals in UPDATE
      assertValidationError(
        buildScopedUpdateQuery({
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          whereEquals: ['forbidden'],
        }),
        { field: 'whereEquals', reason: 'column_not_allowed' },
      );

      // 7. whereEquals in DELETE
      assertValidationError(
        buildScopedDeleteQuery({
          table: 'users',
          allowedColumns: ['tenant_id', 'id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['forbidden'],
        }),
        { field: 'whereEquals', reason: 'column_not_allowed' },
      );

      // 8. returning in INSERT
      assertValidationError(
        buildScopedInsertQuery({
          table: 'users',
          columns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: ['forbidden'],
        }),
        { field: 'returning', reason: 'column_not_allowed' },
      );

      // 9. returning in UPDATE
      assertValidationError(
        buildScopedUpdateQuery({
          table: 'users',
          setColumns: ['name'],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: ['forbidden'],
        }),
        { field: 'returning', reason: 'column_not_allowed' },
      );

      // 10. returning in DELETE
      assertValidationError(
        buildScopedDeleteQuery({
          table: 'users',
          allowedColumns: ['tenant_id', 'id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['id'],
          returning: ['forbidden'],
        }),
        { field: 'returning', reason: 'column_not_allowed' },
      );

      // 11. returning in UPSERT
      assertValidationError(
        buildScopedUpsertQuery({
          table: 'users',
          columns: ['name'],
          conflictColumns: ['tenant_id'],
          updateColumns: [],
          allowedColumns: ['tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          returning: ['forbidden'],
        }),
        { field: 'returning', reason: 'column_not_allowed' },
      );
    });
  });
});


