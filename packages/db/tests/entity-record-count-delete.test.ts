import { describe, it, expect, vi } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildEntityRecordCount,
  buildEntityRecordDelete,
  buildEntityRecordSelect,
  type EntityRecordCountSpec,
  type EntityRecordDeleteSpec,
  type EntityRecordSelectSpec,
  type EntityRecordWrite,
} from '../src/index.js';
import * as scopedCountModule from '../src/scoped-count.js';
import * as softDeleteModule from '../src/soft-delete.js';
import { validatePlaceholders } from '../src/entity-record-count-delete.js';

describe('FND-DB-24 — buildEntityRecordCount & buildEntityRecordDelete', () => {
  function assertOk(
    result: Result<EntityRecordWrite, ValidationError>,
  ): EntityRecordWrite {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.values)).toBe(true);
    return result.value;
  }

  function assertValidationError(
    result: Result<EntityRecordWrite, ValidationError>,
    expectedDetails: { readonly field?: string; readonly reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expectedDetails)}), got Ok: ${JSON.stringify(
          (result as { value: unknown }).value,
        )}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details).toEqual(expectedDetails);
  }

  function assertParameterPlaceholdersMatch(
    sql: string,
    values: readonly unknown[],
  ): void {
    const matches = [...sql.matchAll(/\$(\d+)/g)];
    expect(matches.length).toBe(values.length);
    const indices = matches.map((m) => parseInt(m[1]!, 10));
    for (let i = 0; i < indices.length; i++) {
      expect(indices[i]).toBe(i + 1);
    }
  }

  function extractWhereClause(sql: string): string {
    const match = sql.match(/\bWHERE\s+([\s\S]+?)(?:\s+ORDER BY|\s+LIMIT|\s+OFFSET|$)/i);
    if (!match) {
      throw new Error(`No WHERE clause found in SQL: ${sql}`);
    }
    return match[1]!.trim();
  }

  const baseCountSpec: EntityRecordCountSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
  };

  const baseDeleteSpec: EntityRecordDeleteSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
    id: 'rec_01j7xyz',
  };

  // =========================================================================
  // 1. buildEntityRecordCount Tests
  // =========================================================================
  describe('buildEntityRecordCount', () => {
    describe('Requirement 4 & 5: Spec, Tenant and EntityType validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [
          null,
          undefined,
          123,
          'SELECT COUNT(*)',
          true,
          false,
          [],
          [1, 2],
          Symbol('spec'),
        ];
        for (const bad of badSpecs) {
          assertValidationError(buildEntityRecordCount(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or invalid tenantId with invalid_type', () => {
        const badTenantIds = [
          undefined,
          null,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('tenant'),
        ];
        for (const bad of badTenantIds) {
          assertValidationError(
            buildEntityRecordCount({
              ...baseCountSpec,
              tenantId: bad as unknown as string,
            }),
            {
              field: 'tenantId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects missing or invalid entityTypeId with invalid_type', () => {
        const badEntityTypes = [
          undefined,
          null,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('type'),
        ];
        for (const bad of badEntityTypes) {
          assertValidationError(
            buildEntityRecordCount({
              ...baseCountSpec,
              entityTypeId: bad as unknown as string,
            }),
            {
              field: 'entityTypeId',
              reason: 'invalid_type',
            },
          );
        }
      });
    });

    describe('Requirement 1 & 2: Query structure, soft delete, and parameterization', () => {
      it('builds minimal count query with tenant isolation, entity type, and soft delete check', () => {
        const res = buildEntityRecordCount(baseCountSpec);
        const val = assertOk(res);

        // SQL must count rows from entity_records
        expect(val.sql).toMatch(/^SELECT\s+count\(\*\)\s+FROM\s+"entity_records"/i);

        // Tenant condition must be present
        expect(val.sql).toContain('"tenant_id" = $1');

        // Entity type condition must be present
        expect(val.sql).toContain('"entity_type_id" = $2');

        // Requirement 2: Must exclude deleted records via deleted_at IS NULL
        expect(val.sql).toContain('"deleted_at" IS NULL');

        // Values must contain tenantId and entityTypeId in order
        expect(val.values).toEqual(['tenant_01j7abc', 'customer_entity']);

        // Parameter placeholders strictly match
        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('freezes both the result object and the values array', () => {
        const res = buildEntityRecordCount(baseCountSpec);
        const val = assertOk(res);
        expect(Object.isFrozen(val)).toBe(true);
        expect(Object.isFrozen(val.values)).toBe(true);
      });
    });

    describe('Requirement 1: Custom field filtering via buildJsonbFieldWhere', () => {
      it('builds count query with single JSONB custom field filter', () => {
        const spec: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [{ key: 'status', op: 'eq', value: 'active' }],
        };
        const val = assertOk(buildEntityRecordCount(spec));

        // Key 'status' must NOT be in SQL text directly (parameterized via buildJsonbFieldWhere)
        expect(val.sql).not.toContain("'status'");
        expect(val.sql).not.toContain('status =');
        expect(val.sql).toContain('"fields" ->> $3');
        expect(val.sql).toContain('$4');

        // Values array must contain tenant, entityType, filterKey, filterValue
        expect(val.values).toEqual([
          'tenant_01j7abc',
          'customer_entity',
          'status',
          'active',
        ]);

        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('builds count query with multiple custom field filters and different operators', () => {
        const spec: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [
            { key: 'status', op: '=', value: 'active' },
            { key: 'priority', op: '>', value: 5 },
            { key: 'is_vip', op: '!=', value: false },
          ],
        };
        const val = assertOk(buildEntityRecordCount(spec));

        expect(val.values).toEqual([
          'tenant_01j7abc',
          'customer_entity',
          'status',
          'active',
          'priority',
          5,
          'is_vip',
          false,
        ]);

        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('supports alias operators: eq, neq, gt, gte, lt, lte, =, !=, <>, >, >=, <, <=', () => {
        const operators = [
          { op: 'eq', expectedSqlOp: '=' },
          { op: '=', expectedSqlOp: '=' },
          { op: 'neq', expectedSqlOp: '!=' },
          { op: '!=', expectedSqlOp: '!=' },
          { op: '<>', expectedSqlOp: '!=' },
          { op: 'gt', expectedSqlOp: '>' },
          { op: '>', expectedSqlOp: '>' },
          { op: 'gte', expectedSqlOp: '>=' },
          { op: '>=', expectedSqlOp: '>=' },
          { op: 'lt', expectedSqlOp: '<' },
          { op: '<', expectedSqlOp: '<' },
          { op: 'lte', expectedSqlOp: '<=' },
          { op: '<=', expectedSqlOp: '<=' },
        ];

        for (const { op, expectedSqlOp } of operators) {
          const spec: EntityRecordCountSpec = {
            ...baseCountSpec,
            filters: [{ key: 'score', op, value: 100 }],
          };
          const val = assertOk(buildEntityRecordCount(spec));
          expect(val.sql).toContain(`"fields" ->> $3 ${expectedSqlOp} $4`);
          assertParameterPlaceholdersMatch(val.sql, val.values);
        }
      });

      it('supports filter with field or fieldKey property alias', () => {
        const spec1: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [{ field: 'status', op: 'eq', value: 'active' }],
        };
        const val1 = assertOk(buildEntityRecordCount(spec1));
        expect(val1.values).toContain('status');

        const spec2: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [{ fieldKey: 'status', op: 'eq', value: 'active' }],
        };
        const val2 = assertOk(buildEntityRecordCount(spec2));
        expect(val2.values).toContain('status');
      });

      it('rejects unsupported filter operator', () => {
        const spec: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [{ key: 'status', op: 'LIKE', value: '%act%' }],
        };
        const res = buildEntityRecordCount(spec);
        expect(isErr(res)).toBe(true);
      });

      it('rejects invalid custom field key format in filter', () => {
        const badKeys = ['1_invalid', 'bad-key', 'key.with.dot', 'key with space', ''];
        for (const badKey of badKeys) {
          const spec: EntityRecordCountSpec = {
            ...baseCountSpec,
            filters: [{ key: badKey, op: 'eq', value: 'val' }],
          };
          const res = buildEntityRecordCount(spec);
          expect(isErr(res)).toBe(true);
        }
      });

      it('enforces customFieldKeys whitelist when provided', () => {
        const spec: EntityRecordCountSpec = {
          ...baseCountSpec,
          customFieldKeys: ['allowed_key'],
          filters: [{ key: 'disallowed_key', op: 'eq', value: 'val' }],
        };
        const res = buildEntityRecordCount(spec);
        expect(isErr(res)).toBe(true);
      });
    });

    describe('Criterion 6: WHERE clause selection equivalence with buildEntityRecordSelect', () => {
      it('generates identical selection conditions as buildEntityRecordSelect for minimal spec', () => {
        const selectSpec: EntityRecordSelectSpec = {
          tenantId: 'tenant_shared_123',
          entityTypeId: 'invoice_record',
          systemColumns: ['id'],
          customFieldKeys: [],
        };
        const countSpec: EntityRecordCountSpec = {
          tenantId: 'tenant_shared_123',
          entityTypeId: 'invoice_record',
        };

        const selectRes = assertOk(buildEntityRecordSelect(selectSpec) as unknown as Result<EntityRecordWrite, ValidationError>);
        const countRes = assertOk(buildEntityRecordCount(countSpec));

        const selectWhere = extractWhereClause(selectRes.sql);
        const countWhere = extractWhereClause(countRes.sql);

        expect(countWhere).toBe(selectWhere);
        expect(countRes.values).toEqual(selectRes.values);
      });

      it('generates identical selection conditions as buildEntityRecordSelect with custom field filters', () => {
        const filters = [
          { key: 'status', op: 'eq' as const, value: 'paid' },
          { key: 'tier', op: 'gte' as const, value: 2 },
        ];
        const selectSpec: EntityRecordSelectSpec = {
          tenantId: 'tenant_shared_123',
          entityTypeId: 'invoice_record',
          systemColumns: ['id'],
          customFieldKeys: ['status', 'tier'],
          filters,
        };
        const countSpec: EntityRecordCountSpec = {
          tenantId: 'tenant_shared_123',
          entityTypeId: 'invoice_record',
          filters,
        };

        const selectRes = assertOk(buildEntityRecordSelect(selectSpec) as unknown as Result<EntityRecordWrite, ValidationError>);
        const countRes = assertOk(buildEntityRecordCount(countSpec));

        const selectWhere = extractWhereClause(selectRes.sql);
        const countWhere = extractWhereClause(countRes.sql);

        expect(countWhere).toBe(selectWhere);
        expect(countRes.values).toEqual(selectRes.values);
      });

      it('rejects select spec missing customFieldKeys or systemColumns with invalid_type (guard against public wrapper re-emergence)', () => {
        const specWithoutWhitelist = {
          tenantId: 'tenant_shared_123',
          entityTypeId: 'invoice_record',
          filters: [{ key: 'secret_salary', op: 'eq', value: '1000' }],
        };
        const res = buildEntityRecordSelect(specWithoutWhitelist as unknown as EntityRecordSelectSpec);
        assertValidationError(res as unknown as Result<EntityRecordWrite, ValidationError>, {
          field: 'systemColumns',
          reason: 'invalid_type',
        });
      });
    });

    describe('Criterion 7: SQL Injection prevention in count query', () => {
      it('prevents SQL injection in filter values via parameterization', () => {
        const injectionValue = "'; DROP TABLE entity_records; SELECT '1";
        const spec: EntityRecordCountSpec = {
          ...baseCountSpec,
          filters: [{ key: 'notes', op: 'eq', value: injectionValue }],
        };
        const val = assertOk(buildEntityRecordCount(spec));

        expect(val.sql).not.toContain('DROP TABLE');
        expect(val.sql).not.toContain("SELECT '1");
        expect(val.sql).not.toContain(';');
        expect(val.values).toContain(injectionValue);
        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('prevents SQL injection in filter keys by rejecting invalid identifier characters', () => {
        const maliciousKeys = [
          "notes'; DROP TABLE entity_records; --",
          "key' OR '1'='1",
          'key" = "injected"',
        ];
        for (const badKey of maliciousKeys) {
          const spec: EntityRecordCountSpec = {
            ...baseCountSpec,
            filters: [{ key: badKey, op: 'eq', value: 'test' }],
          };
          const res = buildEntityRecordCount(spec);
          expect(isErr(res)).toBe(true);
        }
      });

      it('safely parameterizes tenantId and entityTypeId containing SQL injection strings', () => {
        const spec: EntityRecordCountSpec = {
          tenantId: "tenant' OR '1'='1",
          entityTypeId: "type'; DROP TABLE entity_records; --",
        };
        const val = assertOk(buildEntityRecordCount(spec));

        expect(val.sql).not.toContain('DROP TABLE');
        expect(val.sql).not.toContain("'1'='1'");
        expect(val.values[0]).toBe("tenant' OR '1'='1");
        expect(val.values[1]).toBe("type'; DROP TABLE entity_records; --");
        assertParameterPlaceholdersMatch(val.sql, val.values);
      });
    });

    describe('Requirement 8: Propagation of nested builder errors in count', () => {
      it('propagates error from buildScopedCountQuery unmodified', () => {
        const spy = vi.spyOn(scopedCountModule, 'buildScopedCountQuery').mockReturnValueOnce({
          ok: false,
          error: new ValidationError({ field: 'table', reason: 'invalid_table' }),
        } as unknown as Result<scopedCountModule.ScopedCount, ValidationError>);

        const res = buildEntityRecordCount(baseCountSpec);
        spy.mockRestore();

        assertValidationError(res, { field: 'table', reason: 'invalid_table' });
      });
    });
  });

  // =========================================================================
  // 2. buildEntityRecordDelete Tests
  // =========================================================================
  describe('buildEntityRecordDelete', () => {
    describe('Requirement 4, 5 & 6: Spec, Tenant, EntityType, and ID validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [
          null,
          undefined,
          123,
          'DELETE FROM entity_records',
          true,
          false,
          [],
          [1, 2],
          Symbol('spec'),
        ];
        for (const bad of badSpecs) {
          assertValidationError(buildEntityRecordDelete(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or invalid tenantId with invalid_type', () => {
        const badTenantIds = [
          undefined,
          null,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('tenant'),
        ];
        for (const bad of badTenantIds) {
          assertValidationError(
            buildEntityRecordDelete({
              ...baseDeleteSpec,
              tenantId: bad as unknown as string,
            }),
            {
              field: 'tenantId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects missing or invalid entityTypeId with invalid_type', () => {
        const badEntityTypes = [
          undefined,
          null,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('type'),
        ];
        for (const bad of badEntityTypes) {
          assertValidationError(
            buildEntityRecordDelete({
              ...baseDeleteSpec,
              entityTypeId: bad as unknown as string,
            }),
            {
              field: 'entityTypeId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects missing or invalid record id with invalid_type', () => {
        const badIds = [
          undefined,
          null,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('id'),
        ];
        for (const bad of badIds) {
          assertValidationError(
            buildEntityRecordDelete({
              ...baseDeleteSpec,
              id: bad as unknown as string,
            }),
            {
              field: 'id',
              reason: 'invalid_type',
            },
          );
        }
      });
    });

    describe('Requirement 3: Soft delete query structure and values ordering', () => {
      it('builds soft delete query (UPDATE, NOT DELETE) setting deleted_at', () => {
        const val = assertOk(buildEntityRecordDelete(baseDeleteSpec));

        // Requirement 3: MUST be UPDATE, never DELETE
        expect(val.sql.startsWith('UPDATE ')).toBe(true);
        expect(val.sql).not.toContain('DELETE FROM');

        // Target table
        expect(val.sql).toContain('"entity_records"');

        // SET deleted_at
        expect(val.sql).toContain('SET "deleted_at" = $1');

        // WHERE conditions: tenant_id, id, entity_type_id
        expect(val.sql).toContain('"tenant_id" = $2');
        expect(val.sql).toContain('"id" = $3');
        expect(val.sql).toContain('"entity_type_id" = $4');

        // Parameter order: deleted_at, tenant_id, id, entity_type_id
        expect(val.values.length).toBe(4);
        expect(typeof val.values[0] === 'string' || val.values[0] instanceof Date).toBe(true);
        expect(val.values[1]).toBe('tenant_01j7abc');
        expect(val.values[2]).toBe('rec_01j7xyz');
        expect(val.values[3]).toBe('customer_entity');

        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('uses explicit deletedAt timestamp when provided in spec', () => {
        const customDeletedAt = '2026-09-17T12:00:00.000Z';
        const spec: EntityRecordDeleteSpec = {
          ...baseDeleteSpec,
          deletedAt: customDeletedAt,
        };
        const val = assertOk(buildEntityRecordDelete(spec));

        expect(val.values[0]).toBe(customDeletedAt);
        expect(val.values[1]).toBe('tenant_01j7abc');
        expect(val.values[2]).toBe('rec_01j7xyz');
        expect(val.values[3]).toBe('customer_entity');

        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('supports returning clause in delete query', () => {
        const spec: EntityRecordDeleteSpec = {
          ...baseDeleteSpec,
          returning: ['id', 'deleted_at'],
        };
        const val = assertOk(buildEntityRecordDelete(spec));

        expect(val.sql).toContain('RETURNING "id", "deleted_at"');
        assertParameterPlaceholdersMatch(val.sql, val.values);
      });

      it('freezes both the result object and the values array', () => {
        const val = assertOk(buildEntityRecordDelete(baseDeleteSpec));
        expect(Object.isFrozen(val)).toBe(true);
        expect(Object.isFrozen(val.values)).toBe(true);
      });
    });

    describe('Criterion 7: SQL Injection prevention in delete query', () => {
      it('safely parameterizes id, tenantId, and entityTypeId containing malicious SQL', () => {
        const spec: EntityRecordDeleteSpec = {
          tenantId: "tenant' OR '1'='1",
          entityTypeId: "type'; DROP TABLE entity_records; --",
          id: "rec'; UPDATE users SET role='admin'; --",
        };
        const val = assertOk(buildEntityRecordDelete(spec));

        expect(val.sql).not.toContain('DROP TABLE');
        expect(val.sql).not.toContain('UPDATE users');
        expect(val.sql).not.toContain("'1'='1'");

        expect(val.values[1]).toBe("tenant' OR '1'='1");
        expect(val.values[2]).toBe("rec'; UPDATE users SET role='admin'; --");
        expect(val.values[3]).toBe("type'; DROP TABLE entity_records; --");

        assertParameterPlaceholdersMatch(val.sql, val.values);
      });
    });

    describe('Requirement 8: Propagation of nested builder errors in delete', () => {
      it('propagates error from buildSoftDeleteQuery unmodified', () => {
        const spy = vi.spyOn(softDeleteModule, 'buildSoftDeleteQuery').mockReturnValueOnce({
          ok: false,
          error: new ValidationError({ field: 'table', reason: 'invalid_table' }),
        } as unknown as Result<softDeleteModule.SoftDelete, ValidationError>);

        const res = buildEntityRecordDelete(baseDeleteSpec);
        spy.mockRestore();

        assertValidationError(res, { field: 'table', reason: 'invalid_table' });
      });
    });
  });

  // =========================================================================
  // 3. Acceptance Criteria & Mutation Guards Verification
  // =========================================================================
  describe('Acceptance Criteria: 9 Mandatory Mutation Guards', () => {
    // 1. условие по арендатору перестало добавляться при счёте
    it('guard 1: count query must have tenant condition in SQL and values (mutation: условие по арендатору перестало добавляться при счёте)', () => {
      const val = assertOk(buildEntityRecordCount(baseCountSpec));
      const whereClause = extractWhereClause(val.sql);
      expect(whereClause).toMatch(/"tenant_id"\s*=\s*\$1/);
      expect(val.values[0]).toBe('tenant_01j7abc');
    });

    // 2. условие по арендатору перестало добавляться при удалении
    it('guard 2: delete query must have tenant condition in SQL and values (mutation: условие по арендатору перестало добавляться при удалении)', () => {
      const val = assertOk(buildEntityRecordDelete(baseDeleteSpec));
      const whereClause = extractWhereClause(val.sql);
      expect(whereClause).toMatch(/"tenant_id"\s*=\s*\$2/);
      expect(val.values[1]).toBe('tenant_01j7abc');
    });

    // 3. счёт перестал отсекать удалённые — считает вместе с помеченными удалёнными
    it('guard 3: count query must enforce deleted_at IS NULL (mutation: счёт перестал отсекать удалённые)', () => {
      const val = assertOk(buildEntityRecordCount(baseCountSpec));
      const whereClause = extractWhereClause(val.sql);
      expect(whereClause).toContain('"deleted_at" IS NULL');
    });

    // 4. тип сущности перестал быть обязательным
    it('guard 4: entityTypeId is strictly required in both count and delete (mutation: тип сущности перестал быть обязательным)', () => {
      assertValidationError(
        buildEntityRecordCount({ tenantId: 't1' }),
        { field: 'entityTypeId', reason: 'invalid_type' },
      );
      assertValidationError(
        buildEntityRecordDelete({ tenantId: 't1', id: 'rec1' }),
        { field: 'entityTypeId', reason: 'invalid_type' },
      );

      const countVal = assertOk(buildEntityRecordCount(baseCountSpec));
      expect(extractWhereClause(countVal.sql)).toMatch(/"entity_type_id"\s*=\s*\$2/);
      expect(countVal.values[1]).toBe('customer_entity');

      const deleteVal = assertOk(buildEntityRecordDelete(baseDeleteSpec));
      expect(extractWhereClause(deleteVal.sql)).toMatch(/"entity_type_id"\s*=\s*\$4/);
      expect(deleteVal.values[3]).toBe('customer_entity');
    });

    // 5. удаление стало жёстким вместо мягкого
    it('guard 5: delete must be soft UPDATE setting deleted_at, NEVER DELETE FROM (mutation: удаление стало жёстким вместо мягкого)', () => {
      const val = assertOk(buildEntityRecordDelete(baseDeleteSpec));
      expect(val.sql).toMatch(/^UPDATE\s+"entity_records"\s+SET\s+"deleted_at"\s*=\s*\$1/i);
      expect(val.sql).not.toMatch(/\bDELETE\b/i);
    });

    // 6. удаление перестало требовать опознавателя записи
    it('guard 6: record id is strictly required in delete (mutation: удаление перестало требовать опознавателя записи)', () => {
      assertValidationError(
        buildEntityRecordDelete({ tenantId: 't1', entityTypeId: 'e1' }),
        { field: 'id', reason: 'invalid_type' },
      );
      assertValidationError(
        buildEntityRecordDelete({ tenantId: 't1', entityTypeId: 'e1', id: '' }),
        { field: 'id', reason: 'invalid_type' },
      );

      const val = assertOk(buildEntityRecordDelete(baseDeleteSpec));
      expect(extractWhereClause(val.sql)).toMatch(/"id"\s*=\s*\$3/);
      expect(val.values[2]).toBe('rec_01j7xyz');
    });

    // 7. ключ кастомного поля в условиях счёта подставляется в текст вместо параметра
    it('guard 7: custom field key in count must be parameterized via buildJsonbFieldWhere, NEVER in SQL text (mutation: ключ кастомного поля подставляется в текст)', () => {
      const spec: EntityRecordCountSpec = {
        ...baseCountSpec,
        filters: [{ key: 'arbitrary_custom_metric', op: 'eq', value: 42 }],
      };
      const val = assertOk(buildEntityRecordCount(spec));

      // Key must not appear directly in SQL
      expect(val.sql).not.toContain('arbitrary_custom_metric');
      expect(val.sql).toContain('"fields" ->> $3');
      expect(val.values[2]).toBe('arbitrary_custom_metric');
      expect(val.values[3]).toBe(42);
    });

    // 8. число мест параметров разошлось с длиной списка значений
    it('guard 8: placeholder count and 1..N continuous numbering strictly match values length (mutation: число мест разошлось)', () => {
      // Config A: base count
      const c1 = assertOk(buildEntityRecordCount(baseCountSpec));
      assertParameterPlaceholdersMatch(c1.sql, c1.values);

      // Config B: count with 1 filter
      const c2 = assertOk(
        buildEntityRecordCount({
          ...baseCountSpec,
          filters: [{ key: 'f1', op: 'eq', value: 'v1' }],
        }),
      );
      assertParameterPlaceholdersMatch(c2.sql, c2.values);

      // Config C: count with 3 filters
      const c3 = assertOk(
        buildEntityRecordCount({
          ...baseCountSpec,
          filters: [
            { key: 'f1', op: '=', value: 'v1' },
            { key: 'f2', op: '>', value: 10 },
            { key: 'f3', op: '<=', value: 99 },
          ],
        }),
      );
      assertParameterPlaceholdersMatch(c3.sql, c3.values);

      // Config D: base delete
      const d1 = assertOk(buildEntityRecordDelete(baseDeleteSpec));
      assertParameterPlaceholdersMatch(d1.sql, d1.values);

      // Config E: delete with returning
      const d2 = assertOk(
        buildEntityRecordDelete({
          ...baseDeleteSpec,
          returning: ['id', 'deleted_at'],
        }),
      );
      assertParameterPlaceholdersMatch(d2.sql, d2.values);
    });

    it('guard 8 (count): rejects count with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при счёте)', () => {
      const spy = vi.spyOn(scopedCountModule, 'buildScopedCountQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT count(*)::bigint AS count FROM "entity_records" WHERE "tenant_id" = $1 AND "entity_type_id" = $2 AND $3',
          parameterOrder: ['tenant_id', 'entity_type_id'],
        } as unknown as scopedCountModule.ScopedCount,
      });
      try {
        const res = buildEntityRecordCount(baseCountSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 8 (delete): rejects delete with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при удалении)', () => {
      const spy = vi.spyOn(softDeleteModule, 'buildSoftDeleteQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'UPDATE "entity_records" SET "deleted_at" = $1 WHERE "tenant_id" = $2 AND "id" = $3 AND "extra" = $4',
          parameterOrder: ['deleted_at', 'tenant_id', 'id'],
        } as unknown as softDeleteModule.SoftDelete,
      });
      try {
        const res = buildEntityRecordDelete(baseDeleteSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    // 9. отказ вложенного сборщика подменён собственным
    it('guard 9: nested builder errors must be returned as-is with identical details (mutation: отказ вложенного сборщика подменён)', () => {
      // Nested error in count (buildScopedCountQuery)
      const expectedCountErr = new ValidationError({
        field: 'whereEquals',
        reason: 'column_not_allowed',
      });
      const spyCount = vi
        .spyOn(scopedCountModule, 'buildScopedCountQuery')
        .mockReturnValueOnce({
          ok: false,
          error: expectedCountErr,
        } as unknown as Result<scopedCountModule.ScopedCount, ValidationError>);

      const countRes = buildEntityRecordCount(baseCountSpec);
      spyCount.mockRestore();

      expect(isErr(countRes)).toBe(true);
      if (isErr(countRes)) {
        expect(countRes.error).toBe(expectedCountErr);
        expect(countRes.error.details).toEqual({
          field: 'whereEquals',
          reason: 'column_not_allowed',
        });
      }

      // Nested error in delete (buildSoftDeleteQuery)
      const expectedDeleteErr = new ValidationError({
        field: 'whereEquals',
        reason: 'empty_where_equals',
      });
      const spyDelete = vi
        .spyOn(softDeleteModule, 'buildSoftDeleteQuery')
        .mockReturnValueOnce({
          ok: false,
          error: expectedDeleteErr,
        } as unknown as Result<softDeleteModule.SoftDelete, ValidationError>);

      const deleteRes = buildEntityRecordDelete(baseDeleteSpec);
      spyDelete.mockRestore();

      expect(isErr(deleteRes)).toBe(true);
      if (isErr(deleteRes)) {
        expect(deleteRes.error).toBe(expectedDeleteErr);
        expect(deleteRes.error.details).toEqual({
          field: 'whereEquals',
          reason: 'empty_where_equals',
        });
      }
    });
  });

  // =========================================================================
  // validatePlaceholders helper direct verification
  // =========================================================================
  describe('validatePlaceholders exported helper direct verification', () => {
    it('returns true when placeholders match values length exactly in sequence', () => {
      expect(validatePlaceholders('SELECT $1, $2, $3', 3)).toBe(true);
      expect(validatePlaceholders('UPDATE t SET a = $1 WHERE b = $2', 2)).toBe(true);
      expect(validatePlaceholders('SELECT 1', 0)).toBe(true);
    });

    it('returns false when placeholder count is greater than valuesLength', () => {
      expect(validatePlaceholders('SELECT $1, $2, $3', 2)).toBe(false);
      expect(validatePlaceholders('UPDATE t SET a = $1 WHERE b = $2', 1)).toBe(false);
    });

    it('returns false when placeholder count is less than valuesLength', () => {
      expect(validatePlaceholders('SELECT $1, $2', 3)).toBe(false);
      expect(validatePlaceholders('SELECT 1', 1)).toBe(false);
    });

    it('returns false when valuesLength is not a non-negative integer', () => {
      expect(validatePlaceholders('SELECT $1', -1)).toBe(false);
      expect(validatePlaceholders('SELECT $1', 1.5)).toBe(false);
      expect(validatePlaceholders('SELECT $1', NaN)).toBe(false);
      expect(validatePlaceholders('SELECT $1', Infinity)).toBe(false);
    });

    it('returns false when placeholders have gaps or do not start at $1', () => {
      expect(validatePlaceholders('SELECT $2, $3', 2)).toBe(false);
      expect(validatePlaceholders('SELECT $1, $3', 2)).toBe(false);
    });

    it('returns false when placeholders contain duplicates', () => {
      expect(validatePlaceholders('SELECT $1, $1', 2)).toBe(false);
    });
  });
});

