import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildCountQuery, type CountQuerySpec } from '../src/index.js';

describe('FND-DB-6 — buildCountQuery: row counting under identical constraints', () => {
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
    expected: { field?: string | string[]; reason: string | string[] },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expected)}), got Ok: "${(result as unknown as { value: string }).value}"`,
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

  const untypedBuild = (spec: unknown): Result<string, ValidationError> =>
    (buildCountQuery as unknown as (s: unknown) => Result<string, ValidationError>)(spec);

  // -------------------------------------------------------------------------
  // Requirement 1 & 6: Basic SELECT COUNT(*) FROM table query generation
  // -------------------------------------------------------------------------
  describe('Requirement 1 & 6: Basic SELECT COUNT(*) FROM table query generation', () => {
    it('builds basic SELECT COUNT(*) query for unqualified table', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'email', 'name'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users"');
    });

    it('builds basic SELECT COUNT(*) query for schema-qualified table', () => {
      const spec: CountQuerySpec = {
        table: 'public.employees',
        allowedColumns: ['id', 'name'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "public"."employees"');
    });

    it('builds SELECT COUNT(*) query for 3-part qualified table', () => {
      const spec: CountQuerySpec = {
        table: 'krona_db.billing.invoices',
        allowedColumns: ['id', 'amount'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "krona_db"."billing"."invoices"');
    });

    it('quotes camelCase and PascalCase table names correctly', () => {
      const spec: CountQuerySpec = {
        table: 'AppSchema.UserProfiles',
        allowedColumns: ['userId', 'firstName'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "AppSchema"."UserProfiles"');
    });

    it('quotes table names containing double quotes', () => {
      const spec: CountQuerySpec = {
        table: 'my"schema.my"table',
        allowedColumns: ['id'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "my""schema"."my""table"');
    });

    it('quotes Unicode table names correctly', () => {
      const spec: CountQuerySpec = {
        table: 'схема.пользователи',
        allowedColumns: ['идентификатор'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "схема"."пользователи"');
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 5 & 6: whereEquals conditions and placeholder numbering
  // -------------------------------------------------------------------------
  describe('Requirement 5 & 6: whereEquals conditions and placeholder numbering', () => {
    it('omits WHERE clause when whereEquals is undefined', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name'],
        whereEquals: undefined,
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees"');
    });

    it('omits WHERE clause when whereEquals is an empty array', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name'],
        whereEquals: [],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees"');
    });

    it('adds WHERE clause for single condition starting with $1', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'status'],
        whereEquals: ['status'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees" WHERE "status" = $1');
    });

    it('adds WHERE clause for two conditions with $1 and $2 joined with AND', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'status', 'department_id'],
        whereEquals: ['department_id', 'status'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "employees" WHERE "department_id" = $1 AND "status" = $2',
      );
    });

    it('adds WHERE clause for three conditions with $1, $2, $3 joined with AND', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['tenant_id', 'org_id', 'role', 'status'],
        whereEquals: ['tenant_id', 'org_id', 'role'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "employees" WHERE "tenant_id" = $1 AND "org_id" = $2 AND "role" = $3',
      );
    });

    it('preserves order of conditions as given in whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'items',
        allowedColumns: ['c', 'b', 'a'],
        whereEquals: ['b', 'c', 'a'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "items" WHERE "b" = $1 AND "c" = $2 AND "a" = $3',
      );
    });

    it('correctly quotes column names with double quotes in whereEquals', () => {
      const col = 'my"col';
      const spec: CountQuerySpec = {
        table: 'test_table',
        allowedColumns: [col],
        whereEquals: [col],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "test_table" WHERE "my""col" = $1');
    });

    it('correctly quotes Unicode column names in whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'клиенты',
        allowedColumns: ['статус'],
        whereEquals: ['статус'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "клиенты" WHERE "статус" = $1');
    });
  });

  // -------------------------------------------------------------------------
  // Requirement: Ignores orderBy, limit, offset, columns
  // -------------------------------------------------------------------------
  describe('Requirement: Ignores pagination, sorting, and extra column fields', () => {
    it('ignores limit and offset without adding LIMIT or OFFSET to the query', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        limit: 10,
        offset: 20,
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users"');
    });

    it('ignores orderBy without adding ORDER BY to the query', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        orderBy: [{ field: 'id', direction: 'DESC' }],
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users"');
    });

    it('ignores columns field and always builds SELECT COUNT(*)', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        columns: ['id', 'status'],
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users"');
    });

    it('ignores limit, offset, orderBy, and columns combined together with whereEquals', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        whereEquals: ['status'],
        columns: ['id'],
        orderBy: [{ field: 'status', direction: 'ASC' }],
        limit: 5,
        offset: 15,
      };
      const result = untypedBuild(spec);
      assertOk(result, 'SELECT COUNT(*) FROM "users" WHERE "status" = $1');
      if (isOk(result)) {
        expect(result.value).not.toContain('ORDER BY');
        expect(result.value).not.toContain('LIMIT');
        expect(result.value).not.toContain('OFFSET');
      }
    });

    it('ensures query never contains ORDER BY or LIMIT or OFFSET under any conditions', () => {
      const specs = [
        { table: 't', allowedColumns: ['a'], limit: 0, offset: 0 },
        { table: 't', allowedColumns: ['a'], orderBy: [] },
        { table: 't', allowedColumns: ['a'], whereEquals: ['a'], limit: 100 },
      ];

      for (const s of specs) {
        const res = untypedBuild(s);
        assertOk(res, isOk(res) ? res.value : '');
        if (isOk(res)) {
          expect(res.value).not.toContain('ORDER BY');
          expect(res.value).not.toContain('LIMIT');
          expect(res.value).not.toContain('OFFSET');
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 2: Spec object validation
  // -------------------------------------------------------------------------
  describe('Requirement 2: Spec object validation', () => {
    const invalidSpecs = [
      null,
      undefined,
      123,
      'SELECT COUNT(*) FROM users',
      true,
      false,
      [],
      [1, 2, 3],
      Symbol('spec'),
    ];

    it('returns err({field:"spec", reason:"invalid_type"}) when spec is not a non-null object', () => {
      for (const bad of invalidSpecs) {
        assertValidationError(untypedBuild(bad), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 1 & 7: Table name validation (quoteQualifiedIdentifier)
  // -------------------------------------------------------------------------
  describe('Requirement 1 & 7: Table name validation via quoteQualifiedIdentifier', () => {
    it('returns error when table is empty string', () => {
      const spec: CountQuerySpec = {
        table: '',
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        reason: ['empty', 'empty_part'],
      });
    });

    it('returns error when table is whitespace only', () => {
      const spec: CountQuerySpec = {
        table: '   ',
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        reason: ['empty', 'empty_part'],
      });
    });

    it('returns invalid_char when table contains null byte', () => {
      const spec: CountQuerySpec = {
        table: 'public.\0users',
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns too_many_parts when table has more than 3 parts', () => {
      const spec: CountQuerySpec = {
        table: 'a.b.c.d',
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('returns empty_part when table has consecutive dots', () => {
      const spec: CountQuerySpec = {
        table: 'schema..table',
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'empty_part',
      });
    });

    it('returns too_long when table part exceeds 63 bytes', () => {
      const longPart = 't'.repeat(64);
      const spec: CountQuerySpec = {
        table: longPart,
        allowedColumns: ['id'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'too_long',
      });
    });

    it('returns error when table is not a string', () => {
      const nonStringTables = [null, undefined, 123, true, {}, []];
      for (const badTable of nonStringTables) {
        const spec = {
          table: badTable,
          allowedColumns: ['id'],
        };
        const res = untypedBuild(spec);
        expect(isErr(res)).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 3: allowedColumns validation
  // -------------------------------------------------------------------------
  describe('Requirement 3: allowedColumns validation', () => {
    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is empty array', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: [],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'allowedColumns',
        reason: 'invalid_type',
      });
    });

    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is missing or undefined', () => {
      const spec = {
        table: 'users',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'allowedColumns',
        reason: 'invalid_type',
      });
    });

    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is null', () => {
      const spec = {
        table: 'users',
        allowedColumns: null,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'allowedColumns',
        reason: 'invalid_type',
      });
    });

    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is not an array', () => {
      const badAllowed = ['id', 123, true, {}, { id: true }];
      for (const bad of badAllowed) {
        const spec = {
          table: 'users',
          allowedColumns: bad,
        };
        assertValidationError(untypedBuild(spec), {
          field: 'allowedColumns',
          reason: 'invalid_type',
        });
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 4: whereEquals validation (allowed check and duplicates)
  // -------------------------------------------------------------------------
  describe('Requirement 4: whereEquals validation (allowed check and duplicates)', () => {
    it('returns column_not_allowed error when whereEquals column is not in allowedColumns', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name'],
        whereEquals: ['secret'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: ['whereEquals', 'where'],
        reason: ['column_not_allowed', 'field_not_allowed'],
      });
    });

    it('returns column_not_allowed when one of multiple whereEquals columns is not allowed', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'status'],
        whereEquals: ['id', 'forbidden_col'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: ['whereEquals', 'where'],
        reason: ['column_not_allowed', 'field_not_allowed'],
      });
    });

    it('is case-sensitive when checking whereEquals against allowedColumns', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name'],
        whereEquals: ['Id'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: ['whereEquals', 'where'],
        reason: ['column_not_allowed', 'field_not_allowed'],
      });
    });

    it('returns duplicate_column error when whereEquals contains duplicate column', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'status'],
        whereEquals: ['status', 'status'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: ['whereEquals', 'where', 'column', 'columns'],
        reason: 'duplicate_column',
      });
    });

    it('returns duplicate_column error when duplicate appears among three columns', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['a', 'b', 'c'],
        whereEquals: ['a', 'b', 'a'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: ['whereEquals', 'where', 'column', 'columns'],
        reason: 'duplicate_column',
      });
    });

    it('returns error when whereEquals contains invalid identifier (e.g. null byte)', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id\0'],
        whereEquals: ['id\0'],
      };
      assertValidationError(buildCountQuery(spec), {
        reason: 'invalid_char',
      });
    });

    it('returns error when whereEquals is not an array (and not undefined/null)', () => {
      const notArrays = [123, 'id', true, { id: 'status' }];
      for (const bad of notArrays) {
        const spec = {
          table: 'employees',
          allowedColumns: ['id'],
          whereEquals: bad,
        };
        const res = untypedBuild(spec);
        expect(isErr(res)).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Requirement 7, 8, 9, 10: Security, immutability, Result pattern, no throw
  // -------------------------------------------------------------------------
  describe('Requirement 7, 8, 9, 10: Security, immutability, Result pattern, no throw', () => {
    it('safely quotes table name with SQL injection attempt', () => {
      const spec: CountQuerySpec = {
        table: 'users"; DROP TABLE employees; --',
        allowedColumns: ['id'],
      };
      const res = buildCountQuery(spec);
      if (isOk(res)) {
        expect(res.value).toContain('"users""; DROP TABLE employees; --"');
        expect(res.value.startsWith('SELECT COUNT(*) FROM "users""; DROP TABLE employees; --"')).toBe(true);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('safely quotes whereEquals column with SQL injection attempt', () => {
      const injectionCol = 'col" OR 1=1 --';
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: [injectionCol],
        whereEquals: [injectionCol],
      };
      const res = buildCountQuery(spec);
      if (isOk(res)) {
        expect(res.value).toContain('"col"" OR 1=1 --"');
        expect(res.value).toContain('$1');
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('never embeds parameter values into the SQL query string', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['status'],
        whereEquals: ['status'],
      };
      const res = buildCountQuery(spec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "status" = $1');
      if (isOk(res)) {
        expect(res.value).not.toContain('active');
        expect(res.value).not.toContain('admin');
      }
    });

    it('does not reflect user-supplied strings in error details or error message', () => {
      const secretName = 'confidential_column_secret_xyz';
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id'],
        whereEquals: [secretName],
      };
      const res = buildCountQuery(spec);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const serialized = JSON.stringify(res.error);
        expect(serialized).not.toContain(secretName);
        expect(res.error.message).not.toContain(secretName);
      }
    });

    it('error details only contain field and reason without leaking identifiers or values', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id'],
        whereEquals: ['unallowed_field'],
      };
      const res = buildCountQuery(spec);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        const details = res.error.details;
        expect(details).toBeDefined();
        if (details) {
          expect(details).toHaveProperty('reason');
          const keys = Object.keys(details);
          for (const key of keys) {
            expect(['field', 'reason']).toContain(key);
          }
        }
      }
    });

    it('never throws for valid specs', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        whereEquals: ['status'],
      };
      expect(() => buildCountQuery(spec)).not.toThrow();
    });

    it('never throws on malformed or corrupted untyped inputs', () => {
      const corruptInputs = [
        null,
        undefined,
        123,
        'SELECT *',
        {},
        { table: 42 },
        { table: 'users', allowedColumns: null },
        { table: 'users', allowedColumns: ['id'], whereEquals: 123 },
        { table: 'users', allowedColumns: [null], whereEquals: ['id'] },
      ];

      for (const input of corruptInputs) {
        expect(() => untypedBuild(input)).not.toThrow();
      }
    });

    it('does not mutate frozen input spec, frozen allowedColumns, or frozen whereEquals', () => {
      const spec: CountQuerySpec = Object.freeze({
        table: 'users',
        allowedColumns: Object.freeze(['id', 'status']),
        whereEquals: Object.freeze(['status']),
      });

      expect(() => buildCountQuery(spec)).not.toThrow();
      const res = buildCountQuery(spec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "status" = $1');
    });

    it('works correctly with Object.create(null) spec (prototype safety)', () => {
      const nullProtoSpec = Object.create(null);
      nullProtoSpec.table = 'users';
      nullProtoSpec.allowedColumns = ['id', 'status'];
      nullProtoSpec.whereEquals = ['status'];

      const res = buildCountQuery(nullProtoSpec as CountQuerySpec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "status" = $1');
    });
  });
});
