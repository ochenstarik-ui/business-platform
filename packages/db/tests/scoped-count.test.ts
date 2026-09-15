import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildScopedCountQuery,
  type ScopedCount,
  buildScopedSelectQuery,
  type ScopedSelectSpec,
  buildCountQuery,
  type CountQuerySpec,
} from '../src/index.js';

describe('FND-DB-16 — buildScopedCountQuery: count query from the same spec as scoped select', () => {
  function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
    const details = error.details;
    const record = error as unknown as Record<string, unknown>;
    return {
      field: details?.field ?? record.field,
      reason: details?.reason ?? record.reason,
    };
  }

  function assertOk(
    result: Result<ScopedCount, ValidationError>,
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
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.parameterOrder)).toBe(true);
  }

  function assertValidationError(
    result: Result<ScopedCount, ValidationError>,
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

  function extractWhereClause(sql: string): string {
    const match = sql.match(/\bWHERE\s+([\s\S]+?)(?:\s+ORDER BY|\s+LIMIT|\s+OFFSET|$)/i);
    if (!match) {
      throw new Error(`No WHERE clause found in SQL: ${sql}`);
    }
    return match[1].trim();
  }

  function extractFromTable(sql: string): string {
    const match = sql.match(/\bFROM\s+([\s\S]+?)\s+WHERE\b/i);
    if (!match) {
      throw new Error(`No FROM <table> WHERE pattern found in SQL: ${sql}`);
    }
    return match[1].trim();
  }

  const untypedBuild = (spec: unknown): Result<ScopedCount, ValidationError> =>
    buildScopedCountQuery(spec as ScopedSelectSpec);

  // -------------------------------------------------------------------------
  // Главное требование: условие WHERE в выборке и в счёте совпадает посимвольно
  // -------------------------------------------------------------------------
  describe('Requirement 1 & Gate: WHERE clause character-for-character equivalence with buildScopedSelectQuery', () => {
    it('matches WHERE clause exactly for minimal spec (tenant condition and IS NULL)', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        const selectWhere = extractWhereClause(selectRes.value.sql);
        const countWhere = extractWhereClause(countRes.value.sql);
        expect(countWhere).toBe(selectWhere);
      }
    });

    it('matches WHERE clause exactly with single whereEquals condition', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'total'],
        allowedColumns: ['id', 'total', 'tenant_id', 'status', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(extractWhereClause(countRes.value.sql)).toBe(extractWhereClause(selectRes.value.sql));
      }
    });

    it('matches WHERE clause exactly with multiple whereEquals conditions', () => {
      const spec: ScopedSelectSpec = {
        table: 'invoices',
        columns: ['id', 'amount'],
        allowedColumns: ['id', 'amount', 'tenant_id', 'status', 'currency', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status', 'currency'],
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(extractWhereClause(countRes.value.sql)).toBe(extractWhereClause(selectRes.value.sql));
      }
    });

    it('matches WHERE clause exactly when includeDeleted is true (IS NULL omitted)', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(extractWhereClause(countRes.value.sql)).toBe(extractWhereClause(selectRes.value.sql));
      }
    });

    it('matches WHERE clause exactly when includeDeleted is true with whereEquals', () => {
      const spec: ScopedSelectSpec = {
        table: 'products',
        columns: ['id', 'sku'],
        allowedColumns: ['id', 'sku', 'tenant_id', 'active', 'category', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
        whereEquals: ['active', 'category'],
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(extractWhereClause(countRes.value.sql)).toBe(extractWhereClause(selectRes.value.sql));
      }
    });

    it('matches WHERE clause exactly for schema-qualified table', () => {
      const spec: ScopedSelectSpec = {
        table: 'billing.subscriptions',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'plan', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['plan'],
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(extractWhereClause(countRes.value.sql)).toBe(extractWhereClause(selectRes.value.sql));
      }
    });

    it('matches WHERE clause across combinatorial configurations of whereEquals and includeDeleted', () => {
      const testCases: Array<{
        name: string;
        table: string;
        whereEquals?: readonly string[];
        includeDeleted?: boolean;
      }> = [
        { name: 'no whereEquals, default includeDeleted', table: 'tbl_a' },
        { name: 'empty whereEquals, includeDeleted false', table: 'tbl_b', whereEquals: [], includeDeleted: false },
        { name: 'single whereEquals, includeDeleted false', table: 'tbl_c', whereEquals: ['f1'], includeDeleted: false },
        { name: 'multi whereEquals, default includeDeleted', table: 'schema_x.tbl_d', whereEquals: ['f1', 'f2'] },
        { name: 'multi whereEquals, includeDeleted true', table: 'krona.acc.tbl_e', whereEquals: ['f1', 'f2', 'f3'], includeDeleted: true },
        { name: 'no whereEquals, includeDeleted true', table: 'tbl_f', includeDeleted: true },
      ];

      for (const tc of testCases) {
        const spec: ScopedSelectSpec = {
          table: tc.table,
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at', 'f1', 'f2', 'f3'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: tc.whereEquals,
          includeDeleted: tc.includeDeleted,
        };
        const selectRes = buildScopedSelectQuery(spec);
        const countRes = buildScopedCountQuery(spec);

        expect(isOk(selectRes), `select failed for ${tc.name}`).toBe(true);
        expect(isOk(countRes), `count failed for ${tc.name}`).toBe(true);
        if (isOk(selectRes) && isOk(countRes)) {
          expect(
            extractWhereClause(countRes.value.sql),
            `WHERE mismatch for case: ${tc.name}`,
          ).toBe(extractWhereClause(selectRes.value.sql));
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // Совпадение валидации и экранирования таблицы с buildScopedSelectQuery
  // -------------------------------------------------------------------------
  describe('Gate & Requirement: Table name validation and quoting equivalence with buildScopedSelectQuery', () => {
    it('buildScopedSelectQuery and buildScopedCountQuery behave identically for candidate table names', () => {
      const candidateTableNames = [
        'users',
        'public.users',
        'my_schema.user_accounts',
        'users"bad',
        'sch"ema.tab"le',
        '"quoted".table',
        'схема.таблица',
        'пользователи',
        'café.commandes',
        'krona_prod.public.users',
        'a'.repeat(63),
        '',
        'users; DROP TABLE users',
        'public..users',
        '.users',
        'users.',
        'users\0',
      ];

      for (const tableName of candidateTableNames) {
        const spec: ScopedSelectSpec = {
          table: tableName,
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        };

        const selectRes = buildScopedSelectQuery(spec);
        const countRes = buildScopedCountQuery(spec);

        expect(
          isOk(countRes),
          `count ok status matches select ok status for table "${tableName}"`,
        ).toBe(isOk(selectRes));

        if (isOk(selectRes) && isOk(countRes)) {
          expect(
            extractFromTable(countRes.value.sql),
            `table name in FROM clause should match for "${tableName}"`,
          ).toBe(extractFromTable(selectRes.value.sql));
          expect(
            extractWhereClause(countRes.value.sql),
            `WHERE clause should match for "${tableName}"`,
          ).toBe(extractWhereClause(selectRes.value.sql));
        } else if (!isOk(selectRes) && !isOk(countRes)) {
          expect(countRes.error.code).toBe(selectRes.error.code);
          const countDetails = getFieldAndReason(countRes.error);
          const selectDetails = getFieldAndReason(selectRes.error);
          expect(countDetails, `error details should match for "${tableName}"`).toEqual(selectDetails);
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // parameterOrder и нумерация плейсхолдеров
  // -------------------------------------------------------------------------
  describe('Requirements 4, 5 & Gate: parameterOrder and placeholder numbering equivalence', () => {
    it('returns parameterOrder containing only tenantColumn for query without whereEquals', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(countRes.value.parameterOrder).toEqual(['tenant_id']);
        expect(countRes.value.parameterOrder).toEqual(selectRes.value.parameterOrder);
      }
    });

    it('returns parameterOrder matching start of select parameterOrder for query with whereEquals', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'amount'],
        allowedColumns: ['id', 'amount', 'tenant_id', 'status', 'type', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status', 'type'],
      };
      const selectRes = buildScopedSelectQuery(spec);
      const countRes = buildScopedCountQuery(spec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        expect(countRes.value.parameterOrder).toEqual(['tenant_id', 'status', 'type']);
        expect(countRes.value.parameterOrder).toEqual(selectRes.value.parameterOrder);
      }
    });

    it('matches start of select parameterOrder even when select query has cursor (after) in select spec', () => {
      const selectSpec: ScopedSelectSpec = {
        table: 'records',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at', 'w1', 'c1'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['w1'],
        orderBy: [{ field: 'c1', direction: 'ASC' }, { field: 'id', direction: 'ASC' }],
        after: true,
        uniqueKey: 'id',
        nonNullColumns: ['c1', 'id'],
      };
      // For count, after is stripped / forbidden
      const countSpec: ScopedSelectSpec = {
        table: 'records',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at', 'w1', 'c1'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['w1'],
        orderBy: [{ field: 'c1', direction: 'ASC' }, { field: 'id', direction: 'ASC' }],
      };
      const selectRes = buildScopedSelectQuery(selectSpec);
      const countRes = buildScopedCountQuery(countSpec);

      expect(isOk(selectRes)).toBe(true);
      expect(isOk(countRes)).toBe(true);
      if (isOk(selectRes) && isOk(countRes)) {
        const countParams = countRes.value.parameterOrder;
        const selectParamsPrefix = selectRes.value.parameterOrder.slice(0, countParams.length);
        expect(countParams).toEqual(['tenant_id', 'w1']);
        expect(countParams).toEqual(selectParamsPrefix);
      }
    });

    it('sequences placeholders identically to select ($1 for tenant, $2..$k for whereEquals)', () => {
      const spec: ScopedSelectSpec = {
        table: 'items',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at', 'alpha', 'beta', 'gamma'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['alpha', 'beta', 'gamma'],
      };
      const countRes = buildScopedCountQuery(spec);
      expect(isOk(countRes)).toBe(true);
      if (isOk(countRes)) {
        expect(countRes.value.sql).toBe(
          'SELECT COUNT(*) FROM "items" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "alpha" = $2 AND "beta" = $3 AND "gamma" = $4',
        );
        expect(countRes.value.parameterOrder).toEqual(['tenant_id', 'alpha', 'beta', 'gamma']);
      }
    });

    it('freezes both ScopedCount result and parameterOrder array', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      const res = buildScopedCountQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.parameterOrder)).toBe(true);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Поля представления молча игнорируются
  // -------------------------------------------------------------------------
  describe('Requirement 2 & Gate: presentation fields (columns, orderBy, limit, offset) are silently ignored', () => {
    const baseSpec: ScopedSelectSpec = {
      table: 'users',
      columns: ['id'],
      allowedColumns: ['id', 'name', 'tenant_id', 'status', 'deleted_at', 'created_at'],
      tenantColumn: 'tenant_id',
      deletedAtColumn: 'deleted_at',
      whereEquals: ['status'],
    };

    it('ignores columns differences completely in SQL text and parameterOrder', () => {
      const baseRes = buildScopedCountQuery(baseSpec);
      const specDifferentCols: ScopedSelectSpec = {
        ...baseSpec,
        columns: ['id', 'name', 'created_at'],
      };
      const differentColsRes = buildScopedCountQuery(specDifferentCols);

      expect(isOk(baseRes)).toBe(true);
      expect(isOk(differentColsRes)).toBe(true);
      if (isOk(baseRes) && isOk(differentColsRes)) {
        expect(differentColsRes.value.sql).toBe(baseRes.value.sql);
        expect(differentColsRes.value.parameterOrder).toEqual(baseRes.value.parameterOrder);
      }
    });

    it('ignores orderBy silently in count query SQL text and parameterOrder', () => {
      const baseRes = buildScopedCountQuery(baseSpec);
      const specWithOrder: ScopedSelectSpec = {
        ...baseSpec,
        orderBy: [
          { field: 'created_at', direction: 'DESC' },
          { field: 'id', direction: 'ASC' },
        ],
      };
      const orderRes = buildScopedCountQuery(specWithOrder);

      expect(isOk(baseRes)).toBe(true);
      expect(isOk(orderRes)).toBe(true);
      if (isOk(baseRes) && isOk(orderRes)) {
        expect(orderRes.value.sql).toBe(baseRes.value.sql);
        expect(orderRes.value.parameterOrder).toEqual(baseRes.value.parameterOrder);
        expect(orderRes.value.sql).not.toContain('ORDER BY');
      }
    });

    it('ignores limit silently in count query SQL text and parameterOrder', () => {
      const baseRes = buildScopedCountQuery(baseSpec);
      const specWithLimit: ScopedSelectSpec = {
        ...baseSpec,
        limit: 50,
      };
      const limitRes = buildScopedCountQuery(specWithLimit);

      expect(isOk(baseRes)).toBe(true);
      expect(isOk(limitRes)).toBe(true);
      if (isOk(baseRes) && isOk(limitRes)) {
        expect(limitRes.value.sql).toBe(baseRes.value.sql);
        expect(limitRes.value.parameterOrder).toEqual(baseRes.value.parameterOrder);
        expect(limitRes.value.sql).not.toContain('LIMIT');
      }
    });

    it('ignores offset silently in count query SQL text and parameterOrder', () => {
      const baseRes = buildScopedCountQuery(baseSpec);
      const specWithOffset: ScopedSelectSpec = {
        ...baseSpec,
        offset: 100,
      };
      const offsetRes = buildScopedCountQuery(specWithOffset);

      expect(isOk(baseRes)).toBe(true);
      expect(isOk(offsetRes)).toBe(true);
      if (isOk(baseRes) && isOk(offsetRes)) {
        expect(offsetRes.value.sql).toBe(baseRes.value.sql);
        expect(offsetRes.value.parameterOrder).toEqual(baseRes.value.parameterOrder);
        expect(offsetRes.value.sql).not.toContain('OFFSET');
      }
    });

    it('ignores combined presentation fields (columns, orderBy, limit, offset) silently', () => {
      const baseRes = buildScopedCountQuery(baseSpec);
      const specCombined: ScopedSelectSpec = {
        ...baseSpec,
        columns: ['name', 'status'],
        orderBy: [{ field: 'id', direction: 'ASC' }],
        limit: 20,
        offset: 40,
      };
      const combinedRes = buildScopedCountQuery(specCombined);

      expect(isOk(baseRes)).toBe(true);
      expect(isOk(combinedRes)).toBe(true);
      if (isOk(baseRes) && isOk(combinedRes)) {
        expect(combinedRes.value.sql).toBe(baseRes.value.sql);
        expect(combinedRes.value.parameterOrder).toEqual(baseRes.value.parameterOrder);
        expect(combinedRes.value.sql).not.toMatch(/\b(ORDER BY|LIMIT|OFFSET)\b/);
      }
    });
  });

  // -------------------------------------------------------------------------
  // after: true при счёте — отказ с точными field и reason
  // -------------------------------------------------------------------------
  describe('Requirement 3 & Gate: after rejection in scoped count query', () => {
    it('rejects after: true with { field: "after", reason: "not_supported" }', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        after: true,
      };
      assertValidationError(buildScopedCountQuery(spec), {
        field: 'after',
        reason: 'not_supported',
      });
    });

    it('rejects after: true even when uniqueKey and orderBy are specified', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        orderBy: [{ field: 'id', direction: 'ASC' }],
        after: true,
        uniqueKey: 'id',
      };
      assertValidationError(buildScopedCountQuery(spec), {
        field: 'after',
        reason: 'not_supported',
      });
    });

    it('rejects non-boolean after with { field: "after", reason: "invalid_type" }', () => {
      const nonBooleans = ['cursor_token', 1, 0, {}, [], null];
      for (const val of nonBooleans) {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            after: val,
          }),
          {
            field: 'after',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('accepts after: false without error', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        after: false,
      };
      const res = buildScopedCountQuery(spec);
      expect(isOk(res)).toBe(true);
    });

    it('accepts undefined after without error', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        after: undefined,
      };
      const res = buildScopedCountQuery(spec);
      expect(isOk(res)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Положительные проверки: сравнение строки запроса целиком
  // -------------------------------------------------------------------------
  describe('Gate: Full SQL string verification', () => {
    it('builds minimal count query for unqualified table with tenant and deleted_at IS NULL', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('builds count query for schema-qualified table name', () => {
      const spec: ScopedSelectSpec = {
        table: 'public.employees',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "public"."employees" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('builds count query for 3-part qualified table name', () => {
      const spec: ScopedSelectSpec = {
        table: 'krona_db.billing.invoices',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "krona_db"."billing"."invoices" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('builds count query with camelCase identifiers properly quoted', () => {
      const spec: ScopedSelectSpec = {
        table: 'AppSchema.UserProfiles',
        columns: ['userId'],
        allowedColumns: ['userId', 'tenantId', 'deletedAt', 'userRole'],
        tenantColumn: 'tenantId',
        deletedAtColumn: 'deletedAt',
        whereEquals: ['userRole'],
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "AppSchema"."UserProfiles" WHERE "tenantId" = $1 AND "deletedAt" IS NULL AND "userRole" = $2',
        ['tenantId', 'userRole'],
      );
    });

    it('builds count query with multiple whereEquals conditions', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'amount'],
        allowedColumns: ['id', 'amount', 'tenant_id', 'status', 'channel', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status', 'channel'],
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "orders" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2 AND "channel" = $3',
        ['tenant_id', 'status', 'channel'],
      );
    });
  });

  // -------------------------------------------------------------------------
  // Арендатор обязателен и стоит первым условием
  // -------------------------------------------------------------------------
  describe('Requirement 5 & Gate: tenant column is required and placed first in WHERE', () => {
    it('always places tenantColumn condition as the very first condition in WHERE', () => {
      const spec: ScopedSelectSpec = {
        table: 'items',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at', 'status'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      const res = buildScopedCountQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const where = extractWhereClause(res.value.sql);
        expect(where.startsWith('"tenant_id" = $1')).toBe(true);
      }
    });

    it('rejects missing tenantColumn with { field: "tenantColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'tenantColumn', reason: 'required' },
      );
    });

    it('rejects undefined tenantColumn with { field: "tenantColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: undefined,
        }),
        { field: 'tenantColumn', reason: 'required' },
      );
    });

    it('rejects null tenantColumn with { field: "tenantColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: null,
        }),
        { field: 'tenantColumn', reason: 'required' },
      );
    });

    it('rejects empty string tenantColumn with { field: "tenantColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', '', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: '',
        }),
        { field: 'tenantColumn', reason: 'required' },
      );
    });

    it('rejects whitespace-only tenantColumn with { field: "tenantColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', '   ', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: '   ',
        }),
        { field: 'tenantColumn', reason: 'required' },
      );
    });

    it('rejects non-string tenantColumn with { field: "tenantColumn", reason: "invalid_type" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
          tenantColumn: 12345,
        }),
        { field: 'tenantColumn', reason: 'invalid_type' },
      );
    });

    it('rejects tenantColumn not in allowedColumns with { field: "tenantColumn", reason: "column_not_allowed" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'deleted_at'],
          tenantColumn: 'unknown_tenant',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'tenantColumn', reason: 'column_not_allowed' },
      );
    });

    it('rejects when tenantColumn is duplicated in whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['tenant_id'],
        }),
        { field: 'whereEquals', reason: 'tenant_column_duplicated' },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Мягко удалённые: исключаются по умолчанию, включаются строгим includeDeleted: true
  // -------------------------------------------------------------------------
  describe('Gate: soft-delete filtering (deletedAtColumn and includeDeleted)', () => {
    it('excludes soft-deleted by default (appends "deleted_at" IS NULL)', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('excludes soft-deleted when includeDeleted is explicitly false', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: false,
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('includes soft-deleted when includeDeleted is strictly true (omits IS NULL)', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        includeDeleted: true,
      };
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1',
        ['tenant_id'],
      );
    });

    it('includes soft-deleted with whereEquals when includeDeleted is strictly true', () => {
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
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "status" = $2',
        ['tenant_id', 'status'],
      );
    });

    it('rejects string "true" for includeDeleted with { field: "includeDeleted", reason: "invalid_type" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          includeDeleted: 'true',
        }),
        { field: 'includeDeleted', reason: 'invalid_type' },
      );
    });

    it('rejects non-boolean values for includeDeleted', () => {
      const invalidValues = ['false', 1, 0, {}, [], '1'];
      for (const val of invalidValues) {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
            includeDeleted: val,
          }),
          { field: 'includeDeleted', reason: 'invalid_type' },
        );
      }
    });

    it('rejects missing deletedAtColumn with { field: "deletedAtColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
        }),
        { field: 'deletedAtColumn', reason: 'required' },
      );
    });

    it('rejects undefined deletedAtColumn with { field: "deletedAtColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: undefined,
        }),
        { field: 'deletedAtColumn', reason: 'required' },
      );
    });

    it('rejects null deletedAtColumn with { field: "deletedAtColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: null,
        }),
        { field: 'deletedAtColumn', reason: 'required' },
      );
    });

    it('rejects empty string deletedAtColumn with { field: "deletedAtColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', ''],
          tenantColumn: 'tenant_id',
          deletedAtColumn: '',
        }),
        { field: 'deletedAtColumn', reason: 'required' },
      );
    });

    it('rejects whitespace-only deletedAtColumn with { field: "deletedAtColumn", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', '   '],
          tenantColumn: 'tenant_id',
          deletedAtColumn: '   ',
        }),
        { field: 'deletedAtColumn', reason: 'required' },
      );
    });

    it('rejects non-string deletedAtColumn with { field: "deletedAtColumn", reason: "invalid_type" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 999,
        }),
        { field: 'deletedAtColumn', reason: 'invalid_type' },
      );
    });

    it('rejects deletedAtColumn not in allowedColumns with { field: "deletedAtColumn", reason: "column_not_allowed" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'missing_deleted_at',
        }),
        { field: 'deletedAtColumn', reason: 'column_not_allowed' },
      );
    });

    it('rejects when deletedAtColumn is in whereEquals', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['deleted_at'],
        }),
        { field: 'whereEquals', reason: 'deleted_at_in_where' },
      );
    });
  });

  // -------------------------------------------------------------------------
  // Защита от загрязнения прототипа: чтение только собственных свойств через hasOwnProperty
  // -------------------------------------------------------------------------
  describe('Gate: Object.create prototype property rejection', () => {
    it('rejects spec where all required properties are on prototype', () => {
      const proto = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      const spec = Object.create(proto);
      const res = buildScopedCountQuery(spec);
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
      assertValidationError(buildScopedCountQuery(spec), {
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
      assertValidationError(buildScopedCountQuery(spec), {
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
      assertValidationError(buildScopedCountQuery(spec), {
        field: 'table',
        reason: 'required',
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
      const res = buildScopedCountQuery(spec);
      expect(isErr(res)).toBe(true);
    });

    it('ignores after: true on prototype so count query succeeds without error', () => {
      const proto = { after: true };
      const spec = Object.create(proto);
      Object.assign(spec, {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      });
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });

    it('ignores includeDeleted: true on prototype so deleted_at IS NULL condition is retained', () => {
      const proto = { includeDeleted: true };
      const spec = Object.create(proto);
      Object.assign(spec, {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      });
      assertOk(
        buildScopedCountQuery(spec),
        'SELECT COUNT(*) FROM "users" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        ['tenant_id'],
      );
    });
  });

  // -------------------------------------------------------------------------
  // Валидация входного описания, таблицы и allowedColumns
  // -------------------------------------------------------------------------
  describe('Input validation for spec, table and allowedColumns', () => {
    it('rejects non-object spec with { field: "spec", reason: "invalid_type" }', () => {
      const nonObjects = [null, undefined, 'string', 123, true, []];
      for (const val of nonObjects) {
        assertValidationError(untypedBuild(val), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });

    it('rejects missing table with { field: "table", reason: "required" }', () => {
      assertValidationError(
        untypedBuild({
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'table', reason: 'required' },
      );
    });

    it('rejects empty string table with { field: "identifier", reason: "empty_part" }', () => {
      assertValidationError(
        untypedBuild({
          table: '',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'identifier', reason: 'empty_part' },
      );
    });

    it('rejects non-string table with { field: "table", reason: "invalid_type" }', () => {
      assertValidationError(
        untypedBuild({
          table: 123,
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'table', reason: 'invalid_type' },
      );
    });

    it('rejects invalid table identifier according to quoteQualifiedIdentifier rules', () => {
      const invalidTables = [
        { table: 'users\0', reason: 'invalid_char' },
        { table: 'public..users', reason: 'empty_part' },
        { table: '.users', reason: 'empty_part' },
      ];
      for (const { table, reason } of invalidTables) {
        assertValidationError(
          untypedBuild({
            table,
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'deleted_at'],
            tenantColumn: 'tenant_id',
            deletedAtColumn: 'deleted_at',
          }),
          { field: 'identifier', reason },
        );
      }
    });

    it('accepts table with double quote (users"bad) and escapes identically to select query', () => {
      const spec: ScopedSelectSpec = {
        table: 'users"bad',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };
      const countRes = buildScopedCountQuery(spec);
      const selectRes = buildScopedSelectQuery(spec);

      expect(isOk(countRes)).toBe(true);
      expect(isOk(selectRes)).toBe(true);
      if (isOk(countRes) && isOk(selectRes)) {
        expect(countRes.value.sql).toBe(
          'SELECT COUNT(*) FROM "users""bad" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL',
        );
        expect(extractFromTable(countRes.value.sql)).toBe('"users""bad"');
        expect(extractFromTable(selectRes.value.sql)).toBe('"users""bad"');
        expect(extractFromTable(countRes.value.sql)).toBe(extractFromTable(selectRes.value.sql));
      }
    });

    it('rejects non-array allowedColumns with { field: "allowedColumns", reason: "invalid_type" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: 'not_an_array',
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'allowedColumns', reason: 'invalid_type' },
      );
    });

    it('rejects empty allowedColumns array with { field: "allowedColumns", reason: "empty_columns" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: [],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        }),
        { field: 'allowedColumns', reason: 'empty_columns' },
      );
    });

    it('rejects whereEquals containing non-allowed column with { field: "whereEquals", reason: "column_not_allowed" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['disallowed_col'],
        }),
        { field: 'whereEquals', reason: 'column_not_allowed' },
      );
    });

    it('rejects duplicate columns in whereEquals with { field: "whereEquals", reason: "duplicate_column" }', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: ['status', 'status'],
        }),
        { field: 'whereEquals', reason: 'duplicate_column' },
      );
    });
  });

  // -------------------------------------------------------------------------
  // FND-DB-17 AMEND: Совпадение формы отказа whereEquals с buildScopedSelectQuery
  // -------------------------------------------------------------------------
  describe('Gate & Requirement: whereEquals validation error shape equivalence with buildScopedSelectQuery (FND-DB-17 AMEND)', () => {
    it('buildScopedSelectQuery and buildScopedCountQuery return identical ValidationError (field and reason) for invalid whereEquals', () => {
      const invalidWhereEqualsCases = [
        { name: 'column not in allowedColumns', whereEquals: ['disallowed_col'] },
        { name: 'duplicate column in whereEquals', whereEquals: ['status', 'status'] },
        { name: 'duplicate column across allowed list', whereEquals: ['active', 'status', 'active'] },
        { name: 'non-string number element in whereEquals', whereEquals: [123] },
        { name: 'non-string null element in whereEquals', whereEquals: [null] },
        { name: 'non-string object element in whereEquals', whereEquals: [{}] },
        { name: 'case sensitivity mismatch for column in whereEquals', whereEquals: ['Status'] },
      ];

      for (const tc of invalidWhereEqualsCases) {
        const spec: ScopedSelectSpec = {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'status', 'active', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
          whereEquals: tc.whereEquals as unknown as readonly string[],
        };

        const selectRes = buildScopedSelectQuery(spec);
        const countRes = buildScopedCountQuery(spec);

        expect(isErr(selectRes), `select should fail for ${tc.name}`).toBe(true);
        expect(isErr(countRes), `count should fail for ${tc.name}`).toBe(true);

        if (isErr(selectRes) && isErr(countRes)) {
          expect(selectRes.error).toBeInstanceOf(ValidationError);
          expect(countRes.error).toBeInstanceOf(ValidationError);
          expect(countRes.error.code).toBe(selectRes.error.code);

          const selectDetails = getFieldAndReason(selectRes.error);
          const countDetails = getFieldAndReason(countRes.error);

          expect(selectDetails, `field and reason should match for ${tc.name}`).toEqual(countDetails);
        }
      }
    });
  });

  // -------------------------------------------------------------------------
  // Обратная совместимость с устаревшим buildCountQuery
  // -------------------------------------------------------------------------
  describe('Backward compatibility: legacy buildCountQuery', () => {
    it('remains exported, functional and produces safe count query from CountQuerySpec', () => {
      const spec: CountQuerySpec = {
        table: 'legacy_items',
        allowedColumns: ['id', 'tenant_id', 'deleted_at', 'status'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
        whereEquals: ['status'],
      };
      const res = buildCountQuery(spec);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toBe(
          'SELECT COUNT(*) FROM "legacy_items" WHERE "tenant_id" = $1 AND "deleted_at" IS NULL AND "status" = $2',
        );
      }
    });
  });
});
