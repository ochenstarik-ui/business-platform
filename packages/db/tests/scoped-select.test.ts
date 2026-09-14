import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  buildScopedSelectQuery,
  type ScopedSelect,
  type ScopedSelectSpec,
} from '../src/index.js';

describe('FND-DB-9 — buildScopedSelectQuery: tenant-scoped select query builder', () => {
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

  const untypedBuild = (spec: unknown): Result<ScopedSelect, ValidationError> =>
    buildScopedSelectQuery(spec);

  describe('Requirement 1 & 6: Basic scoped SELECT queries and parameter ordering', () => {
    it('builds minimal scoped query with only tenant condition (WHERE "tenant_id" = $1)', () => {
      const spec: ScopedSelectSpec = {
        table: 'users',
        columns: ['id', 'name'],
        allowedColumns: ['id', 'name', 'tenant_id'],
        tenantColumn: 'tenant_id',
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "name" FROM "users" WHERE "tenant_id" = $1',
        ['tenant_id'],
      );
    });

    it('builds scoped query with one whereEquals condition starting placeholder after tenant ($2)', () => {
      const spec: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'total_cents'],
        allowedColumns: ['id', 'total_cents', 'tenant_id', 'status'],
        tenantColumn: 'tenant_id',
        whereEquals: ['status'],
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "total_cents" FROM "orders" WHERE "tenant_id" = $1 AND "status" = $2',
        ['tenant_id', 'status'],
      );
    });

    it('builds scoped query with multiple whereEquals conditions numbered sequentially ($2, $3)', () => {
      const spec: ScopedSelectSpec = {
        table: 'invoices',
        columns: ['id', 'number'],
        allowedColumns: ['id', 'number', 'org_id', 'currency', 'state'],
        tenantColumn: 'org_id',
        whereEquals: ['currency', 'state'],
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "number" FROM "invoices" WHERE "org_id" = $1 AND "currency" = $2 AND "state" = $3',
        ['org_id', 'currency', 'state'],
      );
    });

    it('preserves whereEquals order in parameterOrder and in SQL WHERE clause', () => {
      const spec1: ScopedSelectSpec = {
        table: 'items',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'a', 'b', 'c'],
        tenantColumn: 'tenant_id',
        whereEquals: ['c', 'a', 'b'],
      };
      assertOk(
        buildScopedSelectQuery(spec1),
        'SELECT "id" FROM "items" WHERE "tenant_id" = $1 AND "c" = $2 AND "a" = $3 AND "b" = $4',
        ['tenant_id', 'c', 'a', 'b'],
      );
    });

    it('supports full query with orderBy, limit and offset', () => {
      const spec: ScopedSelectSpec = {
        table: 'documents',
        columns: ['id', 'title'],
        allowedColumns: ['id', 'title', 'company_id', 'status', 'created_at'],
        tenantColumn: 'company_id',
        whereEquals: ['status'],
        orderBy: [{ field: 'created_at', direction: 'DESC' }],
        limit: 25,
        offset: 50,
      };
      assertOk(
        buildScopedSelectQuery(spec),
        'SELECT "id", "title" FROM "documents" WHERE "company_id" = $1 AND "status" = $2 ORDER BY "created_at" DESC LIMIT 25 OFFSET 50',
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id', ''],
          tenantColumn: '',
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id'],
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
          allowedColumns: ['id', 'name'],
          tenantColumn: 'tenant_id',
        }),
        {
          field: ['tenantColumn', 'column'],
          reason: 'column_not_allowed',
        },
      );
    });

    it('is case-sensitive when checking tenantColumn against allowedColumns', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'TENANT_ID',
        }),
        {
          field: ['tenantColumn', 'column'],
          reason: 'column_not_allowed',
        },
      );

      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'TENANT_ID'],
          tenantColumn: 'tenant_id',
        }),
        {
          field: ['tenantColumn', 'column'],
          reason: 'column_not_allowed',
        },
      );
    });
  });

  describe('Requirement 5: tenantColumn duplicated in whereEquals', () => {
    it('rejects when tenantColumn is directly in whereEquals as the only condition', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          whereEquals: ['tenant_id'],
        }),
        {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        },
      );
    });

    it('rejects when tenantColumn is in whereEquals after another condition', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status'],
          tenantColumn: 'tenant_id',
          whereEquals: ['status', 'tenant_id'],
        }),
        {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        },
      );
    });

    it('rejects when tenantColumn is in whereEquals before another condition', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status'],
          tenantColumn: 'tenant_id',
          whereEquals: ['tenant_id', 'status'],
        }),
        {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        },
      );
    });

    it('rejects when tenantColumn is in whereEquals surrounded by other conditions', () => {
      assertValidationError(
        untypedBuild({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'status', 'role'],
          tenantColumn: 'tenant_id',
          whereEquals: ['status', 'tenant_id', 'role'],
        }),
        {
          field: 'whereEquals',
          reason: 'tenant_column_duplicated',
        },
      );
    });
  });

  describe('Requirement 7: WHERE clause is ALWAYS present', () => {
    it('includes WHERE when whereEquals is undefined', () => {
      const res = buildScopedSelectQuery({
        table: 'accounts',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: undefined,
      });
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.sql).toContain('WHERE "tenant_id" = $1');
        expect(res.value.parameterOrder).toEqual(['tenant_id']);
      }
    });

    it('includes WHERE when whereEquals is empty array', () => {
      const res = buildScopedSelectQuery({
        table: 'accounts',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id'],
        tenantColumn: 'tenant_id',
        whereEquals: [],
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
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
        });
        assertOk(
          res,
          'SELECT "id" FROM "billing"."invoices" WHERE "tenant_id" = $1',
          ['tenant_id'],
        );
      });

      it('quotes 3-part qualified table names', () => {
        const res = buildScopedSelectQuery({
          table: 'krona.billing.invoices',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
        });
        assertOk(
          res,
          'SELECT "id" FROM "krona"."billing"."invoices" WHERE "tenant_id" = $1',
          ['tenant_id'],
        );
      });

      it('rejects empty table name', () => {
        assertValidationError(
          untypedBuild({
            table: '',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
        });
        assertOk(
          res,
          'SELECT "id", "tenant_id" FROM "users" WHERE "tenant_id" = $1',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
            whereEquals: ['disallowed_col'],
          }),
          {
            reason: 'field_not_allowed',
          },
        );
      });

      it('rejects duplicate columns in whereEquals', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id', 'status'],
            tenantColumn: 'tenant_id',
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
          allowedColumns: ['id', 'tenant_id', 'name'],
          tenantColumn: 'tenant_id',
          orderBy: [{ field: 'name' }],
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 ORDER BY "name" ASC',
          ['tenant_id'],
        );
      });

      it('adds ORDER BY with explicit DESC direction', () => {
        const res = buildScopedSelectQuery({
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'created_at'],
          tenantColumn: 'tenant_id',
          orderBy: [{ field: 'created_at', direction: 'DESC' }],
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 ORDER BY "created_at" DESC',
          ['tenant_id'],
        );
      });

      it('rejects orderBy column not in allowedColumns', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
          allowedColumns: ['id', 'tenant_id'],
          tenantColumn: 'tenant_id',
          limit: 10,
          offset: 20,
        });
        assertOk(
          res,
          'SELECT "id" FROM "users" WHERE "tenant_id" = $1 LIMIT 10 OFFSET 20',
          ['tenant_id'],
        );
      });

      it('rejects negative limit', () => {
        assertValidationError(
          untypedBuild({
            table: 'users',
            columns: ['id'],
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
            allowedColumns: ['id', 'tenant_id'],
            tenantColumn: 'tenant_id',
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
        allowedColumns: ['id'],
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

  describe('Requirement 10: Immutability, freezing and no throws', () => {
    it('freezes the returned ScopedSelect object and parameterOrder array', () => {
      const res = buildScopedSelectQuery({
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'status'],
        tenantColumn: 'tenant_id',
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
      const allowedColumns = ['id', 'name', 'tenant_id', 'status'];
      const whereEquals = ['status'];
      const orderBy = [{ field: 'id', direction: 'ASC' as const }];

      const spec: ScopedSelectSpec = {
        table: 'users',
        columns,
        allowedColumns,
        tenantColumn: 'tenant_id',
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
        { table: 'users', columns: ['id'], allowedColumns: ['id'], tenantColumn: 'id', whereEquals: null },
        { table: 'users', columns: ['id'], allowedColumns: ['id'], tenantColumn: 'id', orderBy: [{ field: 'not_allowed' }] },
      ];

      for (const input of evilInputs) {
        expect(() => untypedBuild(input)).not.toThrow();
        const res = untypedBuild(input);
        expect(isErr(res)).toBe(true);
      }
    });
  });

  describe('Invariant Gate: Tenant column condition cannot be bypassed', () => {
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
          it(`guarantees tenant condition is present and first for combination: ${w.name}, ${o.name}, ${p.name}`, () => {
            const res = buildScopedSelectQuery({
              table: 'audit_logs',
              columns: ['id'],
              allowedColumns: ['id', 'tenant_id', 'status', 'category'],
              tenantColumn: 'tenant_id',
              whereEquals: w.whereEquals,
              orderBy: o.orderBy,
              limit: p.limit,
              offset: p.offset,
            });

            expect(isOk(res)).toBe(true);
            if (isOk(res)) {
              // Must have WHERE
              expect(res.value.sql).toMatch(/\bWHERE\b/);
              // Tenant condition must be first in WHERE with placeholder $1
              expect(res.value.sql).toMatch(/WHERE\s+"tenant_id"\s*=\s*\$1(\s+AND\s+|\s+ORDER\s+BY|\s+LIMIT|\s+OFFSET|$)/);
              // parameterOrder must begin with tenantColumn
              expect(res.value.parameterOrder[0]).toBe('tenant_id');
              // Number of placeholders matches parameterOrder length
              const placeholders = res.value.sql.match(/\$\d+/g) ?? [];
              expect(placeholders.length).toBe(res.value.parameterOrder.length);
            }
          });
        }
      }
    }
  });
});
