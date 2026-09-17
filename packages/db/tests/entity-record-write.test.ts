import { describe, it, expect, vi } from 'vitest';
import * as scopedWrite from '../src/scoped-write.js';
import { validatePlaceholders } from '../src/entity-record-write.js';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  buildEntityRecordInsert,
  buildEntityRecordUpdate,
  type EntityRecordWrite,
  type EntityRecordInsertSpec,
  type EntityRecordUpdateSpec,
} from '../src/index.js';

describe('FND-DB-23 — Safe Entity Record Write Builders', () => {
  function assertOk(
    result: Result<EntityRecordWrite, ValidationError>,
  ): EntityRecordWrite {
    if (!isOk(result)) {
      expect(result.error).toBeUndefined();
      throw new Error('Unreachable');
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

  const baseInsertSpec: EntityRecordInsertSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
    fields: {
      account_name: 'Acme Corp',
      tier_level: 2,
      is_active: true,
    },
  };

  const baseUpdateSpec: EntityRecordUpdateSpec = {
    tenantId: 'tenant_01j7abc',
    entityTypeId: 'customer_entity',
    id: 'rec_01j7xyz',
    fields: {
      account_name: 'Acme International',
      tier_level: 3,
    },
  };

  // =========================================================================
  // buildEntityRecordInsert Tests
  // =========================================================================
  describe('buildEntityRecordInsert', () => {
    describe('Requirement 1 & 8: Spec object and type validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [
          null,
          undefined,
          123,
          'INSERT INTO entity_records',
          true,
          false,
          [],
          [1, 2],
          Symbol('spec'),
        ];
        for (const bad of badSpecs) {
          assertValidationError(buildEntityRecordInsert(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('Requirement 4: Mandatory and non-bypassable tenant isolation', () => {
      it('rejects insert spec without tenantId with invalid_type', () => {
        const { tenantId: _, ...specWithoutTenant } = baseInsertSpec;
        assertValidationError(buildEntityRecordInsert(specWithoutTenant), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects insert spec with invalid tenantId types or empty strings', () => {
        const badTenants = [
          null,
          undefined,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('tenant'),
        ];
        for (const bad of badTenants) {
          assertValidationError(
            buildEntityRecordInsert({
              ...baseInsertSpec,
              tenantId: bad as unknown as string,
            }),
            {
              field: 'tenantId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('always passes tenant_id column in INSERT columns and values (mutation: колонка арендатора не передаётся)', () => {
        const res = assertOk(buildEntityRecordInsert(baseInsertSpec));
        expect(res.sql).toMatch(/INSERT INTO\s+"entity_records"/);
        expect(res.sql).toContain('"tenant_id"');
        expect(res.values).toContain('tenant_01j7abc');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Entity type ID validation', () => {
      it('rejects insert spec with missing or invalid entityTypeId with invalid_type', () => {
        const badTypes = [
          null,
          undefined,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('type'),
        ];
        for (const bad of badTypes) {
          assertValidationError(
            buildEntityRecordInsert({
              ...baseInsertSpec,
              entityTypeId: bad as unknown as string,
            }),
            {
              field: 'entityTypeId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('includes entity_type_id column in INSERT columns and values', () => {
        const res = assertOk(buildEntityRecordInsert(baseInsertSpec));
        expect(res.sql).toContain('"entity_type_id"');
        expect(res.values).toContain('customer_entity');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Requirement 2 & 3: Custom fields assembly and key validation (isValidFieldKey)', () => {
      it('rejects fields when not an object with invalid_type', () => {
        const badFields = [
          'account_name=Acme',
          123,
          true,
          false,
          [],
          [1, 2],
          Symbol('fields'),
        ];
        for (const bad of badFields) {
          assertValidationError(
            buildEntityRecordInsert({
              ...baseInsertSpec,
              fields: bad as unknown as Record<string, unknown>,
            }),
            {
              field: 'fields',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('validates keys using isValidFieldKey and rejects keys starting with uppercase (mutation: проверка ключа снята)', () => {
        const uppercaseKeySpecs = [
          { AccountName: 'Acme' },
          { Status: 'active' },
          { Priority_level: 1 },
          { UPPER: 'val' },
        ];
        for (const badFieldObj of uppercaseKeySpecs) {
          assertValidationError(
            buildEntityRecordInsert({
              ...baseInsertSpec,
              fields: badFieldObj,
            }),
            {
              field: 'fields',
              reason: 'invalid_key',
            },
          );
        }
      });

      it('rejects invalid field keys: digits at start, underscores at start, hyphens, dots, spaces, empty, >60 chars', () => {
        const invalidKeySpecs = [
          { '1st_place': 'val' },
          { _private: 'val' },
          { 'kebab-case': 'val' },
          { 'field.nested': 'val' },
          { 'field space': 'val' },
          { '': 'empty_key' },
          { ['a' + 'x'.repeat(60)]: 'too_long' },
        ];
        for (const badFieldObj of invalidKeySpecs) {
          assertValidationError(
            buildEntityRecordInsert({
              ...baseInsertSpec,
              fields: badFieldObj,
            }),
            {
              field: 'fields',
              reason: 'invalid_key',
            },
          );
        }
      });

      it('assembles fields as a single parameter place instead of text concatenation (mutation: кастомные поля склеиваются в текст)', () => {
        const spec: EntityRecordInsertSpec = {
          tenantId: 'tenant_test',
          entityTypeId: 'order',
          fields: {
            item_sku: 'SKU-100',
            quantity: 5,
            notes: 'deliver before noon',
          },
        };
        const res = assertOk(buildEntityRecordInsert(spec));

        // Neither keys nor values should be interpolated into SQL text directly!
        expect(res.sql).not.toContain('item_sku');
        expect(res.sql).not.toContain('SKU-100');
        expect(res.sql).not.toContain('deliver before noon');

        // Fields must be passed as one parameter value (either JSON object or string)
        const fieldsValue = res.values.find((v) => {
          if (typeof v === 'object' && v !== null) {
            return (v as Record<string, unknown>).item_sku === 'SKU-100';
          }
          if (typeof v === 'string') {
            try {
              const parsed = JSON.parse(v);
              return parsed.item_sku === 'SKU-100';
            } catch {
              return false;
            }
          }
          return false;
        });
        expect(fieldsValue).toBeDefined();

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('ensures fields parameter is passed as a frozen object and NEVER as a JSON string (mutation: fields подменён на JSON.stringify)', () => {
        const spec: EntityRecordInsertSpec = {
          tenantId: 'tenant_test',
          entityTypeId: 'order',
          fields: {
            item_sku: 'SKU-100',
            quantity: 5,
            notes: 'deliver before noon',
          },
        };
        const res = assertOk(buildEntityRecordInsert(spec));
        const fieldsValue = res.values.find(
          (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'item_sku' in v,
        ) as Record<string, unknown> | undefined;

        expect(fieldsValue).toBeDefined();
        expect(typeof fieldsValue).toBe('object');
        expect(typeof fieldsValue).not.toBe('string');
        expect(fieldsValue).toEqual({
          item_sku: 'SKU-100',
          quantity: 5,
          notes: 'deliver before noon',
        });
        expect(Object.isFrozen(fieldsValue)).toBe(true);

        for (const val of res.values) {
          if (typeof val === 'string') {
            expect(val).not.toContain('item_sku');
          }
        }
      });

      it('supports empty fields object resulting in empty object parameter', () => {
        const spec: EntityRecordInsertSpec = {
          tenantId: 'tenant_test',
          entityTypeId: 'order',
          fields: {},
        };
        const res = assertOk(buildEntityRecordInsert(spec));
        expect(res.sql).toContain('"fields"');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('System columns support in insert', () => {
      it('supports optional record id in insert', () => {
        const spec: EntityRecordInsertSpec = {
          ...baseInsertSpec,
          id: 'rec_custom_id_01',
        };
        const res = assertOk(buildEntityRecordInsert(spec));
        expect(res.sql).toContain('"id"');
        expect(res.values).toContain('rec_custom_id_01');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports systemColumns object with owner_id', () => {
        const spec: EntityRecordInsertSpec = {
          ...baseInsertSpec,
          systemColumns: {
            owner_id: 'user_01j7abc',
          },
        };
        const res = assertOk(buildEntityRecordInsert(spec));
        expect(res.sql).toContain('"owner_id"');
        expect(res.values).toContain('user_01j7abc');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports returning clause in insert', () => {
        const spec: EntityRecordInsertSpec = {
          ...baseInsertSpec,
          returning: ['id', 'created_at', 'fields'],
        };
        const res = assertOk(buildEntityRecordInsert(spec));
        expect(res.sql).toContain('RETURNING "id", "created_at", "fields"');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Requirement 6: Propagation of nested builder errors without masking', () => {
      it('propagates empty_returning error from buildScopedInsertQuery as-is with exact toEqual (mutation: отказ подменён)', () => {
        const specWithBadReturning: EntityRecordInsertSpec = {
          ...baseInsertSpec,
          returning: [],
        };
        assertValidationError(buildEntityRecordInsert(specWithBadReturning), {
          field: 'returning',
          reason: 'empty_returning',
        });
      });
    });

    describe('Immutability and freezing', () => {
      it('deeply freezes the result structure and values array', () => {
        const res = assertOk(buildEntityRecordInsert(baseInsertSpec));
        expect(Object.isFrozen(res)).toBe(true);
        expect(Object.isFrozen(res.values)).toBe(true);
      });
    });
  });

  // =========================================================================
  // buildEntityRecordUpdate Tests
  // =========================================================================
  describe('buildEntityRecordUpdate', () => {
    describe('Requirement 1 & 8: Spec object and type validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [
          null,
          undefined,
          123,
          'UPDATE entity_records',
          true,
          false,
          [],
          [1, 2],
          Symbol('spec'),
        ];
        for (const bad of badSpecs) {
          assertValidationError(buildEntityRecordUpdate(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('Requirement 4: Mandatory and non-bypassable tenant isolation in UPDATE', () => {
      it('rejects update spec without tenantId with invalid_type', () => {
        const { tenantId: _, ...specWithoutTenant } = baseUpdateSpec;
        assertValidationError(buildEntityRecordUpdate(specWithoutTenant), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects update spec with invalid tenantId types or empty strings', () => {
        const badTenants = [
          null,
          undefined,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('tenant'),
        ];
        for (const bad of badTenants) {
          assertValidationError(
            buildEntityRecordUpdate({
              ...baseUpdateSpec,
              tenantId: bad as unknown as string,
            }),
            {
              field: 'tenantId',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('ALWAYS adds tenant_id condition to WHERE clause even if callers omit where options (mutation: условие арендатора снято)', () => {
        const res = assertOk(buildEntityRecordUpdate(baseUpdateSpec));
        expect(res.sql).toMatch(/UPDATE\s+"entity_records"/);
        expect(res.sql).toMatch(/WHERE\s+.*"tenant_id"\s*=\s*\$\d+/);
        expect(res.values).toContain('tenant_01j7abc');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Record ID validation in UPDATE', () => {
      it('rejects update spec with missing or invalid id with invalid_type', () => {
        const badIds = [
          null,
          undefined,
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
            buildEntityRecordUpdate({
              ...baseUpdateSpec,
              id: bad as unknown as string,
            }),
            {
              field: 'id',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('ALWAYS includes id condition in WHERE clause', () => {
        const res = assertOk(buildEntityRecordUpdate(baseUpdateSpec));
        expect(res.sql).toMatch(/WHERE\s+.*"id"\s*=\s*\$\d+/);
        expect(res.values).toContain('rec_01j7xyz');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Entity type ID validation in UPDATE', () => {
      it('rejects update spec with missing or invalid entityTypeId with invalid_type', () => {
        const badTypes = [
          null,
          undefined,
          123,
          true,
          false,
          '',
          '   ',
          {},
          [],
          Symbol('type'),
        ];
        for (const bad of badTypes) {
          assertValidationError(
            buildEntityRecordUpdate({
              ...baseUpdateSpec,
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

    describe('Requirement 2 & 3: Custom fields assembly and key validation in UPDATE', () => {
      it('rejects fields when not an object with invalid_type', () => {
        const badFields = ['field=value', 123, true, false, [], [1, 2]];
        for (const bad of badFields) {
          assertValidationError(
            buildEntityRecordUpdate({
              ...baseUpdateSpec,
              fields: bad as unknown as Record<string, unknown>,
            }),
            {
              field: 'fields',
              reason: 'invalid_type',
            },
          );
        }
      });

      it('rejects custom field keys starting with uppercase in update (mutation: проверка ключа снята)', () => {
        assertValidationError(
          buildEntityRecordUpdate({
            ...baseUpdateSpec,
            fields: { Status: 'pending' },
          }),
          {
            field: 'fields',
            reason: 'invalid_key',
          },
        );
      });

      it('rejects invalid custom field keys in update: hyphens, dots, spaces, digits, empty, >60 chars', () => {
        const invalidKeys = [
          { '1_number': 'x' },
          { _hidden: 'x' },
          { 'bad-key': 'x' },
          { 'dot.key': 'x' },
          { 'space key': 'x' },
          { '': 'empty' },
          { ['a' + 'x'.repeat(60)]: 'too_long' },
        ];
        for (const badFields of invalidKeys) {
          assertValidationError(
            buildEntityRecordUpdate({
              ...baseUpdateSpec,
              fields: badFields,
            }),
            {
              field: 'fields',
              reason: 'invalid_key',
            },
          );
        }
      });

      it('assembles fields as a single parameter place instead of text concatenation in update (mutation: склейка в текст)', () => {
        const spec: EntityRecordUpdateSpec = {
          tenantId: 'tenant_99',
          entityTypeId: 'customer_entity',
          id: 'rec_88',
          fields: {
            custom_comment: 'Updated note here',
            score: 95,
          },
        };
        const res = assertOk(buildEntityRecordUpdate(spec));

        // Neither key nor value should appear in SQL text
        expect(res.sql).not.toContain('custom_comment');
        expect(res.sql).not.toContain('Updated note here');

        // Fields must be passed as one parameter place
        const fieldsValue = res.values.find((v) => {
          if (typeof v === 'object' && v !== null) {
            return (v as Record<string, unknown>).custom_comment === 'Updated note here';
          }
          if (typeof v === 'string') {
            try {
              const parsed = JSON.parse(v);
              return parsed.custom_comment === 'Updated note here';
            } catch {
              return false;
            }
          }
          return false;
        });
        expect(fieldsValue).toBeDefined();

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('ensures update fields parameter is passed as a frozen object and NEVER as a JSON string (mutation: fields подменён на JSON.stringify)', () => {
        const spec: EntityRecordUpdateSpec = {
          tenantId: 'tenant_99',
          entityTypeId: 'customer_entity',
          id: 'rec_88',
          fields: {
            custom_comment: 'Updated note here',
            score: 95,
          },
        };
        const res = assertOk(buildEntityRecordUpdate(spec));
        const fieldsValue = res.values.find(
          (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'custom_comment' in v,
        ) as Record<string, unknown> | undefined;

        expect(fieldsValue).toBeDefined();
        expect(typeof fieldsValue).toBe('object');
        expect(typeof fieldsValue).not.toBe('string');
        expect(fieldsValue).toEqual({
          custom_comment: 'Updated note here',
          score: 95,
        });
        expect(Object.isFrozen(fieldsValue)).toBe(true);

        for (const val of res.values) {
          if (typeof val === 'string') {
            expect(val).not.toContain('Updated note here');
          }
        }
      });
    });

    describe('Requirement 5: Selective system column updating and fields handling', () => {
      it('never sets system columns that were not provided in the specification (mutation: затираются системные колонки)', () => {
        // Spec only updates custom fields
        const specOnlyFields: EntityRecordUpdateSpec = {
          tenantId: 'tenant_01',
          entityTypeId: 'customer_entity',
          id: 'rec_01',
          fields: {
            tag: 'urgent',
          },
        };
        const res = assertOk(buildEntityRecordUpdate(specOnlyFields));

        // In SET clause: owner_id, entity_type_id, deleted_at, id must NOT be set!
        const setClauseMatch = res.sql.match(/SET\s+([\s\S]+?)\s+WHERE/);
        expect(setClauseMatch).not.toBeNull();
        const setClause = setClauseMatch![1];

        expect(setClause).not.toContain('"owner_id"');
        expect(setClause).not.toContain('"entity_type_id"');
        expect(setClause).not.toContain('"deleted_at"');
        expect(setClause).not.toContain('"id"');
        expect(setClause).not.toContain('"tenant_id"'); // Tenant column is immutable
      });

      it('allows updating specified system columns along with fields', () => {
        const spec: EntityRecordUpdateSpec = {
          tenantId: 'tenant_01',
          entityTypeId: 'customer_entity',
          id: 'rec_01',
          systemColumns: {
            owner_id: 'user_456',
          },
          fields: {
            status: 'done',
          },
        };
        const res = assertOk(buildEntityRecordUpdate(spec));
        expect(res.sql).toContain('"owner_id"');
        expect(res.values).toContain('user_456');

        const setClause = res.sql.match(/SET\s+([\s\S]+?)\s+WHERE/)![1];
        // Only owner_id and fields (or updated_at) should be in SET, never entity_type_id or deleted_at
        expect(setClause).not.toContain('"entity_type_id"');
        expect(setClause).not.toContain('"deleted_at"');

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports returning clause in update', () => {
        const spec: EntityRecordUpdateSpec = {
          ...baseUpdateSpec,
          returning: ['id', 'updated_at', 'fields'],
        };
        const res = assertOk(buildEntityRecordUpdate(spec));
        expect(res.sql).toContain('RETURNING "id", "updated_at", "fields"');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });

    describe('Requirement 6: Propagation of nested builder errors in update without masking', () => {
      it('propagates empty_returning error from buildScopedUpdateQuery as-is with exact toEqual (mutation: отказ подменён)', () => {
        const specWithBadReturning: EntityRecordUpdateSpec = {
          ...baseUpdateSpec,
          returning: [],
        };
        assertValidationError(buildEntityRecordUpdate(specWithBadReturning), {
          field: 'returning',
          reason: 'empty_returning',
        });
      });
    });

    describe('Immutability and freezing', () => {
      it('deeply freezes the update result structure and values array', () => {
        const res = assertOk(buildEntityRecordUpdate(baseUpdateSpec));
        expect(Object.isFrozen(res)).toBe(true);
        expect(Object.isFrozen(res.values)).toBe(true);
      });
    });
  });

  // =========================================================================
  // Acceptance Criterion 6: Mandatory SQL Injection Prevention Checks
  // =========================================================================
  describe('Acceptance Criterion 6: SQL Injection Prevention in custom field keys and values', () => {
    it('prevents SQL injection through field keys in insert by rejecting invalid key', () => {
      const maliciousKeys = [
        "status'; DROP TABLE entity_records; --",
        "fields\" = 'hacked' --",
        "key' OR '1'='1",
        "key/*comment*/",
      ];
      for (const badKey of maliciousKeys) {
        assertValidationError(
          buildEntityRecordInsert({
            ...baseInsertSpec,
            fields: { [badKey]: 'some_value' },
          }),
          {
            field: 'fields',
            reason: 'invalid_key',
          },
        );
      }
    });

    it('prevents SQL injection through field keys in update by rejecting invalid key', () => {
      const maliciousKeys = [
        "status'; DROP TABLE entity_records; --",
        "fields\" = 'hacked' --",
        "key' OR '1'='1",
        "key/*comment*/",
      ];
      for (const badKey of maliciousKeys) {
        assertValidationError(
          buildEntityRecordUpdate({
            ...baseUpdateSpec,
            fields: { [badKey]: 'some_value' },
          }),
          {
            field: 'fields',
            reason: 'invalid_key',
          },
        );
      }
    });

    it('prevents SQL injection through field values in insert (safe parameterization)', () => {
      const maliciousValue = "'; DROP TABLE entity_records; SELECT '1";
      const spec: EntityRecordInsertSpec = {
        tenantId: 'tenant_inject',
        entityTypeId: 'type_inject',
        fields: {
          payload: maliciousValue,
        },
      };
      const res = assertOk(buildEntityRecordInsert(spec));

      // Injected tokens must NOT appear in SQL text
      expect(res.sql).not.toContain('DROP TABLE');
      expect(res.sql).not.toContain("SELECT '1");
      expect(res.sql).not.toContain(';');

      assertParameterPlaceholdersMatch(res.sql, res.values);
    });

    it('prevents SQL injection through field values in update (safe parameterization)', () => {
      const maliciousValue = "'; DROP TABLE entity_records; SELECT '1";
      const spec: EntityRecordUpdateSpec = {
        tenantId: 'tenant_inject',
        entityTypeId: 'customer_entity',
        id: 'rec_inject',
        fields: {
          payload: maliciousValue,
        },
      };
      const res = assertOk(buildEntityRecordUpdate(spec));

      // Injected tokens must NOT appear in SQL text
      expect(res.sql).not.toContain('DROP TABLE');
      expect(res.sql).not.toContain("SELECT '1");
      expect(res.sql).not.toContain(';');

      assertParameterPlaceholdersMatch(res.sql, res.values);
    });
  });

  // =========================================================================
  // Acceptance Criterion 7: Strict parameter placeholder count and ordering
  // =========================================================================
  describe('Acceptance Criterion 7: Strict parameter placeholder count, ordering and continuity', () => {
    it('ensures insert placeholder count exactly equals values length across configurations (mutation: число мест разошлось)', () => {
      // Configuration 1: minimal
      const res1 = assertOk(buildEntityRecordInsert(baseInsertSpec));
      assertParameterPlaceholdersMatch(res1.sql, res1.values);

      // Configuration 2: with id
      const res2 = assertOk(
        buildEntityRecordInsert({
          ...baseInsertSpec,
          id: 'rec_123',
        }),
      );
      assertParameterPlaceholdersMatch(res2.sql, res2.values);

      // Configuration 3: with system columns
      const res3 = assertOk(
        buildEntityRecordInsert({
          ...baseInsertSpec,
          id: 'rec_456',
          systemColumns: {
            owner_id: 'user_789',
          },
        }),
      );
      assertParameterPlaceholdersMatch(res3.sql, res3.values);
    });

    it('ensures update placeholder count exactly equals values length across configurations (mutation: число мест разошлось)', () => {
      // Configuration 1: minimal update
      const res1 = assertOk(buildEntityRecordUpdate(baseUpdateSpec));
      assertParameterPlaceholdersMatch(res1.sql, res1.values);

      // Configuration 2: with system columns
      const res2 = assertOk(
        buildEntityRecordUpdate({
          ...baseUpdateSpec,
          systemColumns: {
            owner_id: 'user_new_owner',
          },
        }),
      );
      assertParameterPlaceholdersMatch(res2.sql, res2.values);
    });

    it('ensures placeholders start at $1 and increment strictly by 1 without gaps or duplicates', () => {
      const resInsert = assertOk(buildEntityRecordInsert(baseInsertSpec));
      const insertPlaceholders = [...resInsert.sql.matchAll(/\$(\d+)/g)].map((m) =>
        parseInt(m[1]!, 10),
      );
      expect(insertPlaceholders[0]).toBe(1);
      for (let i = 0; i < insertPlaceholders.length; i++) {
        expect(insertPlaceholders[i]).toBe(i + 1);
      }

      const resUpdate = assertOk(buildEntityRecordUpdate(baseUpdateSpec));
      const updatePlaceholders = [...resUpdate.sql.matchAll(/\$(\d+)/g)].map((m) =>
        parseInt(m[1]!, 10),
      );
      expect(updatePlaceholders[0]).toBe(1);
      for (let i = 0; i < updatePlaceholders.length; i++) {
        expect(updatePlaceholders[i]).toBe(i + 1);
      }
    });

    it('rejects insert with placeholder_mismatch error when parameter placeholder count diverges from values length (mutation: снят validatePlaceholders при вставке)', () => {
      const spy = vi.spyOn(scopedWrite, 'buildScopedInsertQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "entity_records" ("tenant_id", "entity_type_id", "fields") VALUES ($1, $2, $3, $4)',
          parameterOrder: ['tenant_id', 'entity_type_id', 'fields'],
        } as unknown as scopedWrite.ScopedWrite,
      });
      try {
        const res = buildEntityRecordInsert(baseInsertSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('rejects update with placeholder_mismatch error when parameter placeholder count diverges from values length (mutation: снят validatePlaceholders при правке)', () => {
      const spy = vi.spyOn(scopedWrite, 'buildScopedUpdateQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'UPDATE "entity_records" SET "fields" = $1 WHERE "tenant_id" = $2 AND "id" = $3 AND "extra" = $4',
          parameterOrder: ['fields', 'tenant_id', 'id'],
        } as unknown as scopedWrite.ScopedWrite,
      });
      try {
        const res = buildEntityRecordUpdate(baseUpdateSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });
  });

  // =========================================================================
  // validatePlaceholders helper direct verification
  // =========================================================================
  describe('validatePlaceholders exported helper direct verification', () => {
    it('returns true when placeholders match values length exactly in sequence', () => {
      expect(validatePlaceholders('SELECT $1, $2, $3', 3)).toBe(true);
      expect(validatePlaceholders('INSERT INTO t (a, b) VALUES ($1, $2)', 2)).toBe(true);
      expect(validatePlaceholders('SELECT 1', 0)).toBe(true);
    });

    it('returns false when placeholder count is greater than valuesLength', () => {
      expect(validatePlaceholders('SELECT $1, $2, $3', 2)).toBe(false);
      expect(validatePlaceholders('INSERT INTO t (a) VALUES ($1, $2)', 1)).toBe(false);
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
