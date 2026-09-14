import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { buildCountQuery, type CountQuerySpec } from '../src/index.js';

describe('FND-DB-6 & FND-DB-12 — buildCountQuery: row counting with soft-delete filtering', () => {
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
  // Basic SELECT COUNT(*) FROM table query generation with default IS NULL
  // -------------------------------------------------------------------------
  describe('Basic SELECT COUNT(*) FROM table query generation with default IS NULL', () => {
    it('builds basic SELECT COUNT(*) query with IS NULL for unqualified table', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'email', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL');
    });

    it('builds basic SELECT COUNT(*) query for schema-qualified table', () => {
      const spec: CountQuerySpec = {
        table: 'public.employees',
        allowedColumns: ['id', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "public"."employees" WHERE "deleted_at" IS NULL');
    });

    it('builds SELECT COUNT(*) query for 3-part qualified table', () => {
      const spec: CountQuerySpec = {
        table: 'krona_db.billing.invoices',
        allowedColumns: ['id', 'amount', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "krona_db"."billing"."invoices" WHERE "deleted_at" IS NULL');
    });

    it('quotes camelCase and PascalCase table names correctly', () => {
      const spec: CountQuerySpec = {
        table: 'AppSchema.UserProfiles',
        allowedColumns: ['userId', 'firstName', 'deletedAt'],
        deletedAtColumn: 'deletedAt',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "AppSchema"."UserProfiles" WHERE "deletedAt" IS NULL');
    });

    it('quotes table names containing double quotes', () => {
      const spec: CountQuerySpec = {
        table: 'my"schema.my"table',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "my""schema"."my""table" WHERE "deleted_at" IS NULL');
    });

    it('quotes Unicode table names correctly', () => {
      const spec: CountQuerySpec = {
        table: 'схема.пользователи',
        allowedColumns: ['идентификатор', 'удален_в'],
        deletedAtColumn: 'удален_в',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "схема"."пользователи" WHERE "удален_в" IS NULL');
    });
  });

  // -------------------------------------------------------------------------
  // whereEquals conditions and placeholder numbering with deletedAtColumn
  // -------------------------------------------------------------------------
  describe('whereEquals conditions and placeholder numbering with deletedAtColumn', () => {
    it('omits whereEquals and produces only IS NULL condition when whereEquals is undefined', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: undefined,
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees" WHERE "deleted_at" IS NULL');
    });

    it('omits whereEquals and produces only IS NULL condition when whereEquals is an empty array', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: [],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees" WHERE "deleted_at" IS NULL');
    });

    it('adds WHERE clause for IS NULL and single condition starting with $1', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "employees" WHERE "deleted_at" IS NULL AND "status" = $1');
    });

    it('adds WHERE clause for two conditions with $1 and $2 joined with AND after IS NULL', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['id', 'name', 'status', 'department_id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['department_id', 'status'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "employees" WHERE "deleted_at" IS NULL AND "department_id" = $1 AND "status" = $2',
      );
    });

    it('adds WHERE clause for three conditions with $1, $2, $3 joined with AND after IS NULL', () => {
      const spec: CountQuerySpec = {
        table: 'employees',
        allowedColumns: ['tenant_id', 'org_id', 'role', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['tenant_id', 'org_id', 'role'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "employees" WHERE "deleted_at" IS NULL AND "tenant_id" = $1 AND "org_id" = $2 AND "role" = $3',
      );
    });

    it('preserves order of conditions as given in whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'items',
        allowedColumns: ['c', 'b', 'a', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['b', 'c', 'a'],
      };
      assertOk(
        buildCountQuery(spec),
        'SELECT COUNT(*) FROM "items" WHERE "deleted_at" IS NULL AND "b" = $1 AND "c" = $2 AND "a" = $3',
      );
    });

    it('correctly quotes column names with double quotes in whereEquals', () => {
      const col = 'my"col';
      const spec: CountQuerySpec = {
        table: 'test_table',
        allowedColumns: [col, 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: [col],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "test_table" WHERE "deleted_at" IS NULL AND "my""col" = $1');
    });

    it('correctly quotes Unicode column names in whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'клиенты',
        allowedColumns: ['статус', 'удален_в'],
        deletedAtColumn: 'удален_в',
        whereEquals: ['статус'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "клиенты" WHERE "удален_в" IS NULL AND "статус" = $1');
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-12: deletedAtColumn validation
  // -------------------------------------------------------------------------
  describe('FND-DB-12: deletedAtColumn required and allowedColumns validation', () => {
    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is missing', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is undefined', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        deletedAtColumn: undefined,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is null', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        deletedAtColumn: null,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is empty string', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', ''],
        deletedAtColumn: '',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is whitespace only', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', '   '],
        deletedAtColumn: '   ',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn has leading whitespace', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', ' deleted_at'],
        deletedAtColumn: ' deleted_at',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn has trailing whitespace', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at '],
        deletedAtColumn: 'deleted_at ',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'deletedAtColumn',
        reason: 'required',
      });
    });

    it('returns {field:"deletedAtColumn", reason:"required"} when deletedAtColumn is not a string', () => {
      const invalidTypes = [123, true, false, {}, [], Symbol('del')];
      for (const val of invalidTypes) {
        const spec = {
          table: 'users',
          allowedColumns: ['id'],
          deletedAtColumn: val,
        };
        assertValidationError(untypedBuild(spec), {
          field: 'deletedAtColumn',
          reason: 'required',
        });
      }
    });

    it('returns {field:"deletedAtColumn", reason:"column_not_allowed"} when deletedAtColumn is not in allowedColumns', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status'],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'deletedAtColumn',
        reason: 'column_not_allowed',
      });
    });

    it('checks deletedAtColumn against allowedColumns with case sensitivity', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'DELETED_AT',
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'deletedAtColumn',
        reason: 'column_not_allowed',
      });
    });

    it('correctly quotes deletedAtColumn containing double quotes in SQL', () => {
      const col = 'del"col';
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', col],
        deletedAtColumn: col,
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "del""col" IS NULL');
    });

    it('correctly quotes Unicode deletedAtColumn in SQL', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'удален_в'],
        deletedAtColumn: 'удален_в',
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "удален_в" IS NULL');
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-12: includeDeleted validation and behavior
  // -------------------------------------------------------------------------
  describe('FND-DB-12: includeDeleted validation and behavior', () => {
    it('omits IS NULL condition when includeDeleted is true (no WHERE clause if no whereEquals)', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users"');
    });

    it('omits IS NULL condition when includeDeleted is true with whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
        whereEquals: ['status'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "status" = $1');
    });

    it('omits IS NULL condition when includeDeleted is true with multiple whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'role', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
        whereEquals: ['status', 'role'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "status" = $1 AND "role" = $2');
    });

    it('includes IS NULL condition when includeDeleted is explicitly false', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: false,
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL');
    });

    it('includes IS NULL condition when includeDeleted is explicitly false with whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: false,
        whereEquals: ['status'],
      };
      assertOk(buildCountQuery(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL AND "status" = $1');
    });

    it('rejects string "true" with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: 'true',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects string "false" with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: 'false',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects string "yes" with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: 'yes',
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects number 1 with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: 1,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects number 0 with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: 0,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects null with invalid_type', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        includeDeleted: null,
      };
      assertValidationError(untypedBuild(spec), {
        field: 'includeDeleted',
        reason: 'invalid_type',
      });
    });

    it('rejects object and array with invalid_type', () => {
      for (const val of [{}, [], { value: true }]) {
        const spec = {
          table: 'users',
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          includeDeleted: val,
        };
        assertValidationError(untypedBuild(spec), {
          field: 'includeDeleted',
          reason: 'invalid_type',
        });
      }
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-12: deletedAtColumn in whereEquals rejection
  // -------------------------------------------------------------------------
  describe('FND-DB-12: deletedAtColumn in whereEquals rejection', () => {
    it('returns {field:"whereEquals", reason:"deleted_at_in_where"} when deletedAtColumn is in whereEquals alone', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['deleted_at'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('returns {field:"whereEquals", reason:"deleted_at_in_where"} when deletedAtColumn is at start of whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['deleted_at', 'status'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('returns {field:"whereEquals", reason:"deleted_at_in_where"} when deletedAtColumn is at end of whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status', 'deleted_at'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });

    it('returns {field:"whereEquals", reason:"deleted_at_in_where"} when deletedAtColumn is in middle of whereEquals', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'role', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status', 'deleted_at', 'role'],
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'whereEquals',
        reason: 'deleted_at_in_where',
      });
    });
  });

  // -------------------------------------------------------------------------
  // Requirement: Ignores pagination, sorting, and extra column fields
  // -------------------------------------------------------------------------
  describe('Requirement: Ignores pagination, sorting, and extra column fields', () => {
    it('ignores limit and offset without adding LIMIT or OFFSET to the query', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        limit: 10,
        offset: 20,
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL');
    });

    it('ignores orderBy without adding ORDER BY to the query', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        orderBy: [{ field: 'id', direction: 'DESC' }],
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL');
    });

    it('ignores columns field and always builds SELECT COUNT(*)', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        columns: ['id', 'status'],
      };
      assertOk(untypedBuild(spec), 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL');
    });

    it('ignores limit, offset, orderBy, and columns combined together with whereEquals', () => {
      const spec = {
        table: 'users',
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
        columns: ['id'],
        orderBy: [{ field: 'status', direction: 'ASC' }],
        limit: 5,
        offset: 15,
      };
      const result = untypedBuild(spec);
      assertOk(result, 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL AND "status" = $1');
      if (isOk(result)) {
        expect(result.value).not.toContain('ORDER BY');
        expect(result.value).not.toContain('LIMIT');
        expect(result.value).not.toContain('OFFSET');
      }
    });

    it('ensures query never contains ORDER BY or LIMIT or OFFSET under any conditions', () => {
      const specs = [
        { table: 't', allowedColumns: ['a', 'del'], deletedAtColumn: 'del', limit: 0, offset: 0 },
        { table: 't', allowedColumns: ['a', 'del'], deletedAtColumn: 'del', orderBy: [] },
        { table: 't', allowedColumns: ['a', 'del'], deletedAtColumn: 'del', whereEquals: ['a'], limit: 100 },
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
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(buildCountQuery(spec), {
        reason: ['empty', 'empty_part'],
      });
    });

    it('returns error when table is whitespace only', () => {
      const spec: CountQuerySpec = {
        table: '   ',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(buildCountQuery(spec), {
        reason: ['empty', 'empty_part'],
      });
    });

    it('returns invalid_char when table contains null byte', () => {
      const spec: CountQuerySpec = {
        table: 'public.\0users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'invalid_char',
      });
    });

    it('returns too_many_parts when table has more than 3 parts', () => {
      const spec: CountQuerySpec = {
        table: 'a.b.c.d',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(buildCountQuery(spec), {
        field: 'identifier',
        reason: 'too_many_parts',
      });
    });

    it('returns empty_part when table has consecutive dots', () => {
      const spec: CountQuerySpec = {
        table: 'schema..table',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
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
    it('returns error when allowedColumns is empty array', () => {
      const spec = {
        table: 'users',
        allowedColumns: [],
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(untypedBuild(spec), {
        field: ['allowedColumns', 'deletedAtColumn'],
        reason: ['invalid_type', 'column_not_allowed'],
      });
    });

    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is missing or undefined', () => {
      const spec = {
        table: 'users',
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(untypedBuild(spec), {
        field: ['allowedColumns', 'deletedAtColumn'],
        reason: ['invalid_type', 'column_not_allowed'],
      });
    });

    it('returns {field:"allowedColumns", reason:"invalid_type"} when allowedColumns is null', () => {
      const spec = {
        table: 'users',
        allowedColumns: null,
        deletedAtColumn: 'deleted_at',
      };
      assertValidationError(untypedBuild(spec), {
        field: ['allowedColumns', 'deletedAtColumn'],
        reason: ['invalid_type', 'column_not_allowed'],
      });
    });

    it('returns error when allowedColumns is not an array', () => {
      const badAllowed = ['id', 123, true, {}, { id: true }];
      for (const bad of badAllowed) {
        const spec = {
          table: 'users',
          allowedColumns: bad,
          deletedAtColumn: 'deleted_at',
        };
        assertValidationError(untypedBuild(spec), {
          field: ['allowedColumns', 'deletedAtColumn'],
          reason: ['invalid_type', 'column_not_allowed'],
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
        allowedColumns: ['id', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'name', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'name', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['a', 'b', 'c', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id\0', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: [injectionCol, 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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

    it('safely quotes deletedAtColumn with SQL injection attempt', () => {
      const injectionCol = 'deleted" OR 1=1 --';
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', injectionCol],
        deletedAtColumn: injectionCol,
      };
      const res = buildCountQuery(spec);
      if (isOk(res)) {
        expect(res.value).toContain('"deleted"" OR 1=1 --" IS NULL');
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('never embeds parameter values into the SQL query string', () => {
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      const res = buildCountQuery(spec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL AND "status" = $1');
      if (isOk(res)) {
        expect(res.value).not.toContain('active');
        expect(res.value).not.toContain('admin');
      }
    });

    it('does not reflect user-supplied strings in error details or error message', () => {
      const secretName = 'confidential_column_secret_xyz';
      const spec: CountQuerySpec = {
        table: 'users',
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        allowedColumns: ['id', 'status', 'deleted_at'],
        deletedAtColumn: 'deleted_at',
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
        { table: 'users', allowedColumns: ['id'], deletedAtColumn: null },
        { table: 'users', allowedColumns: ['id', 'del'], deletedAtColumn: 'del', includeDeleted: 'invalid' },
      ];

      for (const input of corruptInputs) {
        expect(() => untypedBuild(input)).not.toThrow();
      }
    });

    it('does not mutate frozen input spec, frozen allowedColumns, or frozen whereEquals', () => {
      const spec: CountQuerySpec = Object.freeze({
        table: 'users',
        allowedColumns: Object.freeze(['id', 'status', 'deleted_at']),
        deletedAtColumn: 'deleted_at',
        whereEquals: Object.freeze(['status']),
      });

      expect(() => buildCountQuery(spec)).not.toThrow();
      const res = buildCountQuery(spec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL AND "status" = $1');
    });

    it('works correctly with Object.create(null) spec (prototype safety)', () => {
      const nullProtoSpec = Object.create(null);
      nullProtoSpec.table = 'users';
      nullProtoSpec.allowedColumns = ['id', 'status', 'deleted_at'];
      nullProtoSpec.deletedAtColumn = 'deleted_at';
      nullProtoSpec.whereEquals = ['status'];

      const res = buildCountQuery(nullProtoSpec as CountQuerySpec);
      assertOk(res, 'SELECT COUNT(*) FROM "users" WHERE "deleted_at" IS NULL AND "status" = $1');
    });
  });
});
