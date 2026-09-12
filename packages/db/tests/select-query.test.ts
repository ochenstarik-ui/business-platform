import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildSelectQuery } from '../src/index.js';
import type { SelectQuerySpec } from '../src/index.js';

describe('FND-DB-1 — buildSelectQuery', () => {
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
    }
    expect(reason).toBe(expected.reason);

    if (result.error.details) {
      const keys = Object.keys(result.error.details).sort();
      expect(keys).toEqual(expect.arrayContaining(['reason']));
    }
  }

  const untypedBuild = (spec: unknown): Result<string, ValidationError> =>
    (buildSelectQuery as unknown as (s: unknown) => Result<string, ValidationError>)(spec);

  describe('Requirement 1: Basic SELECT ... FROM query generation', () => {
    it('builds basic SELECT query as specified in task: employees with id, name', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'email'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('builds SELECT query with single column', () => {
      const spec: SelectQuerySpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id" FROM "users"');
    });

    it('builds SELECT query selecting all allowedColumns', () => {
      const spec: SelectQuerySpec = {
        table: 'products',
        columns: ['id', 'title', 'price_cents'],
        allowedColumns: ['id', 'title', 'price_cents'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "title", "price_cents" FROM "products"');
    });

    it('preserves column order as specified in columns array', () => {
      const spec: SelectQuerySpec = {
        table: 'users',
        columns: ['email', 'name', 'id'],
        allowedColumns: ['id', 'name', 'email'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "email", "name", "id" FROM "users"');
    });
  });

  describe('Requirement 2: Qualified table name and column quoting', () => {
    it('quotes schema-qualified table name schema.table', () => {
      const spec: SelectQuerySpec = {
        table: 'public.employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "public"."employees"');
    });

    it('quotes 3-part qualified table name db.schema.table', () => {
      const spec: SelectQuerySpec = {
        table: 'krona_db.billing.invoices',
        columns: ['id', 'amount'],
        allowedColumns: ['id', 'amount'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "amount" FROM "krona_db"."billing"."invoices"');
    });

    it('quotes camelCase and PascalCase table and column names', () => {
      const spec: SelectQuerySpec = {
        table: 'AppSchema.UserProfiles',
        columns: ['userId', 'firstName'],
        allowedColumns: ['userId', 'firstName'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "userId", "firstName" FROM "AppSchema"."UserProfiles"');
    });

    it('quotes table and column names containing internal double quotes', () => {
      const spec: SelectQuerySpec = {
        table: 'my"schema.my"table',
        columns: ['my"col'],
        allowedColumns: ['my"col'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "my""col" FROM "my""schema"."my""table"');
    });

    it('returns error when table is empty string', () => {
      const spec: SelectQuerySpec = {
        table: '',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'empty_part',
      });
    });

    it('returns error when table contains null byte', () => {
      const spec: SelectQuerySpec = {
        table: 'users\0',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'invalid_char',
      });
    });

    it('returns error when column contains null byte', () => {
      const spec: SelectQuerySpec = {
        table: 'users',
        columns: ['id\0'],
        allowedColumns: ['id\0'],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'invalid_char',
      });
    });
  });

  describe('Requirement 3: Columns validation (empty, allowed, duplicates)', () => {
    it('returns empty_columns error when columns is an empty array', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: [],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'empty_columns',
      });
    });

    it('returns field_not_allowed error when column is not in allowedColumns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'password_hash'],
        allowedColumns: ['id', 'name', 'email'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'field_not_allowed',
      });
    });

    it('is case-sensitive when checking columns against allowedColumns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['Id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column error when columns contains duplicate field', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column error when duplicates occur among multiple columns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name', 'id'],
        allowedColumns: ['id', 'name'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column error on multiple duplicate fields', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['a', 'b', 'c', 'b'],
        allowedColumns: ['a', 'b', 'c'],
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'columns',
        reason: 'duplicate_column',
      });
    });
  });

  describe('Requirement 4: whereEquals clause integration', () => {
    it('omits WHERE clause when whereEquals is undefined', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        whereEquals: undefined,
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('omits WHERE clause when whereEquals is empty array', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        whereEquals: [],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('adds WHERE clause for single field starting with $1', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'status'],
        whereEquals: ['status'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" WHERE "status" = $1');
    });

    it('adds WHERE clause for multiple fields joined with AND starting with $1', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'status', 'department_id'],
        whereEquals: ['department_id', 'status'],
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id", "name" FROM "employees" WHERE "department_id" = $1 AND "status" = $2',
      );
    });

    it('returns field_not_allowed error when whereEquals column is not in allowedColumns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id', 'name'],
        whereEquals: ['secret'],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'field_not_allowed',
      });
    });

    it('returns duplicate_column error when whereEquals contains duplicates', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id', 'status'],
        whereEquals: ['status', 'status'],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'duplicate_column',
      });
    });
  });

  describe('Requirement 5: orderBy clause integration', () => {
    it('omits ORDER BY clause when orderBy is undefined', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        orderBy: undefined,
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('omits ORDER BY clause when orderBy is empty array', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        orderBy: [],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('adds ORDER BY clause for single column with default direction ASC', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        orderBy: [{ field: 'name' }],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" ORDER BY "name" ASC');
    });

    it('adds ORDER BY clause with explicit DESC direction', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        orderBy: [{ field: 'id', direction: 'DESC' }],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" ORDER BY "id" DESC');
    });

    it('adds ORDER BY clause with multiple sort columns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'created_at'],
        orderBy: [
          { field: 'name', direction: 'ASC' },
          { field: 'created_at', direction: 'DESC' },
        ],
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id", "name" FROM "employees" ORDER BY "name" ASC, "created_at" DESC',
      );
    });

    it('returns error when orderBy column is not in allowedColumns', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id', 'name'],
        orderBy: [{ field: 'not_allowed_col' }],
      };
      assertValidationError(buildSelectQuery(spec), {
        reason: 'field_not_allowed',
      });
    });
  });

  describe('Requirement 6: limit and offset clause integration', () => {
    it('omits LIMIT/OFFSET clause when neither limit nor offset is defined', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees"');
    });

    it('adds LIMIT and OFFSET clause when both are defined', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        limit: 20,
        offset: 40,
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" LIMIT 20 OFFSET 40');
    });

    it('defaults offset to 0 when limit is specified without offset', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        limit: 10,
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" LIMIT 10 OFFSET 0');
    });

    it('allows limit 0 with offset 0', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
        limit: 0,
        offset: 0,
      };
      assertOk(buildSelectQuery(spec), 'SELECT "id", "name" FROM "employees" LIMIT 0 OFFSET 0');
    });

    it('returns invalid_limit error when limit is negative', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id'],
        limit: -5,
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });

    it('returns invalid_offset error when offset is negative', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id'],
        limit: 10,
        offset: -1,
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'offset',
        reason: 'invalid_offset',
      });
    });

    it('returns invalid_limit error when limit is not an integer', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id'],
        limit: 10.5,
      };
      assertValidationError(buildSelectQuery(spec), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });
  });

  describe('Requirement 7: Combined query assembly & SQL injection safety', () => {
    it('combines SELECT, FROM, WHERE, ORDER BY, and LIMIT/OFFSET correctly', () => {
      const spec: SelectQuerySpec = {
        table: 'org.employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'status', 'created_at'],
        whereEquals: ['status'],
        orderBy: [{ field: 'created_at', direction: 'DESC' }],
        limit: 50,
        offset: 100,
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id", "name" FROM "org"."employees" WHERE "status" = $1 ORDER BY "created_at" DESC LIMIT 50 OFFSET 100',
      );
    });

    it('combines SELECT, FROM, WHERE, and LIMIT without ORDER BY', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id', 'status'],
        whereEquals: ['status'],
        limit: 10,
        offset: 0,
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id" FROM "employees" WHERE "status" = $1 LIMIT 10 OFFSET 0',
      );
    });

    it('combines SELECT, FROM, ORDER BY, and LIMIT without WHERE', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id'],
        allowedColumns: ['id', 'name'],
        orderBy: [{ field: 'name', direction: 'ASC' }],
        limit: 25,
        offset: 50,
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id" FROM "employees" ORDER BY "name" ASC LIMIT 25 OFFSET 50',
      );
    });

    it('properly quotes table names with attempted SQL injection', () => {
      const spec: SelectQuerySpec = {
        table: 'employees"; DROP TABLE users; --',
        columns: ['id'],
        allowedColumns: ['id'],
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "id" FROM "employees""; DROP TABLE users; --"',
      );
    });

    it('properly quotes column names with attempted SQL injection', () => {
      const injectionCol = 'col" OR 1=1 --';
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: [injectionCol],
        allowedColumns: [injectionCol],
      };
      assertOk(
        buildSelectQuery(spec),
        'SELECT "col"" OR 1=1 --" FROM "employees"',
      );
    });
  });

  describe('Requirement 8: Error handling, Result pattern, no throw, immutability', () => {
    it('never throws for valid specs', () => {
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name'],
      };
      expect(() => buildSelectQuery(spec)).not.toThrow();
    });

    it('never throws on malformed untyped inputs', () => {
      const badInputs = [
        null,
        undefined,
        123,
        'select * from employees',
        {},
        { table: 'employees' },
        { table: 'employees', columns: null },
        { table: 'employees', columns: ['id'], allowedColumns: null },
        { table: 123, columns: ['id'], allowedColumns: ['id'] },
      ];

      for (const input of badInputs) {
        expect(() => untypedBuild(input)).not.toThrow();
        const res = untypedBuild(input);
        expect(isErr(res)).toBe(true);
      }
    });

    it('does not reflect user-provided invalid input strings in error reason or field', () => {
      const secretPayload = 'sensitive_secret_info_98765';
      const spec: SelectQuerySpec = {
        table: 'employees',
        columns: [secretPayload],
        allowedColumns: ['id'],
      };
      const res = buildSelectQuery(spec);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const errorJson = JSON.stringify(res.error);
        expect(errorJson).not.toContain(secretPayload);
      }
    });

    it('does not mutate frozen input spec or its nested arrays', () => {
      const spec: SelectQuerySpec = Object.freeze({
        table: 'employees',
        columns: Object.freeze(['id', 'name']),
        allowedColumns: Object.freeze(['id', 'name', 'status']),
        whereEquals: Object.freeze(['status']),
        orderBy: Object.freeze([Object.freeze({ field: 'name', direction: 'ASC' })]),
        limit: 10,
        offset: 0,
      });

      expect(() => buildSelectQuery(spec)).not.toThrow();
      const res = buildSelectQuery(spec);
      assertOk(
        res,
        'SELECT "id", "name" FROM "employees" WHERE "status" = $1 ORDER BY "name" ASC LIMIT 10 OFFSET 0',
      );
    });
  });
});
