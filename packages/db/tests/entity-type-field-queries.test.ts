import { describe, it, expect, vi } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildEntityTypeSelect,
  buildFieldDefinitionSelect,
  buildFieldDefinitionInsert,
  buildFieldDefinitionUpdate,
  buildEntityRecordSelect,
  buildEntityRecordCount,
  buildEntityRecordDelete,
  buildEntityRecordInsert,
  buildEntityRecordUpdate,
  ENTITY_TYPES_SYSTEM_COLUMNS,
  FIELD_DEFINITIONS_SYSTEM_COLUMNS,
  type EntityTypeSelectSpec,
  type FieldDefinitionSelectSpec,
  type FieldDefinitionInsertSpec,
  type FieldDefinitionUpdateSpec,
  type EntityRecordWrite,
} from '../src/index.js';
import * as scopedSelectModule from '../src/scoped-select.js';
import * as scopedWriteModule from '../src/scoped-write.js';
import { isValidFieldKey } from '../src/custom-field-columns.js';

describe('FND-DB-25 — buildEntityTypeSelect & Field Definition Query Builders', () => {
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

  const baseTypeSelectSpec: EntityTypeSelectSpec = {
    tenantId: 'tenant_01j7abc',
  };

  const baseFieldDefSelectSpec: FieldDefinitionSelectSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
  };

  const baseFieldDefInsertSpec: FieldDefinitionInsertSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
    key: 'billing_address',
    fieldType: 'text',
  };

  const baseFieldDefUpdateSpec: FieldDefinitionUpdateSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
    id: 'fld_01j7xyz',
    key: 'billing_address_updated',
  };

  // =========================================================================
  // 1. Surface and Exports Verification
  // =========================================================================
  describe('Surface and Exports', () => {
    it('exports all 4 functions from index.js as callable functions', () => {
      expect(typeof buildEntityTypeSelect).toBe('function');
      expect(typeof buildFieldDefinitionSelect).toBe('function');
      expect(typeof buildFieldDefinitionInsert).toBe('function');
      expect(typeof buildFieldDefinitionUpdate).toBe('function');
    });

    it('exports ENTITY_TYPES_SYSTEM_COLUMNS containing core system columns', () => {
      expect(Array.isArray(ENTITY_TYPES_SYSTEM_COLUMNS)).toBe(true);
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('id');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('tenant_id');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('slug');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('name');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('is_system');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('created_at');
      expect(ENTITY_TYPES_SYSTEM_COLUMNS).toContain('updated_at');
    });

    it('exports FIELD_DEFINITIONS_SYSTEM_COLUMNS containing definition columns', () => {
      expect(Array.isArray(FIELD_DEFINITIONS_SYSTEM_COLUMNS)).toBe(true);
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('id');
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('tenant_id');
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('entity_type_id');
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('key');
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('field_type');
      expect(FIELD_DEFINITIONS_SYSTEM_COLUMNS).toContain('is_required');
    });
  });

  // =========================================================================
  // 2. buildEntityTypeSelect Tests
  // =========================================================================
  describe('buildEntityTypeSelect', () => {
    describe('Requirement 1 & Spec validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [
          null,
          undefined,
          123,
          'SELECT * FROM entity_types',
          true,
          false,
          [],
          [1, 2],
          Symbol('spec'),
        ];
        for (const bad of badSpecs) {
          assertValidationError(buildEntityTypeSelect(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing tenantId with invalid_type', () => {
        assertValidationError(buildEntityTypeSelect({}), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildEntityTypeSelect({ tenantId } as unknown as EntityTypeSelectSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildEntityTypeSelect({ tenantId } as unknown as EntityTypeSelectSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });
    });

    describe('Tenant Isolation and SQL Structure', () => {
      it('guard 1: includes tenant_id in WHERE clause and binds tenantId as parameter (mutation: условие по арендатору перестало добавляться при выборке типов)', () => {
        const res = assertOk(buildEntityTypeSelect(baseTypeSelectSpec));
        expect(res.sql).toMatch(/SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?entity_types"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$1/);
        expect(res.values[0]).toBe('tenant_01j7abc');
      });

      it('safely binds malicious tenantId as a parameter without SQL injection', () => {
        const injectionTenant = "tenant_01'; DROP TABLE entity_types; --";
        const res = assertOk(
          buildEntityTypeSelect({ tenantId: injectionTenant }),
        );
        expect(res.sql).not.toContain(injectionTenant);
        expect(res.values).toContain(injectionTenant);
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Whitelist of columns via buildCustomFieldColumns', () => {
      it('allows valid columns from whitelist', () => {
        const res = assertOk(
          buildEntityTypeSelect({
            ...baseTypeSelectSpec,
            columns: ['id', 'slug', 'name'],
          }),
        );
        expect(res.sql).toContain('"slug"');
        expect(res.sql).toContain('"name"');
      });

      it('guard 6a: rejects column not in whitelist with column_not_allowed (mutation: белый список колонок перестал применяться)', () => {
        assertValidationError(
          buildEntityTypeSelect({
            ...baseTypeSelectSpec,
            columns: ['id', 'forbidden_col'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });

      it('rejects SQL injection in column list', () => {
        assertValidationError(
          buildEntityTypeSelect({
            ...baseTypeSelectSpec,
            columns: ['id', 'slug; DROP TABLE entity_types; --'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('Continuous placeholders', () => {
      it('maintains continuous $1..$N placeholders', () => {
        const res = assertOk(
          buildEntityTypeSelect({
            ...baseTypeSelectSpec,
            id: 'type_01j7xyz',
          }),
        );
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 3. buildFieldDefinitionSelect Tests
  // =========================================================================
  describe('buildFieldDefinitionSelect', () => {
    describe('Requirement 1 & 2: Spec, Tenant and EntityTypeId validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'SELECT', true, []];
        for (const bad of badSpecs) {
          assertValidationError(buildFieldDefinitionSelect(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or invalid tenantId with invalid_type', () => {
        const badTenants = [undefined, null, '', '  ', ' ten ', 123];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildFieldDefinitionSelect({
              ...baseFieldDefSelectSpec,
              tenantId,
            } as unknown as FieldDefinitionSelectSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('guard 5: rejects missing or invalid entityTypeId with invalid_type (mutation: тип сущности перестал быть обязательным у выборки определений)', () => {
        const badEntityTypes = [undefined, null, '', '   ', ' type ', 123, {}];
        for (const entityTypeId of badEntityTypes) {
          assertValidationError(
            buildFieldDefinitionSelect({
              tenantId: 'tenant_01j7abc',
              entityTypeId,
            } as unknown as FieldDefinitionSelectSpec),
            { field: 'entityTypeId', reason: 'invalid_type' },
          );
        }
      });
    });

    describe('Tenant & EntityType Isolation and SQL Structure', () => {
      it('guard 2: includes tenant_id and entity_type_id in WHERE clause (mutation: условие по арендатору перестало добавляться при выборке определений)', () => {
        const res = assertOk(buildFieldDefinitionSelect(baseFieldDefSelectSpec));
        expect(res.sql).toMatch(/SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?field_definitions"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?/);
        expect(where).toMatch(/"?entity_type_id"?/);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('customer_entity');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely binds malicious tenantId and entityTypeId as parameters without SQL injection', () => {
        const injectionTenant = "tenant_01'; DROP TABLE field_definitions; --";
        const injectionType = "type_01' OR '1'='1";
        const res = assertOk(
          buildFieldDefinitionSelect({
            tenantId: injectionTenant,
            entityTypeId: injectionType,
          }),
        );
        expect(res.sql).not.toContain(injectionTenant);
        expect(res.sql).not.toContain(injectionType);
        expect(res.values).toContain(injectionTenant);
        expect(res.values).toContain(injectionType);
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Whitelist of columns via buildCustomFieldColumns', () => {
      it('guard 6b: rejects columns outside whitelist with column_not_allowed', () => {
        assertValidationError(
          buildFieldDefinitionSelect({
            ...baseFieldDefSelectSpec,
            columns: ['id', 'secret_schema_info'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('Key and FieldType filtering validation in Select (Finding FND-DB-25)', () => {
      it('guard 7a: rejects invalid field keys in select filter with invalid_key (mutation: годность ключа isValidFieldKey снята в отборе выборки определений)', () => {
        const invalidKeys = [
          '',
          '1starts_with_number',
          'hasUppercase',
          'has-dash',
          'has space',
          'has.dot',
          'a'.repeat(64),
        ];
        for (const key of invalidKeys) {
          assertValidationError(
            buildFieldDefinitionSelect({
              ...baseFieldDefSelectSpec,
              key,
            }),
            { field: 'key', reason: 'invalid_key' },
          );
        }
      });

      it('guard 7b: rejects reserved field keys in select filter with reserved_key (mutation: запрет служебных ключей снят в отборе выборки определений)', () => {
        const reservedKeys = [
          'id',
          'tenant_id',
          'created_at',
          'updated_at',
          'deleted_at',
          'version',
        ];
        for (const key of reservedKeys) {
          assertValidationError(
            buildFieldDefinitionSelect({
              ...baseFieldDefSelectSpec,
              key,
            }),
            { field: 'key', reason: 'reserved_key' },
          );
        }
      });

      it('guard 8a: rejects unknown field_type in select filter with unknown_type (mutation: сверка типа field_type с набором ядра снята в отборе выборки определений)', () => {
        const badTypes = [
          'unknown_type',
          'string',
          'number',
          'array',
          'object',
          'timestamp',
          'TEXT',
        ];
        for (const field_type of badTypes) {
          assertValidationError(
            buildFieldDefinitionSelect({
              ...baseFieldDefSelectSpec,
              field_type,
            } as unknown as FieldDefinitionSelectSpec),
            { field: 'field_type', reason: 'unknown_type' },
          );
        }
      });

      it('guard 8b: rejects unknown fieldType in select filter with unknown_type (mutation: сверка типа fieldType с набором ядра снята в отборе выборки определений)', () => {
        const badTypes = [
          'unknown_type',
          'varchar',
          'int',
          'float',
          'bool',
          'JSON',
        ];
        for (const fieldType of badTypes) {
          assertValidationError(
            buildFieldDefinitionSelect({
              ...baseFieldDefSelectSpec,
              fieldType,
            } as unknown as FieldDefinitionSelectSpec),
            { field: 'field_type', reason: 'unknown_type' },
          );
        }
      });

      it('accepts valid key, field_type, and fieldType in select filter', () => {
        const resKey = assertOk(
          buildFieldDefinitionSelect({
            ...baseFieldDefSelectSpec,
            key: 'valid_field_key',
          }),
        );
        expect(resKey.sql).toMatch(/SELECT\b/i);
        expect(extractWhereClause(resKey.sql)).toMatch(/"?key"?/);
        expect(resKey.values).toContain('valid_field_key');

        const resFieldType = assertOk(
          buildFieldDefinitionSelect({
            ...baseFieldDefSelectSpec,
            field_type: 'text',
          } as unknown as FieldDefinitionSelectSpec),
        );
        expect(resFieldType.sql).toMatch(/SELECT\b/i);
        expect(extractWhereClause(resFieldType.sql)).toMatch(/"?field_type"?/);
        expect(resFieldType.values).toContain('text');

        const resCamel = assertOk(
          buildFieldDefinitionSelect({
            ...baseFieldDefSelectSpec,
            fieldType: 'money',
          } as unknown as FieldDefinitionSelectSpec),
        );
        expect(resCamel.sql).toMatch(/SELECT\b/i);
        expect(extractWhereClause(resCamel.sql)).toMatch(/"?field_type"?/);
        expect(resCamel.values).toContain('money');
      });
    });
  });

  // =========================================================================
  // 4. buildFieldDefinitionInsert Tests
  // =========================================================================
  describe('buildFieldDefinitionInsert', () => {
    describe('Requirement 1 & 2: Spec, Tenant and EntityTypeId validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildFieldDefinitionInsert(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing or invalid tenantId with invalid_type', () => {
        assertValidationError(
          buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            tenantId: '',
          }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      it('rejects missing or invalid entityTypeId with invalid_type', () => {
        assertValidationError(
          buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            entityTypeId: '',
          }),
          { field: 'entityTypeId', reason: 'invalid_type' },
        );
      });
    });

    describe('Requirement 5: Field Key validation via isValidFieldKey', () => {
      it('rejects missing field key with invalid_key', () => {
        assertValidationError(
          buildFieldDefinitionInsert({
            tenantId: 'tenant_01j7abc',
            entityTypeId: 'customer_entity',
            fieldType: 'text',
          } as unknown as FieldDefinitionInsertSpec),
          { field: 'key', reason: 'invalid_key' },
        );
      });

      it('guard 7: rejects invalid field keys with invalid_key (mutation: правило ключа подменено собственным, более мягким)', () => {
        const invalidKeys = [
          '',
          '1starts_with_number',
          'hasUppercase',
          'has-dash',
          'has space',
          'has.dot',
          'a'.repeat(64),
        ];
        for (const key of invalidKeys) {
          assertValidationError(
            buildFieldDefinitionInsert({
              ...baseFieldDefInsertSpec,
              key,
            }),
            { field: 'key', reason: 'invalid_key' },
          );
        }
      });

      it('rejects reserved field keys', () => {
        const reservedKeys = [
          'id',
          'tenant_id',
          'created_at',
          'updated_at',
          'deleted_at',
          'version',
        ];
        for (const key of reservedKeys) {
          const res = buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            key,
          });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('key');
            expect(['reserved_key', 'invalid_key']).toContain(res.error.details?.reason);
          }
        }
      });

      it('validates key strictly according to isValidFieldKey', () => {
        const validKey = 'valid_custom_key_123';
        expect(isValidFieldKey(validKey)).toBe(true);
        const res = assertOk(
          buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            key: validKey,
          }),
        );
        expect(res.values).toContain(validKey);
      });
    });

    describe('Requirement 6: Field Type validation against @krona/core set', () => {
      it('accepts all 7 core field types (text, integer, boolean, date, datetime, money, json)', () => {
        const coreTypes = [
          'text',
          'integer',
          'boolean',
          'date',
          'datetime',
          'money',
          'json',
        ];
        for (const fieldType of coreTypes) {
          const res = assertOk(
            buildFieldDefinitionInsert({
              ...baseFieldDefInsertSpec,
              fieldType,
            }),
          );
          expect(res.values).toContain(fieldType);
        }
      });

      it('guard 8: rejects field types outside core set with unknown_type (mutation: тип поля перестал сверяться с набором ядра)', () => {
        const invalidTypes = [
          'varchar',
          'string',
          'number',
          'float',
          'decimal',
          'timestamp',
          'array',
          'object',
          'unknown',
          'TEXT',
          '',
          123,
        ];
        for (const fieldType of invalidTypes) {
          assertValidationError(
            buildFieldDefinitionInsert({
              ...baseFieldDefInsertSpec,
              fieldType: fieldType as unknown as string,
            }),
            { field: 'field_type', reason: 'unknown_type' },
          );
        }
      });
    });

    describe('SQL Structure and Tenant Isolation', () => {
      it('guard 3: inserts into field_definitions with tenant_id and entity_type_id (mutation: условие по арендатору перестало добавляться при вставке определения)', () => {
        const res = assertOk(buildFieldDefinitionInsert(baseFieldDefInsertSpec));
        expect(res.sql).toMatch(/INSERT\s+INTO\s+"?field_definitions"?/i);
        expect(res.sql).toMatch(/"?tenant_id"?/);
        expect(res.sql).toMatch(/"?entity_type_id"?/);
        expect(res.sql).toMatch(/"?key"?/);
        expect(res.sql).toMatch(/"?field_type"?/);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('customer_entity');
        expect(res.values).toContain('billing_address');
        expect(res.values).toContain('text');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely parameterizes injection payloads in insert', () => {
        const injectionPayload = "val'; DROP TABLE field_definitions; --";
        const res = assertOk(
          buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            tenantId: injectionPayload,
          }),
        );
        expect(res.sql).not.toContain(injectionPayload);
        expect(res.values).toContain(injectionPayload);
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Whitelist of columns via buildCustomFieldColumns', () => {
      it('guard 6c: rejects insert with non-whitelisted columns', () => {
        assertValidationError(
          buildFieldDefinitionInsert({
            ...baseFieldDefInsertSpec,
            allowedColumns: ['key', 'field_type'],
            columns: ['key', 'field_type', 'unauthorized_col'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });
  });

  // =========================================================================
  // 5. buildFieldDefinitionUpdate Tests
  // =========================================================================
  describe('buildFieldDefinitionUpdate', () => {
    describe('Requirement 1 & 2: Spec, Tenant, EntityTypeId and ID validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildFieldDefinitionUpdate(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing or invalid tenantId with invalid_type', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            tenantId: '',
          }),
          { field: 'tenantId', reason: 'invalid_type' },
        );
      });

      it('rejects missing or invalid entityTypeId with invalid_type', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            entityTypeId: '',
          }),
          { field: 'entityTypeId', reason: 'invalid_type' },
        );
      });

      it('rejects missing or invalid target id with invalid_type', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            tenantId: 'tenant_01j7abc',
            entityTypeId: 'customer_entity',
            id: '',
          }),
          { field: 'id', reason: 'invalid_type' },
        );
      });
    });

    describe('Key and FieldType validation in Update', () => {
      it('validates key via isValidFieldKey if provided in update', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            key: 'invalid-key-with-dash',
          }),
          { field: 'key', reason: 'invalid_key' },
        );
      });

      it('guard 7c: rejects reserved field keys in update with reserved_key (mutation: запрет служебных ключей снят при правке)', () => {
        const reservedKeys = [
          'id',
          'tenant_id',
          'created_at',
          'updated_at',
          'deleted_at',
          'version',
        ];
        for (const key of reservedKeys) {
          assertValidationError(
            buildFieldDefinitionUpdate({
              ...baseFieldDefUpdateSpec,
              key,
            }),
            { field: 'key', reason: 'reserved_key' },
          );
        }
      });

      it('validates fieldType against core types if provided in update', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            fieldType: 'unsupported_type',
          }),
          { field: 'field_type', reason: 'unknown_type' },
        );
      });
    });

    describe('SQL Structure and Tenant Isolation', () => {
      it('guard 4: updates field_definitions with tenant_id and entity_type_id in WHERE clause (mutation: условие по арендатору перестало добавляться при правке определения)', () => {
        const res = assertOk(buildFieldDefinitionUpdate(baseFieldDefUpdateSpec));
        expect(res.sql).toMatch(/UPDATE\s+"?field_definitions"?\s+SET/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?/);
        expect(where).toMatch(/"?entity_type_id"?/);
        expect(where).toMatch(/"?id"?/);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('customer_entity');
        expect(res.values).toContain('fld_01j7xyz');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely binds injection values as parameters without SQL injection', () => {
        const injectionTenant = "tenant_01'; DROP TABLE field_definitions; --";
        const res = assertOk(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            tenantId: injectionTenant,
          }),
        );
        expect(res.sql).not.toContain(injectionTenant);
        expect(res.values).toContain(injectionTenant);
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Whitelist of columns via buildCustomFieldColumns', () => {
      it('guard 6d: rejects update with non-whitelisted columns', () => {
        assertValidationError(
          buildFieldDefinitionUpdate({
            ...baseFieldDefUpdateSpec,
            allowedColumns: ['key'],
            columns: ['key', 'forbidden_extra'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });
  });

  // =========================================================================
  // 6. Guards: Placeholder Validation and Nested Builder Error Transparency
  // =========================================================================
  describe('Guards: validatePlaceholders and Nested Builder Errors', () => {
    it('guard 9a (placeholders in type select): rejects query with placeholder_mismatch if placeholders diverge from values (mutation: сторож соответствия мест параметров снят)', () => {
      const spy = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "entity_types" WHERE "tenant_id" = $1 AND $99',
          parameterOrder: ['tenant_id'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });
      try {
        const res = buildEntityTypeSelect(baseTypeSelectSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 9b (placeholders in definition select): rejects query with placeholder_mismatch if placeholders diverge from values', () => {
      const spy = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "field_definitions" WHERE "tenant_id" = $1 AND "entity_type_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'entity_type_id'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });
      try {
        const res = buildFieldDefinitionSelect(baseFieldDefSelectSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 9c (placeholders in definition insert): rejects query with placeholder_mismatch if placeholders diverge from values', () => {
      const spy = vi.spyOn(scopedWriteModule, 'buildScopedInsertQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "field_definitions" ("tenant_id", "entity_type_id", "key", "field_type") VALUES ($1, $2, $3, $4, $5)',
          parameterOrder: ['tenant_id', 'entity_type_id', 'key', 'field_type'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });
      try {
        const res = buildFieldDefinitionInsert(baseFieldDefInsertSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 9d (placeholders in definition update): rejects query with placeholder_mismatch if placeholders diverge from values', () => {
      const spy = vi.spyOn(scopedWriteModule, 'buildScopedUpdateQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'UPDATE "field_definitions" SET "key" = $1 WHERE "tenant_id" = $2 AND "entity_type_id" = $3 AND "id" = $4 AND $5',
          parameterOrder: ['key', 'tenant_id', 'entity_type_id', 'id'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });
      try {
        const res = buildFieldDefinitionUpdate(baseFieldDefUpdateSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('Requirement 7: returns nested builder validation errors as-is without modification', () => {
      const expectedErr = new ValidationError({
        field: 'whereEquals',
        reason: 'column_not_allowed',
      });
      const spy = vi
        .spyOn(scopedSelectModule, 'buildScopedSelectQuery')
        .mockReturnValueOnce({
          ok: false,
          error: expectedErr,
        } as unknown as Result<scopedSelectModule.ScopedSelect, ValidationError>);

      const res = buildEntityTypeSelect(baseTypeSelectSpec);
      spy.mockRestore();

      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBe(expectedErr);
        expect(res.error.details).toEqual({
          field: 'whereEquals',
          reason: 'column_not_allowed',
        });
      }
    });
  });

  // =========================================================================
  // 7. Acceptance Criteria 7: Guard against wrapping public exports
  // =========================================================================
  describe('Public API Export Guard', () => {
    it('verifies previously existing exports are directly exported and unmodified', () => {
      expect(typeof buildEntityRecordSelect).toBe('function');
      expect(typeof buildEntityRecordCount).toBe('function');
      expect(typeof buildEntityRecordDelete).toBe('function');
      expect(typeof buildEntityRecordInsert).toBe('function');
      expect(typeof buildEntityRecordUpdate).toBe('function');

      // Check that buildEntityRecordSelect still requires explicit system columns
      const res = buildEntityRecordSelect({
        entityTypeId: 'customer_entity',
        tenantId: 'tenant_01j7abc',
      });
      assertValidationError(res as Result<EntityRecordWrite, ValidationError>, {
        field: 'systemColumns',
        reason: 'invalid_type',
      });
    });
  });
});
