import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildInsertQuery,
  buildUpdateQuery,
  buildUpsertQuery,
  type InsertQuerySpec,
  type UpdateQuerySpec,
  type UpsertQuerySpec,
  type BuiltQuery,
} from '../src/index.js';

describe('FND-DB-2 — buildInsertQuery and buildUpdateQuery', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<BuiltQuery, ValidationError>,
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
    result: Result<BuiltQuery, ValidationError>,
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

  const untypedInsert = (spec: unknown): Result<BuiltQuery, ValidationError> =>
    (buildInsertQuery as unknown as (s: unknown) => Result<BuiltQuery, ValidationError>)(spec);

  const untypedUpdate = (spec: unknown): Result<BuiltQuery, ValidationError> =>
    (buildUpdateQuery as unknown as (s: unknown) => Result<BuiltQuery, ValidationError>)(spec);

  // -------------------------------------------------------------------------
  // Requirement 1: spec object validation
  // -------------------------------------------------------------------------
  describe('Requirement 1: spec object validation', () => {
    const invalidSpecs = [
      null,
      undefined,
      123,
      'INSERT INTO table',
      true,
      false,
      [],
      [1, 2, 3],
      Symbol('spec'),
    ];

    it('buildInsertQuery returns invalid_type when spec is not a non-null object', () => {
      for (const bad of invalidSpecs) {
        assertValidationError(untypedInsert(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });

    it('buildUpdateQuery returns invalid_type when spec is not a non-null object', () => {
      for (const bad of invalidSpecs) {
        assertValidationError(untypedUpdate(bad), {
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
    it('forwards quoteQualifiedIdentifier error for empty table in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: '',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'identifier',
        reason: ['empty', 'empty_part'],
      });
    });

    it('forwards quoteQualifiedIdentifier error for whitespace-only table in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: '   ',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'identifier',
        reason: 'empty',
      });
    });

    it('forwards quoteQualifiedIdentifier error for null byte in table in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'public.\0users',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('forwards quoteQualifiedIdentifier error for table with too many dot-separated parts', () => {
      const spec: InsertQuerySpec = {
        table: 'a.b.c.d',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('forwards quoteQualifiedIdentifier error for empty table in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: '',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['name', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'identifier',
        reason: ['empty', 'empty_part'],
      });
    });

    it('forwards quoteQualifiedIdentifier error for null byte in table in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users\0',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['name', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('forwards quoteQualifiedIdentifier error when table is non-string in untyped spec', () => {
      assertValidationError(
        untypedInsert({ table: 123, columns: ['id'], allowedColumns: ['id'] }),
        { field: 'identifier', reason: 'invalid_type' },
      );
      assertValidationError(
        untypedUpdate({ table: null, columns: ['id'], whereEquals: ['id'], allowedColumns: ['id'] }),
        { field: 'identifier', reason: 'invalid_type' },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3: columns validation (non-empty, allowlist, no duplicates)
  // -------------------------------------------------------------------------
  describe('Requirement 3: columns validation', () => {
    it('returns empty_columns when columns is an empty array in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: [],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'columns',
        reason: 'empty_columns',
      });
    });

    it('returns empty_columns when columns is an empty array in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: [],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'columns',
        reason: 'empty_columns',
      });
    });

    it('returns field_not_allowed when column is not in allowedColumns in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name', 'secret_token'],
        allowedColumns: ['id', 'name', 'email'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'columns',
        reason: 'field_not_allowed',
      });
    });

    it('returns field_not_allowed when column is not in allowedColumns in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['is_admin'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'columns',
        reason: 'field_not_allowed',
      });
    });

    it('is case-sensitive when checking columns against allowedColumns', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['Name'],
        allowedColumns: ['name'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'columns',
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column error when columns has duplicates in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name', 'name'],
        allowedColumns: ['name'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'columns',
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column error when columns has duplicates in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name', 'email', 'name'],
        whereEquals: ['id'],
        allowedColumns: ['name', 'email', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'columns',
        reason: 'duplicate_column',
      });
    });

    it('returns invalid_type or empty_columns when columns is not an array', () => {
      assertValidationError(
        untypedInsert({ table: 'users', columns: 'name', allowedColumns: ['name'] }),
        { field: 'columns', reason: ['invalid_type', 'empty_columns'] },
      );
      assertValidationError(
        untypedUpdate({ table: 'users', columns: null, whereEquals: ['id'], allowedColumns: ['name', 'id'] }),
        { field: 'columns', reason: ['invalid_type', 'empty_columns'] },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 4: returning clause validation
  // -------------------------------------------------------------------------
  describe('Requirement 4: returning clause validation', () => {
    it('returns error when returning is provided as an empty array in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['id', 'name'],
        returning: [],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'returning',
        reason: ['field_not_allowed', 'empty_columns', 'empty_returning', 'empty'],
      });
    });

    it('returns error when returning is provided as an empty array in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
        returning: [],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'returning',
        reason: ['field_not_allowed', 'empty_columns', 'empty_returning', 'empty'],
      });
    });

    it('returns field_not_allowed when returning column is not in allowedColumns in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['name'],
        returning: ['forbidden_id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'returning',
        reason: 'field_not_allowed',
      });
    });

    it('returns field_not_allowed when returning column is not in allowedColumns in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['name', 'id'],
        returning: ['password_hash'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'returning',
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column when returning contains duplicate columns in buildInsertQuery', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['id', 'name'],
        returning: ['id', 'id'],
      };
      assertValidationError(buildInsertQuery(spec), {
        field: 'returning',
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column when returning contains duplicate columns in buildUpdateQuery', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
        returning: ['id', 'name', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'returning',
        reason: 'duplicate_column',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 5: buildInsertQuery SQL generation and placeholders
  // -------------------------------------------------------------------------
  describe('Requirement 5: buildInsertQuery generation', () => {
    it('generates basic single-column INSERT query', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['name'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("name") VALUES ($1)',
        parameterOrder: ['name'],
      });
    });

    it('generates multi-column INSERT query with sequential placeholders starting at $1', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name', 'email', 'status'],
        allowedColumns: ['id', 'name', 'email', 'status'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("name", "email", "status") VALUES ($1, $2, $3)',
        parameterOrder: ['name', 'email', 'status'],
      });
    });

    it('preserves column order as specified in columns array', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['email', 'status', 'name'],
        allowedColumns: ['name', 'email', 'status'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("email", "status", "name") VALUES ($1, $2, $3)',
        parameterOrder: ['email', 'status', 'name'],
      });
    });

    it('quotes schema-qualified table name properly', () => {
      const spec: InsertQuerySpec = {
        table: 'app.users',
        columns: ['name'],
        allowedColumns: ['name'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "app"."users" ("name") VALUES ($1)',
        parameterOrder: ['name'],
      });
    });

    it('quotes three-part qualified table name properly', () => {
      const spec: InsertQuerySpec = {
        table: 'mydb.app.users',
        columns: ['name'],
        allowedColumns: ['name'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "mydb"."app"."users" ("name") VALUES ($1)',
        parameterOrder: ['name'],
      });
    });

    it('quotes snake_case and camelCase column names properly', () => {
      const spec: InsertQuerySpec = {
        table: 'company_members',
        columns: ['company_id', 'userId', 'role_name'],
        allowedColumns: ['company_id', 'userId', 'role_name'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "company_members" ("company_id", "userId", "role_name") VALUES ($1, $2, $3)',
        parameterOrder: ['company_id', 'userId', 'role_name'],
      });
    });

    it('appends RETURNING clause when single returning column is provided', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name', 'email'],
        allowedColumns: ['id', 'name', 'email'],
        returning: ['id'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("name", "email") VALUES ($1, $2) RETURNING "id"',
        parameterOrder: ['name', 'email'],
      });
    });

    it('appends RETURNING clause with multiple returning columns', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['id', 'name', 'created_at', 'updated_at'],
        returning: ['id', 'created_at', 'updated_at'],
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("name") VALUES ($1) RETURNING "id", "created_at", "updated_at"',
        parameterOrder: ['name'],
      });
    });

    it('does not append RETURNING clause when returning is undefined', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['id', 'name'],
        returning: undefined,
      };
      assertOk(buildInsertQuery(spec), {
        sql: 'INSERT INTO "users" ("name") VALUES ($1)',
        parameterOrder: ['name'],
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 6 & 7: buildUpdateQuery, whereEquals requirement, and sequential numbering
  // -------------------------------------------------------------------------
  describe('Requirement 6 & 7: buildUpdateQuery generation, whereEquals and parameter continuation', () => {
    it('generates basic single-column UPDATE with single-column WHERE', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildUpdateQuery(spec), {
        sql: 'UPDATE "users" SET "name" = $1 WHERE "id" = $2',
        parameterOrder: ['name', 'id'],
      });
    });

    it('continues parameter numbering sequentially from SET columns into WHERE columns', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name', 'email'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name', 'email'],
      };
      // 2 columns in SET ($1, $2) -> where condition must use $3!
      assertOk(buildUpdateQuery(spec), {
        sql: 'UPDATE "users" SET "name" = $1, "email" = $2 WHERE "id" = $3',
        parameterOrder: ['name', 'email', 'id'],
      });
    });

    it('supports multiple WHERE conditions with continued parameter numbering', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['status', 'updated_at'],
        whereEquals: ['company_id', 'user_id'],
        allowedColumns: ['status', 'updated_at', 'company_id', 'user_id'],
      };
      // SET: $1, $2; WHERE: $3, $4
      assertOk(buildUpdateQuery(spec), {
        sql: 'UPDATE "users" SET "status" = $1, "updated_at" = $2 WHERE "company_id" = $3 AND "user_id" = $4',
        parameterOrder: ['status', 'updated_at', 'company_id', 'user_id'],
      });
    });

    it('generates UPDATE with schema-qualified table name', () => {
      const spec: UpdateQuerySpec = {
        table: 'public.accounts',
        columns: ['balance_cents'],
        whereEquals: ['account_id'],
        allowedColumns: ['balance_cents', 'account_id'],
      };
      assertOk(buildUpdateQuery(spec), {
        sql: 'UPDATE "public"."accounts" SET "balance_cents" = $1 WHERE "account_id" = $2',
        parameterOrder: ['balance_cents', 'account_id'],
      });
    });

    it('appends RETURNING clause to UPDATE query', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id'],
        allowedColumns: ['id', 'name', 'updated_at'],
        returning: ['id', 'updated_at'],
      };
      assertOk(buildUpdateQuery(spec), {
        sql: 'UPDATE "users" SET "name" = $1 WHERE "id" = $2 RETURNING "id", "updated_at"',
        parameterOrder: ['name', 'id'],
      });
    });

    it('forbids UPDATE without whereEquals when whereEquals is undefined', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: undefined as unknown as readonly string[],
        allowedColumns: ['name', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('forbids UPDATE without whereEquals when whereEquals is empty array', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: [],
        allowedColumns: ['name', 'id'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('forbids UPDATE when whereEquals property is omitted entirely', () => {
      const spec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['name', 'id'],
      };
      assertValidationError(untypedUpdate(spec), {
        field: 'whereEquals',
        reason: 'empty_where',
      });
    });

    it('returns field_not_allowed when whereEquals column is not in allowedColumns', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['secret_id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: ['where', 'whereEquals'],
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column when whereEquals contains duplicate column', () => {
      const spec: UpdateQuerySpec = {
        table: 'users',
        columns: ['name'],
        whereEquals: ['id', 'id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildUpdateQuery(spec), {
        field: ['where', 'whereEquals'],
        reason: 'duplicate_column',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 8: parameterOrder and placeholder correspondence
  // -------------------------------------------------------------------------
  describe('Requirement 8: parameterOrder precision and placeholder count', () => {
    it('parameterOrder in INSERT exactly matches columns in order and count', () => {
      const columns = ['col_c', 'col_a', 'col_b'];
      const spec: InsertQuerySpec = {
        table: 'test_table',
        columns,
        allowedColumns: ['col_a', 'col_b', 'col_c'],
      };
      const res = buildInsertQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterOrder).toEqual(['col_c', 'col_a', 'col_b']);
        const placeholderMatches = res.value.sql.match(/\$\d+/g);
        expect(placeholderMatches).not.toBeNull();
        expect(placeholderMatches!.length).toBe(res.value.parameterOrder.length);
        expect(placeholderMatches).toEqual(['$1', '$2', '$3']);
      }
    });

    it('parameterOrder in UPDATE lists SET columns first, then WHERE columns', () => {
      const spec: UpdateQuerySpec = {
        table: 'test_table',
        columns: ['field1', 'field2', 'field3'],
        whereEquals: ['key1', 'key2'],
        allowedColumns: ['field1', 'field2', 'field3', 'key1', 'key2'],
      };
      const res = buildUpdateQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterOrder).toEqual(['field1', 'field2', 'field3', 'key1', 'key2']);
        const placeholderMatches = res.value.sql.match(/\$\d+/g);
        expect(placeholderMatches).not.toBeNull();
        expect(placeholderMatches!.length).toBe(res.value.parameterOrder.length);
        expect(placeholderMatches).toEqual(['$1', '$2', '$3', '$4', '$5']);
      }
    });

    it('returning columns are NOT added to parameterOrder', () => {
      const spec: InsertQuerySpec = {
        table: 'orders',
        columns: ['customer_id', 'total_minor'],
        allowedColumns: ['id', 'customer_id', 'total_minor', 'created_at'],
        returning: ['id', 'created_at'],
      };
      const res = buildInsertQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.parameterOrder).toEqual(['customer_id', 'total_minor']);
        expect(res.value.parameterOrder).not.toContain('id');
        expect(res.value.parameterOrder).not.toContain('created_at');
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 9: Immutability and Prototype Safety
  // -------------------------------------------------------------------------
  describe('Requirement 9: Immutability and prototype safety', () => {
    it('returns frozen BuiltQuery object with frozen parameterOrder array', () => {
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['name'],
      };
      const res = buildInsertQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });

    it('works correctly with deeply frozen input specs', () => {
      const insertSpec: InsertQuerySpec = Object.freeze({
        table: 'users',
        columns: Object.freeze(['name', 'email']),
        allowedColumns: Object.freeze(['id', 'name', 'email']),
        returning: Object.freeze(['id']),
      });
      expect(() => buildInsertQuery(insertSpec)).not.toThrow();
      const insertRes = buildInsertQuery(insertSpec);
      expect(isOk(insertRes)).toBe(true);

      const updateSpec: UpdateQuerySpec = Object.freeze({
        table: 'users',
        columns: Object.freeze(['name']),
        whereEquals: Object.freeze(['id']),
        allowedColumns: Object.freeze(['id', 'name']),
        returning: Object.freeze(['id']),
      });
      expect(() => buildUpdateQuery(updateSpec)).not.toThrow();
      const updateRes = buildUpdateQuery(updateSpec);
      expect(isOk(updateRes)).toBe(true);
    });

    it('works correctly with Object.create(null) specs (prototype-safe)', () => {
      const nullProtoSpec = Object.create(null);
      nullProtoSpec.table = 'users';
      nullProtoSpec.columns = ['name'];
      nullProtoSpec.allowedColumns = ['name'];

      const res = buildInsertQuery(nullProtoSpec as InsertQuerySpec);
      expect(isOk(res)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 10: Result pattern, no throw, no reflected user input
  // -------------------------------------------------------------------------
  describe('Requirement 10: Result pattern, no throw, no reflected user input in error', () => {
    it('never throws for valid specs', () => {
      expect(() =>
        buildInsertQuery({
          table: 'users',
          columns: ['name'],
          allowedColumns: ['name'],
        }),
      ).not.toThrow();

      expect(() =>
        buildUpdateQuery({
          table: 'users',
          columns: ['name'],
          whereEquals: ['id'],
          allowedColumns: ['name', 'id'],
        }),
      ).not.toThrow();
    });

    it('never throws on unexpected or corrupted inputs', () => {
      const corruptInputs = [
        {},
        { table: 42 },
        { table: 'users', columns: 42 },
        { table: 'users', columns: ['id'], allowedColumns: null },
        { table: 'users', columns: ['id'], whereEquals: 123 },
        { table: 'users', columns: ['id'], allowedColumns: ['id'], returning: 999 },
      ];

      for (const input of corruptInputs) {
        expect(() => untypedInsert(input)).not.toThrow();
        expect(() => untypedUpdate(input)).not.toThrow();
      }
    });

    it('does not reflect user-provided invalid input strings in error reason or field', () => {
      const secretPayload = 'SUPER_SECRET_INTERNAL_PAYLOAD_98765';
      const insertSpec = {
        table: 'users',
        columns: [secretPayload],
        allowedColumns: ['id'],
      };
      const res = untypedInsert(insertSpec);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const serialized = JSON.stringify(res.error);
        expect(serialized).not.toContain(secretPayload);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Security & Mutation-sensitivity: SQL injection safety & values isolation
  // -------------------------------------------------------------------------
  describe('Security: SQL injection safety and values isolation', () => {
    it('never places raw values or injection payloads into generated SQL string', () => {
      const injectionAttempt = "'; DROP TABLE users; --";
      // Functions only accept column and table metadata from allowlist, never values.
      // Even if an allowable column had weird characters, quoteIdentifier quotes them.
      const spec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['name'],
      };
      const res = buildInsertQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).not.toContain(injectionAttempt);
        expect(res.value.sql).not.toContain('DROP TABLE');
      }
    });

    it('properly quotes table and column identifiers with internal double quotes', () => {
      const spec: InsertQuerySpec = {
        table: 'we"ird',
        columns: ['col"name'],
        allowedColumns: ['col"name'],
        returning: ['col"name'],
      };
      const res = buildInsertQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toBe(
          'INSERT INTO "we""ird" ("col""name") VALUES ($1) RETURNING "col""name"',
        );
      }
    });

    it('properly quotes table and column identifiers in UPDATE query', () => {
      const spec: UpdateQuerySpec = {
        table: 'we"ird',
        columns: ['col"name'],
        whereEquals: ['key"id'],
        allowedColumns: ['col"name', 'key"id'],
        returning: ['col"name'],
      };
      const res = buildUpdateQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toBe(
          'UPDATE "we""ird" SET "col""name" = $1 WHERE "key""id" = $2 RETURNING "col""name"',
        );
      }
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-5: buildUpsertQuery
  // -------------------------------------------------------------------------
  describe('FND-DB-5: buildUpsertQuery', () => {
    const untypedUpsert = (spec: unknown): Result<BuiltQuery, ValidationError> =>
      (buildUpsertQuery as unknown as (s: unknown) => Result<BuiltQuery, ValidationError>)(spec);

    // 1. Spec object validation
    describe('Requirement 1 & 2: spec object validation', () => {
      const invalidSpecs = [
        null,
        undefined,
        123,
        'INSERT INTO table',
        true,
        false,
        [],
        [1, 2, 3],
        Symbol('spec'),
      ];

      it('returns invalid_type when spec is not a non-null object or is an array', () => {
        for (const bad of invalidSpecs) {
          assertValidationError(untypedUpsert(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });
    });

    // 2. Table validation
    describe('Requirement 2: table name validation and error forwarding', () => {
      it('forwards quoteQualifiedIdentifier error for empty table', () => {
        const spec: UpsertQuerySpec = {
          table: '',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'identifier',
          reason: ['empty', 'empty_part'],
        });
      });

      it('forwards quoteQualifiedIdentifier error for whitespace-only table', () => {
        const spec: UpsertQuerySpec = {
          table: '   ',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'identifier',
          reason: 'empty',
        });
      });

      it('forwards quoteQualifiedIdentifier error for table with null byte', () => {
        const spec: UpsertQuerySpec = {
          table: 'public.\0users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'identifier',
          reason: 'invalid_char',
        });
      });

      it('forwards quoteQualifiedIdentifier error for table with too many dot-separated parts', () => {
        const spec: UpsertQuerySpec = {
          table: 'a.b.c.d',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'identifier',
          reason: 'too_many_parts',
        });
      });
    });

    // 3. Columns validation
    describe('Requirement 3: columns validation', () => {
      it('returns invalid_type or empty_columns when columns is not an array', () => {
        assertValidationError(
          untypedUpsert({
            table: 'users',
            columns: 'id',
            conflictColumns: ['id'],
            updateColumns: [],
          }),
          { field: 'columns', reason: ['invalid_type', 'empty_columns'] },
        );
      });

      it('returns empty_columns when columns is an empty array', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: [],
          conflictColumns: ['id'],
          updateColumns: [],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'columns',
          reason: 'empty_columns',
        });
      });

      it('returns duplicate_column when columns contains duplicates', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name', 'id'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'columns',
          reason: 'duplicate_column',
        });
      });

      it('returns field_not_allowed when column is not in allowedColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'secret'],
          conflictColumns: ['id'],
          updateColumns: [],
          allowedColumns: ['id', 'name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'columns',
          reason: ['field_not_allowed', 'column_not_allowed'],
        });
      });

      it('is case-sensitive when checking columns against allowedColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['Name'],
          conflictColumns: ['name'],
          updateColumns: [],
          allowedColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'columns',
          reason: ['field_not_allowed', 'column_not_allowed'],
        });
      });
    });

    // 4. conflictColumns validation
    describe('Requirement 3 (conflictColumns): validation and error handling', () => {
      it('returns invalid_type when conflictColumns is not an array or is empty', () => {
        const badConflict = [null, undefined, 123, 'id', {}, []];
        for (const bad of badConflict) {
          assertValidationError(
            untypedUpsert({
              table: 'users',
              columns: ['id', 'name'],
              conflictColumns: bad,
              updateColumns: ['name'],
            }),
            { field: 'conflictColumns', reason: 'invalid_type' },
          );
        }
      });

      it('returns duplicate_column when conflictColumns contains duplicates', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id', 'id'],
          updateColumns: ['name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'duplicate_column',
        });
      });

      it('returns column_not_allowed when conflictColumns contains column not in allowedColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['forbidden_key'],
          updateColumns: ['name'],
          allowedColumns: ['id', 'name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'column_not_allowed',
        });
      });

      it('is case-sensitive when checking conflictColumns against allowedColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['Id'],
          updateColumns: ['name'],
          allowedColumns: ['id', 'name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'conflictColumns',
          reason: 'column_not_allowed',
        });
      });
    });

    // 5. updateColumns validation
    describe('Requirement 4: updateColumns validation', () => {
      it('returns invalid_type when updateColumns is not an array', () => {
        const badUpdate = [null, undefined, 123, 'name', {}];
        for (const bad of badUpdate) {
          assertValidationError(
            untypedUpsert({
              table: 'users',
              columns: ['id', 'name'],
              conflictColumns: ['id'],
              updateColumns: bad,
            }),
            { field: 'updateColumns', reason: 'invalid_type' },
          );
        }
      });

      it('returns duplicate_column when updateColumns contains duplicates', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name', 'email'],
          conflictColumns: ['id'],
          updateColumns: ['name', 'name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'duplicate_column',
        });
      });

      it('returns unknown_column when updateColumns contains column not in columns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['missing_col'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'unknown_column',
        });
      });

      it('returns unknown_column even if updateColumn is in allowedColumns but not in columns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id'],
          conflictColumns: ['id'],
          updateColumns: ['email'],
          allowedColumns: ['id', 'email', 'name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'unknown_column',
        });
      });

      it('is case-sensitive when checking updateColumns against columns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['Name'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'updateColumns',
          reason: 'unknown_column',
        });
      });
    });

    // 6. returning clause validation
    describe('Requirement 4 (returning): returning clause validation', () => {
      it('returns error when returning is provided as an empty array', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          returning: [],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'returning',
          reason: ['field_not_allowed', 'empty_columns', 'empty_returning', 'empty'],
        });
      });

      it('returns error when returning contains duplicates', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          returning: ['id', 'id'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'returning',
          reason: 'duplicate_column',
        });
      });

      it('returns field_not_allowed when returning column is not in allowedColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          allowedColumns: ['id', 'name'],
          returning: ['secret_token'],
        };
        assertValidationError(buildUpsertQuery(spec), {
          field: 'returning',
          reason: ['field_not_allowed', 'column_not_allowed'],
        });
      });
    });

    // 7. SQL generation & variants
    describe('Requirement 5: SQL generation (DO NOTHING vs DO UPDATE SET)', () => {
      it('generates DO NOTHING when updateColumns is empty array', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: [],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "users" ("id", "name") VALUES ($1, $2) ON CONFLICT ("id") DO NOTHING',
          parameterOrder: ['id', 'name'],
        });
      });

      it('generates DO NOTHING with RETURNING clause', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: [],
          returning: ['id'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "users" ("id", "name") VALUES ($1, $2) ON CONFLICT ("id") DO NOTHING RETURNING "id"',
          parameterOrder: ['id', 'name'],
        });
      });

      it('generates DO UPDATE SET with EXCLUDED when updateColumns is non-empty', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name', 'email'],
          conflictColumns: ['id'],
          updateColumns: ['name', 'email'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "users" ("id", "name", "email") VALUES ($1, $2, $3) ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "email" = EXCLUDED."email"',
          parameterOrder: ['id', 'name', 'email'],
        });
      });

      it('preserves order of updateColumns in DO UPDATE SET clause', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name', 'email'],
          conflictColumns: ['id'],
          updateColumns: ['email', 'name'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "users" ("id", "name", "email") VALUES ($1, $2, $3) ON CONFLICT ("id") DO UPDATE SET "email" = EXCLUDED."email", "name" = EXCLUDED."name"',
          parameterOrder: ['id', 'name', 'email'],
        });
      });

      it('supports composite conflictColumns', () => {
        const spec: UpsertQuerySpec = {
          table: 'tenant_settings',
          columns: ['tenant_id', 'setting_key', 'setting_val'],
          conflictColumns: ['tenant_id', 'setting_key'],
          updateColumns: ['setting_val'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "tenant_settings" ("tenant_id", "setting_key", "setting_val") VALUES ($1, $2, $3) ON CONFLICT ("tenant_id", "setting_key") DO UPDATE SET "setting_val" = EXCLUDED."setting_val"',
          parameterOrder: ['tenant_id', 'setting_key', 'setting_val'],
        });
      });

      it('supports schema-qualified table name and RETURNING multiple columns', () => {
        const spec: UpsertQuerySpec = {
          table: 'crm.contacts',
          columns: ['id', 'email', 'name', 'updated_at'],
          conflictColumns: ['email'],
          updateColumns: ['name', 'updated_at'],
          returning: ['id', 'email', 'updated_at'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "crm"."contacts" ("id", "email", "name", "updated_at") VALUES ($1, $2, $3, $4) ON CONFLICT ("email") DO UPDATE SET "name" = EXCLUDED."name", "updated_at" = EXCLUDED."updated_at" RETURNING "id", "email", "updated_at"',
          parameterOrder: ['id', 'email', 'name', 'updated_at'],
        });
      });

      it('works without allowedColumns specified', () => {
        const spec: UpsertQuerySpec = {
          table: 'products',
          columns: ['sku', 'title', 'price'],
          conflictColumns: ['sku'],
          updateColumns: ['title', 'price'],
        };
        assertOk(buildUpsertQuery(spec), {
          sql: 'INSERT INTO "products" ("sku", "title", "price") VALUES ($1, $2, $3) ON CONFLICT ("sku") DO UPDATE SET "title" = EXCLUDED."title", "price" = EXCLUDED."price"',
          parameterOrder: ['sku', 'title', 'price'],
        });
      });
    });

    // 8. Invariants: parameterOrder precision and placeholder count
    describe('Requirement 6: parameterOrder precision and placeholder count invariants', () => {
      it('parameterOrder contains exactly columns in original order', () => {
        const spec: UpsertQuerySpec = {
          table: 'inventory',
          columns: ['item_c', 'item_a', 'item_b'],
          conflictColumns: ['item_c'],
          updateColumns: ['item_a', 'item_b'],
          returning: ['item_c'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.parameterOrder).toEqual(['item_c', 'item_a', 'item_b']);
        }
      });

      it('length of parameterOrder strictly matches count of $N placeholders in SQL', () => {
        const spec: UpsertQuerySpec = {
          table: 'metrics',
          columns: ['m1', 'm2', 'm3', 'm4'],
          conflictColumns: ['m1'],
          updateColumns: ['m2', 'm3', 'm4'],
          returning: ['m1', 'm4'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const matches = res.value.sql.match(/\$\d+/g);
          expect(matches).not.toBeNull();
          expect(matches!.length).toBe(res.value.parameterOrder.length);
          expect(matches).toEqual(['$1', '$2', '$3', '$4']);
        }
      });

      it('values in DO UPDATE SET come solely from EXCLUDED, zero additional parameters', () => {
        const spec: UpsertQuerySpec = {
          table: 'accounts',
          columns: ['id', 'balance', 'updated_at'],
          conflictColumns: ['id'],
          updateColumns: ['balance', 'updated_at'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.parameterOrder.length).toBe(3);
          expect(res.value.sql).toContain('EXCLUDED."balance"');
          expect(res.value.sql).toContain('EXCLUDED."updated_at"');
          expect(res.value.sql).not.toContain('$4');
        }
      });

      it('conflictColumns and returning columns are NOT added to parameterOrder', () => {
        const spec: UpsertQuerySpec = {
          table: 'orders',
          columns: ['tenant_id', 'order_no', 'amount'],
          conflictColumns: ['tenant_id', 'order_no'],
          updateColumns: ['amount'],
          returning: ['id', 'created_at'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.parameterOrder).toEqual(['tenant_id', 'order_no', 'amount']);
          expect(res.value.parameterOrder).not.toContain('id');
          expect(res.value.parameterOrder).not.toContain('created_at');
        }
      });
    });

    // 9. Immutability and prototype safety
    describe('Requirement 9: Immutability and prototype safety', () => {
      it('returns frozen BuiltQuery object with frozen parameterOrder array', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
        }
      });

      it('works correctly with deeply frozen input specs', () => {
        const spec: UpsertQuerySpec = Object.freeze({
          table: 'users',
          columns: Object.freeze(['id', 'name', 'email']),
          conflictColumns: Object.freeze(['id']),
          updateColumns: Object.freeze(['name', 'email']),
          allowedColumns: Object.freeze(['id', 'name', 'email']),
          returning: Object.freeze(['id']),
        });
        expect(() => buildUpsertQuery(spec)).not.toThrow();
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
      });

      it('works correctly with Object.create(null) specs', () => {
        const nullProtoSpec = Object.create(null);
        nullProtoSpec.table = 'users';
        nullProtoSpec.columns = ['id', 'name'];
        nullProtoSpec.conflictColumns = ['id'];
        nullProtoSpec.updateColumns = ['name'];
        const res = buildUpsertQuery(nullProtoSpec as UpsertQuerySpec);
        expect(isOk(res)).toBe(true);
      });

      it('does not mutate input spec arrays', () => {
        const cols = ['id', 'name'];
        const conflictCols = ['id'];
        const updateCols = ['name'];
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: cols,
          conflictColumns: conflictCols,
          updateColumns: updateCols,
        };
        buildUpsertQuery(spec);
        expect(cols).toEqual(['id', 'name']);
        expect(conflictCols).toEqual(['id']);
        expect(updateCols).toEqual(['name']);
      });
    });

    // 10. Result pattern, no throw, no reflected user input
    describe('Requirement 8 & 10: Result pattern and error hygiene', () => {
      it('never throws for valid specs', () => {
        expect(() =>
          buildUpsertQuery({
            table: 'users',
            columns: ['id', 'name'],
            conflictColumns: ['id'],
            updateColumns: ['name'],
          }),
        ).not.toThrow();
      });

      it('never throws on unexpected or corrupted inputs', () => {
        const corrupted = [
          {},
          { table: 42 },
          { table: 'users', columns: 42 },
          { table: 'users', columns: ['id'], conflictColumns: 42 },
          { table: 'users', columns: ['id'], conflictColumns: ['id'], updateColumns: 42 },
          { table: 'users', columns: ['id'], conflictColumns: ['id'], updateColumns: ['id'], allowedColumns: null },
          { table: 'users', columns: ['id'], conflictColumns: ['id'], updateColumns: ['id'], returning: 999 },
        ];
        for (const input of corrupted) {
          expect(() => untypedUpsert(input)).not.toThrow();
        }
      });

      it('does not reflect user-provided invalid input strings in error reason or field', () => {
        const secretPayload = 'SUPER_SECRET_PAYLOAD_ABCXYZ';
        const spec = {
          table: 'users',
          columns: ['id', secretPayload],
          conflictColumns: ['id'],
          updateColumns: [secretPayload],
          allowedColumns: ['id'],
        };
        const res = untypedUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          const serialized = JSON.stringify(res.error);
          expect(serialized).not.toContain(secretPayload);
        }
      });

      it('error details only contain field and reason without column names or values', () => {
        const spec = {
          table: 'users',
          columns: ['id'],
          conflictColumns: ['id'],
          updateColumns: ['missing_field'],
        };
        const res = untypedUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details).toEqual({
            field: 'updateColumns',
            reason: 'unknown_column',
          });
        }
      });
    });

    // 11. Security and SQL injection safety
    describe('Requirement 7: Security, SQL injection safety and identifier quoting', () => {
      it('never places raw values or injection payloads into generated SQL string', () => {
        const injectionAttempt = "'; DROP TABLE users; --";
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain(injectionAttempt);
          expect(res.value.sql).not.toContain('DROP TABLE');
        }
      });

      it('properly quotes table and column identifiers with internal double quotes', () => {
        const spec: UpsertQuerySpec = {
          table: 'we"ird',
          columns: ['col"name', 'other"col'],
          conflictColumns: ['col"name'],
          updateColumns: ['other"col'],
          allowedColumns: ['col"name', 'other"col'],
          returning: ['col"name'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe(
            'INSERT INTO "we""ird" ("col""name", "other""col") VALUES ($1, $2) ON CONFLICT ("col""name") DO UPDATE SET "other""col" = EXCLUDED."other""col" RETURNING "col""name"',
          );
        }
      });

      it('properly quotes column identifier with internal dots', () => {
        const spec: UpsertQuerySpec = {
          table: 'events',
          columns: ['id', 'data.payload'],
          conflictColumns: ['id'],
          updateColumns: ['data.payload'],
        };
        const res = buildUpsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe(
            'INSERT INTO "events" ("id", "data.payload") VALUES ($1, $2) ON CONFLICT ("id") DO UPDATE SET "data.payload" = EXCLUDED."data.payload"',
          );
        }
      });
    });
  });
});
