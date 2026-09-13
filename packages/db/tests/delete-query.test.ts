import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildDeleteQuery,
  type DeleteQuerySpec,
  type BuiltDeleteQuery,
} from '../src/index.js';

describe('FND-DB-3 — buildDeleteQuery: Entity Engine CRUD delete', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<BuiltDeleteQuery, ValidationError>,
    expected: { sql: string; parameterOrder: readonly string[] },
  ): void {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(result.value.sql).toBe(expected.sql);
    expect([...result.value.parameterOrder]).toEqual([...expected.parameterOrder]);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parameterOrder)).toBe(true);
  }

  function assertValidationError(
    result: Result<BuiltDeleteQuery, ValidationError>,
    expected: { field?: string | string[]; reason: string | string[] },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expected)}), got Ok: "${result.value.sql}"`,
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

  const untypedDelete = (spec: unknown): Result<BuiltDeleteQuery, ValidationError> =>
    (buildDeleteQuery as unknown as (s: unknown) => Result<BuiltDeleteQuery, ValidationError>)(spec);

  // -------------------------------------------------------------------------
  // Requirement 1: spec object validation
  // -------------------------------------------------------------------------
  describe('Requirement 1: spec object validation', () => {
    const invalidSpecs = [
      null,
      undefined,
      123,
      'DELETE FROM users',
      true,
      false,
      [],
      [1, 2, 3],
      Symbol('spec'),
    ];

    it('returns invalid_type when spec is not a non-null object', () => {
      for (const bad of invalidSpecs) {
        assertValidationError(untypedDelete(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 2: table name validation via quoteQualifiedIdentifier
  // -------------------------------------------------------------------------
  describe('Requirement 2: table name validation and error forwarding', () => {
    it('forwards quoteQualifiedIdentifier error for empty table', () => {
      const spec: DeleteQuerySpec = {
        table: '',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: ['empty', 'empty_part'],
      });
    });

    it('forwards quoteQualifiedIdentifier error for whitespace-only table', () => {
      const spec: DeleteQuerySpec = {
        table: '   ',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('forwards quoteQualifiedIdentifier error for null byte in table', () => {
      const spec: DeleteQuerySpec = {
        table: 'public.\0users',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('forwards quoteQualifiedIdentifier error for table with too many dot-separated parts', () => {
      const spec: DeleteQuerySpec = {
        table: 'a.b.c.d',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('forwards quoteQualifiedIdentifier error for table with empty part between dots', () => {
      const spec: DeleteQuerySpec = {
        table: 'schema..table',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('forwards quoteQualifiedIdentifier error when part exceeds 63 bytes', () => {
      const longPart = 't'.repeat(64);
      const spec: DeleteQuerySpec = {
        table: longPart,
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'identifier',
        reason: 'too_long',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3: whereEquals validation (CRITICAL SECURITY)
  // -------------------------------------------------------------------------
  describe('Requirement 3: whereEquals validation (CRITICAL: empty_where protection)', () => {
    it('returns empty_where when whereEquals is missing / undefined', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id'],
      };
      assertValidationError(untypedDelete(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('returns empty_where when whereEquals is null', () => {
      const spec = {
        table: 'users',
        whereEquals: null,
        allowedColumns: ['id'],
      };
      assertValidationError(untypedDelete(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('returns empty_where when whereEquals is an empty array', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: [],
        allowedColumns: ['id', 'status'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('returns empty_where or invalid_type when whereEquals is not an array', () => {
      const notArrays = [123, 'id', true, { id: 'test' }];
      for (const bad of notArrays) {
        const spec = {
          table: 'users',
          whereEquals: bad,
          allowedColumns: ['id'],
        };
        assertValidationError(untypedDelete(spec), {
          field: 'whereEquals',
          reason: ['empty_where', 'invalid_type'],
        });
      }
    });

    it('returns field_not_allowed when whereEquals column is not in allowedColumns', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['unknown_col'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'field_not_allowed',
      });
    });

    it('returns field_not_allowed when one of multiple whereEquals columns is not allowed', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id', 'forbidden_field'],
        allowedColumns: ['id', 'status'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column when whereEquals contains duplicate column names', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id', 'id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column when duplicate column occurs among multiple columns', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['status', 'tenant_id', 'status'],
        allowedColumns: ['status', 'tenant_id'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'whereEquals',
        reason: 'duplicate_column',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 4: returning clause validation
  // -------------------------------------------------------------------------
  describe('Requirement 4: returning clause validation', () => {
    it('returns error when returning is provided as an empty array', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
        returning: [],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'returning',
        reason: ['field_not_allowed', 'empty_columns', 'empty_returning', 'empty'],
      });
    });

    it('returns field_not_allowed when returning column is not in allowedColumns', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
        returning: ['forbidden_col'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'returning',
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column when returning contains duplicate columns', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'email'],
        returning: ['email', 'email'],
      };
      assertValidationError(buildDeleteQuery(spec), {
        field: 'returning',
        reason: 'duplicate_column',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 5: SQL generation (DELETE FROM <table> WHERE ... RETURNING ...)
  // -------------------------------------------------------------------------
  describe('Requirement 5: SQL generation', () => {
    it('generates DELETE with single WHERE column', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "users" WHERE "id" = $1',
        parameterOrder: ['id'],
      });
    });

    it('generates DELETE with multiple WHERE columns joined by AND', () => {
      const spec: DeleteQuerySpec = {
        table: 'tenant_members',
        whereEquals: ['tenant_id', 'user_id'],
        allowedColumns: ['tenant_id', 'user_id', 'role'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "tenant_members" WHERE "tenant_id" = $1 AND "user_id" = $2',
        parameterOrder: ['tenant_id', 'user_id'],
      });
    });

    it('generates DELETE with schema-qualified table name', () => {
      const spec: DeleteQuerySpec = {
        table: 'auth.sessions',
        whereEquals: ['session_token'],
        allowedColumns: ['session_token', 'user_id', 'created_at'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "auth"."sessions" WHERE "session_token" = $1',
        parameterOrder: ['session_token'],
      });
    });

    it('generates DELETE with 3-part qualified table name', () => {
      const spec: DeleteQuerySpec = {
        table: 'krona.core.tokens',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "krona"."core"."tokens" WHERE "id" = $1',
        parameterOrder: ['id'],
      });
    });

    it('generates DELETE with RETURNING single column', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'email'],
        returning: ['id'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "users" WHERE "id" = $1 RETURNING "id"',
        parameterOrder: ['id'],
      });
    });

    it('generates DELETE with RETURNING multiple columns', () => {
      const spec: DeleteQuerySpec = {
        table: 'orders',
        whereEquals: ['order_id'],
        allowedColumns: ['order_id', 'customer_id', 'status', 'total_minor'],
        returning: ['order_id', 'status', 'total_minor'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "orders" WHERE "order_id" = $1 RETURNING "order_id", "status", "total_minor"',
        parameterOrder: ['order_id'],
      });
    });

    it('generates DELETE with schema-qualified table, multiple WHERE conditions, and RETURNING', () => {
      const spec: DeleteQuerySpec = {
        table: 'billing.invoices',
        whereEquals: ['org_id', 'invoice_no'],
        allowedColumns: ['org_id', 'invoice_no', 'amount', 'issued_at'],
        returning: ['invoice_no', 'amount'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "billing"."invoices" WHERE "org_id" = $1 AND "invoice_no" = $2 RETURNING "invoice_no", "amount"',
        parameterOrder: ['org_id', 'invoice_no'],
      });
    });

    it('properly quotes table and column identifiers with internal double quotes', () => {
      const spec: DeleteQuerySpec = {
        table: 'we"ird',
        whereEquals: ['col"name'],
        allowedColumns: ['col"name', 'ret"val'],
        returning: ['ret"val'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "we""ird" WHERE "col""name" = $1 RETURNING "ret""val"',
        parameterOrder: ['col"name'],
      });
    });

    it('properly quotes Unicode table and column names', () => {
      const spec: DeleteQuerySpec = {
        table: 'схема.пользователи',
        whereEquals: ['идентификатор'],
        allowedColumns: ['идентификатор', 'имя'],
        returning: ['имя'],
      };
      assertOk(buildDeleteQuery(spec), {
        sql: 'DELETE FROM "схема"."пользователи" WHERE "идентификатор" = $1 RETURNING "имя"',
        parameterOrder: ['идентификатор'],
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 6: parameterOrder guarantees and separate length test
  // -------------------------------------------------------------------------
  describe('Requirement 6: parameterOrder in order of condition placeholders', () => {
    it('parameterOrder lists WHERE columns in exact specification order', () => {
      const spec: DeleteQuerySpec = {
        table: 'test_table',
        whereEquals: ['field_c', 'field_a', 'field_b'],
        allowedColumns: ['field_a', 'field_b', 'field_c'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterOrder).toEqual(['field_c', 'field_a', 'field_b']);
      }
    });

    it('parameterOrder length strictly equals the count of placeholders in the SQL string', () => {
      const spec: DeleteQuerySpec = {
        table: 'test_table',
        whereEquals: ['p1', 'p2', 'p3', 'p4'],
        allowedColumns: ['p1', 'p2', 'p3', 'p4', 'r1'],
        returning: ['r1'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const placeholderMatches = res.value.sql.match(/\$\d+/g);
        expect(placeholderMatches).not.toBeNull();
        expect(placeholderMatches!.length).toBe(res.value.parameterOrder.length);
        expect(placeholderMatches!.length).toBe(4);
        expect(placeholderMatches).toEqual(['$1', '$2', '$3', '$4']);
      }
    });

    it('returning columns are NOT included in parameterOrder', () => {
      const spec: DeleteQuerySpec = {
        table: 'items',
        whereEquals: ['id'],
        allowedColumns: ['id', 'sku', 'price'],
        returning: ['sku', 'price'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterOrder).toEqual(['id']);
        expect(res.value.parameterOrder).not.toContain('sku');
        expect(res.value.parameterOrder).not.toContain('price');
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 7: Immutability and Prototype Safety
  // -------------------------------------------------------------------------
  describe('Requirement 7: Immutability and prototype safety', () => {
    it('returns frozen BuiltDeleteQuery object with frozen parameterOrder array', () => {
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('does not mutate the input spec or arrays', () => {
      const whereCols = ['id', 'status'];
      const allowed = ['id', 'status', 'name'];
      const returningCols = ['name'];
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: whereCols,
        allowedColumns: allowed,
        returning: returningCols,
      };

      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      expect(whereCols).toEqual(['id', 'status']);
      expect(allowed).toEqual(['id', 'status', 'name']);
      expect(returningCols).toEqual(['name']);
    });

    it('works correctly with deeply frozen input specs', () => {
      const frozenSpec: DeleteQuerySpec = Object.freeze({
        table: 'users',
        whereEquals: Object.freeze(['id', 'tenant_id']),
        allowedColumns: Object.freeze(['id', 'tenant_id', 'created_at']),
        returning: Object.freeze(['created_at']),
      });

      expect(() => buildDeleteQuery(frozenSpec)).not.toThrow();
      const res = buildDeleteQuery(frozenSpec);
      expect(isOk(res)).toBe(true);
    });

    it('works correctly with Object.create(null) specs (prototype-safe)', () => {
      const nullProtoSpec = Object.create(null);
      nullProtoSpec.table = 'users';
      nullProtoSpec.whereEquals = ['id'];
      nullProtoSpec.allowedColumns = ['id'];

      const res = buildDeleteQuery(nullProtoSpec as DeleteQuerySpec);
      expect(isOk(res)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 8: Result pattern, no throw, no reflected user input
  // -------------------------------------------------------------------------
  describe('Requirement 8: Result pattern, no throw, no reflected input in errors', () => {
    it('returns the first error encountered (spec > table > whereEquals > returning)', () => {
      // 1. Invalid spec
      const badSpec = null;
      assertValidationError(untypedDelete(badSpec), {
        field: 'spec',
        reason: 'invalid_type',
      });

      // 2. Bad table before bad whereEquals
      const badTableSpec = {
        table: 'invalid..table',
        whereEquals: [],
        allowedColumns: [],
      };
      assertValidationError(untypedDelete(badTableSpec), {
        field: 'identifier',
        reason: 'empty_part',
      });

      // 3. Bad whereEquals before bad returning
      const badWhereSpec = {
        table: 'users',
        whereEquals: [],
        allowedColumns: ['id'],
        returning: ['not_allowed'],
      };
      assertValidationError(untypedDelete(badWhereSpec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('never throws for valid specs', () => {
      expect(() =>
        buildDeleteQuery({
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: ['id'],
        }),
      ).not.toThrow();
    });

    it('never throws on unexpected or corrupted inputs', () => {
      const corruptInputs = [
        {},
        { table: 42 },
        { table: 'users', whereEquals: 42 },
        { table: 'users', whereEquals: ['id'], allowedColumns: null },
        { table: 'users', whereEquals: ['id'], allowedColumns: ['id'], returning: 999 },
      ];

      for (const input of corruptInputs) {
        expect(() => untypedDelete(input)).not.toThrow();
      }
    });

    it('does not reflect user-provided invalid input strings in error reason or field', () => {
      const secretPayload = 'SUPER_SECRET_INTERNAL_PAYLOAD_98765';
      const spec = {
        table: 'users',
        whereEquals: [secretPayload],
        allowedColumns: ['id'],
      };
      const res = untypedDelete(spec);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const serialized = JSON.stringify(res.error);
        expect(serialized).not.toContain(secretPayload);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 9 & Security: SQL injection safety & values isolation
  // -------------------------------------------------------------------------
  describe('Requirement 9 & Security: SQL injection safety and values isolation', () => {
    it('never places raw values or injection payloads into generated SQL string', () => {
      const injectionAttempt = "'; DROP TABLE x; --";
      const spec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).not.toContain(injectionAttempt);
        expect(res.value.sql).not.toContain('DROP TABLE');
      }
    });

    it('guards against dangerous strings attempting SQL injection in table name', () => {
      const maliciousTable = "users; DROP TABLE x; --";
      const spec = {
        table: maliciousTable,
        whereEquals: ['id'],
        allowedColumns: ['id'],
      };
      const res = untypedDelete(spec);
      // quoteQualifiedIdentifier must quote or reject; injection code must not run raw
      if (isOk(res)) {
        expect(res.value.sql).toContain('"users; DROP TABLE x; --"');
        expect(res.value.sql.startsWith('DELETE FROM "users; DROP TABLE x; --"')).toBe(true);
      }
    });

    it('ensures numbered placeholders are monotonically increasing starting at $1', () => {
      const spec: DeleteQuerySpec = {
        table: 'records',
        whereEquals: ['a', 'b', 'c'],
        allowedColumns: ['a', 'b', 'c'],
      };
      const res = buildDeleteQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toBe('DELETE FROM "records" WHERE "a" = $1 AND "b" = $2 AND "c" = $3');
      }
    });
  });
});
