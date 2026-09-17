import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildEntityRecordSelect,
  type EntityRecordSelect,
  type EntityRecordSelectSpec,
  type EntityRecordComparisonOperator,
} from '../src/index.js';
import {
  ENTITY_RECORDS_SYSTEM_COLUMNS,
  ENTITY_RECORD_OPERATORS,
} from '../src/entity-record-select.js';

describe('FND-DB-22 — buildEntityRecordSelect: safe entity record selection query builder', () => {
  function assertOk(
    result: Result<EntityRecordSelect, ValidationError>,
  ): EntityRecordSelect {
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
    result: Result<EntityRecordSelect, ValidationError>,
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

  const baseSpec: EntityRecordSelectSpec = {
    entityTypeId: 'order_entity',
    tenantId: 'tenant_01j7abc',
    systemColumns: ['id', 'created_at', 'updated_at'],
    customFieldKeys: ['total_amount', 'status', 'priority'],
  };

  describe('Requirement 1 & 2: Basic query building and parameterization', () => {
    it('builds valid select query with system columns, custom fields and tenant isolation', () => {
      const res = buildEntityRecordSelect(baseSpec);
      const val = assertOk(res);

      expect(val.sql.startsWith('SELECT ')).toBe(true);
      expect(val.sql).toContain('"id"');
      expect(val.sql).toContain('"created_at"');
      expect(val.sql).toContain('"updated_at"');
      expect(val.sql).toContain('"entity_records"');

      // Tenant isolation condition must be present
      expect(val.sql).toContain('"tenant_id"');

      // Entity type condition must be present
      expect(val.sql).toContain('"entity_type_id"');

      // Soft delete check must be present
      expect(val.sql).toContain('"deleted_at" IS NULL');

      // Values must contain tenantId and entityTypeId
      expect(val.values).toContain('tenant_01j7abc');
      expect(val.values).toContain('order_entity');

      // TenantId and entityTypeId literals must not be in SQL text directly
      expect(val.sql).not.toContain('tenant_01j7abc');
      expect(val.sql).not.toContain('order_entity');

      // Placeholders must match values
      assertParameterPlaceholdersMatch(val.sql, val.values);
    });

    it('freezes both the result object and the values array', () => {
      const res = buildEntityRecordSelect(baseSpec);
      const val = assertOk(res);

      expect(Object.isFrozen(val)).toBe(true);
      expect(Object.isFrozen(val.values)).toBe(true);
    });
  });

  describe('Requirement 3: Mandatory and non-bypassable tenant isolation', () => {
    it('rejects specification without tenantId with invalid_type', () => {
      const spec = {
        entityTypeId: 'order_entity',
        systemColumns: ['id'],
        customFieldKeys: ['status'],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'tenantId',
        reason: 'invalid_type',
      });
    });

    it('rejects undefined, null, number, boolean, empty and whitespace tenantId', () => {
      const invalidTenantIds = [
        undefined,
        null,
        12345,
        true,
        false,
        '',
        '   ',
        {},
        [],
      ];

      for (const badTenant of invalidTenantIds) {
        const spec = {
          ...baseSpec,
          tenantId: badTenant,
        };
        assertValidationError(buildEntityRecordSelect(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      }
    });

    it('always includes tenant condition in WHERE clause even if callers omit where options', () => {
      const res = buildEntityRecordSelect({
        ...baseSpec,
        tenantId: 'tenant_strict_check',
      });
      const val = assertOk(res);

      expect(val.sql).toContain('"tenant_id"');
      expect(val.values).toContain('tenant_strict_check');
      expect(val.sql).not.toContain('tenant_strict_check');
    });
  });

  describe('Specification object and entityTypeId validation', () => {
    it('rejects non-object spec with invalid_type', () => {
      const invalidSpecs = [null, undefined, 123, 'spec', true, false];
      for (const badSpec of invalidSpecs) {
        assertValidationError(buildEntityRecordSelect(badSpec), {
          field: 'spec',
          reason: 'invalid_type',
        });
      }
    });

    it('rejects missing or invalid entityTypeId with invalid_type', () => {
      const invalidEntityTypes = [
        undefined,
        null,
        12345,
        true,
        false,
        '',
        '   ',
        {},
        [],
      ];

      for (const badType of invalidEntityTypes) {
        const spec = {
          ...baseSpec,
          entityTypeId: badType,
        };
        assertValidationError(buildEntityRecordSelect(spec), {
          field: 'entityTypeId',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 4: Whitelist of custom field keys in filters', () => {
    it('allows filters using keys present in customFieldKeys whitelist', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [{ key: 'status', op: '=', value: 'completed' }],
      };
      const val = assertOk(buildEntityRecordSelect(spec));

      // Key must be parameterized via jsonbFieldWhere
      expect(val.values).toContain('status');
      expect(val.values).toContain('completed');
      expect(val.sql).not.toContain('completed');
      assertParameterPlaceholdersMatch(val.sql, val.values);
    });

    it('rejects filter using custom key not in customFieldKeys with field_not_allowed', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        customFieldKeys: ['status', 'priority'],
        filters: [{ key: 'non_whitelisted_key', op: '=', value: 'secret' }],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'filters',
        reason: 'field_not_allowed',
      });
    });

    it('rejects filter with fieldKey property not in whitelist with field_not_allowed', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        customFieldKeys: ['status'],
        filters: [{ fieldKey: 'hacked_key', op: 'eq', value: 123 }],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'filters',
        reason: 'field_not_allowed',
      });
    });

    it('rejects filter with field property not in whitelist with field_not_allowed', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        customFieldKeys: ['status'],
        filters: [{ field: 'unknown_field', op: 'eq', value: 123 }],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'filters',
        reason: 'field_not_allowed',
      });
    });
  });

  describe('Requirement 5: Explicit and restricted comparison operators', () => {
    const operatorCases: Array<{
      op: EntityRecordComparisonOperator;
      expectedSqlPattern: RegExp;
    }> = [
      { op: '=', expectedSqlPattern: /=/ },
      { op: 'eq', expectedSqlPattern: /=/ },
      { op: '!=', expectedSqlPattern: /!=/ },
      { op: '<>', expectedSqlPattern: /(?:!=|<>)/ },
      { op: 'neq', expectedSqlPattern: /!=/ },
      { op: '>', expectedSqlPattern: />/ },
      { op: 'gt', expectedSqlPattern: />/ },
      { op: '>=', expectedSqlPattern: />=/ },
      { op: 'gte', expectedSqlPattern: />=/ },
      { op: '<', expectedSqlPattern: /</ },
      { op: 'lt', expectedSqlPattern: /</ },
      { op: '<=', expectedSqlPattern: /<=/ },
      { op: 'lte', expectedSqlPattern: /<=/ },
    ];

    for (const { op, expectedSqlPattern } of operatorCases) {
      it(`accepts comparison operator "${op}" and produces valid SQL comparison`, () => {
        const spec: EntityRecordSelectSpec = {
          ...baseSpec,
          filters: [{ key: 'status', op, value: 'active' }],
        };
        const val = assertOk(buildEntityRecordSelect(spec));

        expect(val.sql).toMatch(expectedSqlPattern);
        expect(val.values).toContain('status');
        expect(val.values).toContain('active');
        assertParameterPlaceholdersMatch(val.sql, val.values);
      });
    }

    it('rejects pattern matching and non-whitelisted operators with invalid_operator', () => {
      const disallowedOps = [
        'like',
        'ilike',
        'LIKE',
        'contains',
        'in',
        'between',
        'regex',
        '~',
        'matches',
        'starts_with',
        'ends_with',
        'is',
        'unknown',
        '',
        '   ',
      ];

      for (const badOp of disallowedOps) {
        const spec: EntityRecordSelectSpec = {
          ...baseSpec,
          filters: [{ key: 'status', op: badOp as EntityRecordComparisonOperator, value: 'active' }],
        };
        assertValidationError(buildEntityRecordSelect(spec), {
          field: 'filters',
          reason: 'invalid_operator',
        });
      }
    });

    it('supports alternative operator property names (operator, action)', () => {
      const specOperator: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [{ key: 'status', operator: 'eq', value: 'approved' }],
      };
      const val1 = assertOk(buildEntityRecordSelect(specOperator));
      expect(val1.values).toContain('approved');

      const specAction: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [{ key: 'priority', action: 'gt', value: 5 }],
      };
      const val2 = assertOk(buildEntityRecordSelect(specAction));
      expect(val2.values).toContain(5);
    });
  });

  describe('Multiple filters and parameter continuity', () => {
    it('combines multiple custom field filters with continuous parameter placeholders', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [
          { key: 'status', op: 'eq', value: 'pending' },
          { key: 'total_amount', op: 'gt', value: 1000 },
          { key: 'priority', op: 'lte', value: 3 },
        ],
      };
      const val = assertOk(buildEntityRecordSelect(spec));

      expect(val.values).toContain('status');
      expect(val.values).toContain('pending');
      expect(val.values).toContain('total_amount');
      expect(val.values).toContain(1000);
      expect(val.values).toContain('priority');
      expect(val.values).toContain(3);

      assertParameterPlaceholdersMatch(val.sql, val.values);
    });

    it('rejects if filters is not an array', () => {
      const invalidFilters = ['status=active', 123, true, {}];
      for (const badFilters of invalidFilters) {
        const spec = {
          ...baseSpec,
          filters: badFilters,
        };
        assertValidationError(buildEntityRecordSelect(spec as unknown as EntityRecordSelectSpec), {
          field: 'filters',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 6: Propagation of nested builder errors without masking', () => {
    it('propagates invalid_type from buildCustomFieldColumns when systemColumns is not an array', () => {
      const spec = {
        ...baseSpec,
        systemColumns: 'not_an_array',
      };
      assertValidationError(buildEntityRecordSelect(spec as unknown as EntityRecordSelectSpec), {
        field: 'systemColumns',
        reason: 'invalid_type',
      });
    });

    it('propagates invalid_type from buildCustomFieldColumns when customFieldKeys is not an array', () => {
      const spec = {
        ...baseSpec,
        customFieldKeys: 'not_an_array',
      };
      assertValidationError(buildEntityRecordSelect(spec as unknown as EntityRecordSelectSpec), {
        field: 'fieldKeys',
        reason: 'invalid_type',
      });
    });

    it('propagates invalid_key from buildCustomFieldColumns when customFieldKeys contains invalid key syntax', () => {
      const spec = {
        ...baseSpec,
        customFieldKeys: ['123_starts_with_digit'],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });

    it('propagates duplicate_key from buildCustomFieldColumns when customFieldKeys contains duplicates', () => {
      const spec = {
        ...baseSpec,
        customFieldKeys: ['status', 'status'],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'fieldKeys',
        reason: 'duplicate_key',
      });
    });

    it('propagates column_conflict from buildCustomFieldColumns when custom field conflicts with system column', () => {
      const spec = {
        ...baseSpec,
        systemColumns: ['id', 'cf_status'],
        customFieldKeys: ['status'], // creates cf_status which conflicts with system column
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'fieldKeys',
        reason: 'column_conflict',
      });
    });

    it('propagates invalid_limit from buildScopedSelectQuery when limit is negative', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        limit: -10,
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'limit',
        reason: 'invalid_limit',
      });
    });
  });

  describe('Acceptance Criterion 5: SQL Injection Prevention in field keys and values', () => {
    it('prevents SQL injection through filter values via parameter placeholders', () => {
      const injectionValue = "' OR '1'='1'; DROP TABLE entity_records; --";
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [{ key: 'status', op: '=', value: injectionValue }],
      };
      const val = assertOk(buildEntityRecordSelect(spec));

      expect(val.sql).not.toContain('DROP TABLE');
      expect(val.sql).not.toContain("'1'='1'");
      expect(val.sql).not.toContain('--');
      expect(val.values).toContain(injectionValue);
      assertParameterPlaceholdersMatch(val.sql, val.values);
    });

    it('prevents SQL injection through field keys via whitelist check', () => {
      const injectionKey = "status'; DROP TABLE entity_records; --";
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [{ key: injectionKey, op: '=', value: 'test' }],
      };
      // Must be rejected by whitelist
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'filters',
        reason: 'field_not_allowed',
      });
    });

    it('prevents SQL injection through customFieldKeys via buildCustomFieldColumns validation', () => {
      const injectionKey = "status'; DROP TABLE entity_records; --";
      const spec = {
        ...baseSpec,
        customFieldKeys: [injectionKey],
      };
      assertValidationError(buildEntityRecordSelect(spec), {
        field: 'fieldKeys',
        reason: 'invalid_key',
      });
    });
  });

  describe('Acceptance Criterion 6: Strict parameter placeholder count and ordering', () => {
    it('ensures placeholder count exactly equals values length across various filter counts', () => {
      // 0 filters
      const val0 = assertOk(buildEntityRecordSelect(baseSpec));
      assertParameterPlaceholdersMatch(val0.sql, val0.values);

      // 1 filter
      const val1 = assertOk(
        buildEntityRecordSelect({
          ...baseSpec,
          filters: [{ key: 'status', op: '=', value: 'val1' }],
        }),
      );
      assertParameterPlaceholdersMatch(val1.sql, val1.values);

      // 2 filters
      const val2 = assertOk(
        buildEntityRecordSelect({
          ...baseSpec,
          filters: [
            { key: 'status', op: '=', value: 'val1' },
            { key: 'priority', op: '>', value: 10 },
          ],
        }),
      );
      assertParameterPlaceholdersMatch(val2.sql, val2.values);

      // 3 filters
      const val3 = assertOk(
        buildEntityRecordSelect({
          ...baseSpec,
          filters: [
            { key: 'status', op: '=', value: 'val1' },
            { key: 'priority', op: '>', value: 10 },
            { key: 'total_amount', op: '<=', value: 99999 },
          ],
        }),
      );
      assertParameterPlaceholdersMatch(val3.sql, val3.values);
    });

    it('ensures parameters start at $1 and increment strictly by 1 without gaps or duplicates', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        filters: [
          { key: 'status', op: '=', value: 'active' },
          { key: 'priority', op: '>=', value: 1 },
        ],
      };
      const val = assertOk(buildEntityRecordSelect(spec));

      const placeholders = [...val.sql.matchAll(/\$(\d+)/g)].map((m) =>
        parseInt(m[1]!, 10),
      );
      expect(placeholders[0]).toBe(1);
      for (let i = 0; i < placeholders.length; i++) {
        expect(placeholders[i]).toBe(i + 1);
      }
      expect(placeholders.length).toBe(val.values.length);
    });
  });

  describe('Pagination and ordering integration', () => {
    it('supports limit parameter in query', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        limit: 25,
      };
      const val = assertOk(buildEntityRecordSelect(spec));
      expect(val.sql).toContain('LIMIT 25');
      assertParameterPlaceholdersMatch(val.sql, val.values);
    });

    it('supports keyset pagination cursor with after parameter', () => {
      const spec: EntityRecordSelectSpec = {
        ...baseSpec,
        orderBy: [{ field: 'id' }],
        after: true,
        uniqueKey: 'id',
        nonNullColumns: ['id'],
        cursorValues: ['last_id_123'],
      };
      const val = assertOk(buildEntityRecordSelect(spec));
      assertParameterPlaceholdersMatch(val.sql, val.values);
    });
  });

  describe('Public exports: ENTITY_RECORDS_SYSTEM_COLUMNS and ENTITY_RECORD_OPERATORS (FND-DB-23 requirement)', () => {
    it('ENTITY_RECORDS_SYSTEM_COLUMNS is frozen and contains all standard system columns', () => {
      expect(Object.isFrozen(ENTITY_RECORDS_SYSTEM_COLUMNS)).toBe(true);
      expect(Array.isArray(ENTITY_RECORDS_SYSTEM_COLUMNS)).toBe(true);
      expect([...ENTITY_RECORDS_SYSTEM_COLUMNS]).toEqual([
        'id',
        'tenant_id',
        'entity_type_id',
        'fields',
        'owner_id',
        'created_at',
        'updated_at',
        'deleted_at',
      ]);
    });

    it('ENTITY_RECORD_OPERATORS is frozen and contains all comparison operators mapping to SQL', () => {
      expect(Object.isFrozen(ENTITY_RECORD_OPERATORS)).toBe(true);
      const expectedOperators: Record<string, string> = {
        '=': '=',
        eq: '=',
        '!=': '!=',
        '<>': '!=',
        neq: '!=',
        '>': '>',
        gt: '>',
        '>=': '>=',
        gte: '>=',
        '<': '<',
        lt: '<',
        '<=': '<=',
        lte: '<=',
      };

      // Must contain all expected operators (mutation test criterion: ENTITY_RECORD_OPERATORS потерял действие сравнения)
      expect(Object.keys(ENTITY_RECORD_OPERATORS).sort()).toEqual(
        Object.keys(expectedOperators).sort(),
      );
      for (const [action, sqlOp] of Object.entries(expectedOperators)) {
        expect(ENTITY_RECORD_OPERATORS[action]).toBe(sqlOp);
      }
    });
  });
});
