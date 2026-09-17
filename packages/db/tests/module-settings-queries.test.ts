import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import * as scopedWriteModule from '../src/scoped-write.js';
import * as scopedSelectModule from '../src/scoped-select.js';
import * as selectQueryModule from '../src/select-query.js';
import * as writeQueryModule from '../src/write-query.js';
import * as deleteQueryModule from '../src/delete-query.js';
import { validatePlaceholders } from '../src/entity-record-write.js';
import {
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildModuleSettingsDelete,
  MODULE_SETTINGS_SYSTEM_COLUMNS,
  type ModuleSettingsSelectSpec,
  type ModuleSettingsUpsertSpec,
  type ModuleSettingsDeleteSpec,
  type EntityRecordWrite,
} from '../src/index.js';

describe('FND-DB-28 — Module Settings Storage Query Builders & Migration', () => {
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
    const match = sql.match(/\bWHERE\s+([\s\S]+?)(?:\s+ORDER BY|\s+LIMIT|\s+OFFSET|\s+RETURNING|$)/i);
    if (!match) {
      throw new Error(`No WHERE clause found in SQL: ${sql}`);
    }
    return match[1]!.trim();
  }

  const baseSelectSpec: ModuleSettingsSelectSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.billing',
  };

  const baseUpsertSpec: ModuleSettingsUpsertSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.billing',
    values: {
      taxRate: '20',
      autoInvoice: true,
      supportedCurrencies: ['RUB', 'USD', 'EUR'],
    },
  };

  const baseDeleteSpec: ModuleSettingsDeleteSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.billing',
  };

  // =========================================================================
  // 1. Surface and Exports Verification
  // =========================================================================
  describe('Surface and Exports', () => {
    it('exports buildModuleSettingsSelect, buildModuleSettingsUpsert, buildModuleSettingsDelete as callable functions', () => {
      expect(typeof buildModuleSettingsSelect).toBe('function');
      expect(typeof buildModuleSettingsUpsert).toBe('function');
      expect(typeof buildModuleSettingsDelete).toBe('function');
    });

    it('exports MODULE_SETTINGS_SYSTEM_COLUMNS containing all expected system columns and is frozen', () => {
      expect(Array.isArray(MODULE_SETTINGS_SYSTEM_COLUMNS)).toBe(true);
      expect(Object.isFrozen(MODULE_SETTINGS_SYSTEM_COLUMNS)).toBe(true);
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('id');
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('tenant_id');
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('module_id');
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('values');
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('created_at');
      expect(MODULE_SETTINGS_SYSTEM_COLUMNS).toContain('updated_at');
    });
  });

  // =========================================================================
  // 2. Migration Schema Verification (Requirement 1)
  // =========================================================================
  describe('Migration Schema (apps/api/migrations/202609170070_module_settings)', () => {
    const upMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609170070_module_settings.up.sql',
    );
    const downMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609170070_module_settings.down.sql',
    );

    it('up migration file exists and defines module_settings table with tenant RLS, JSONB object check, and unique constraint on tenant_id + module_id', () => {
      expect(existsSync(upMigrationPath)).toBe(true);
      const sql = readFileSync(upMigrationPath, 'utf8');

      // Table definition
      expect(sql).toMatch(/CREATE\s+TABLE\s+module_settings\b/i);
      expect(sql).toMatch(/\bid\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\btenant_id\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\bmodule_id\s+VARCHAR\(\d+\)/i);
      expect(sql).toMatch(/\bvalues\s+JSONB\b/i);
      expect(sql).toMatch(/\bcreated_at\s+TIMESTAMPTZ\b/i);
      expect(sql).toMatch(/\bupdated_at\s+TIMESTAMPTZ\b/i);

      // ULID format check constraint
      expect(sql).toMatch(/CHECK\s*\(/i);
      expect(sql).toMatch(/id/i);

      // JSONB check: must be an object (like entity records table: jsonb_typeof(values) = 'object')
      expect(sql).toMatch(/jsonb_typeof\s*\(\s*"?values"?\s*\)\s*=\s*'object'/i);

      // Unique constraint on pair (tenant_id, module_id)
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*module_id\s*\)/i);

      // Row-Level Security with FORCE
      expect(sql).toMatch(/ALTER\s+TABLE\s+module_settings\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/ALTER\s+TABLE\s+module_settings\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+module_settings/i);
      expect(sql).toMatch(/USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
      expect(sql).toMatch(/WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
    });

    it('down migration file exists and drops module_settings table', () => {
      expect(existsSync(downMigrationPath)).toBe(true);
      const sql = readFileSync(downMigrationPath, 'utf8');
      expect(sql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?module_settings\b/i);
    });
  });

  // =========================================================================
  // 3. buildModuleSettingsSelect Tests (Чтение настроек)
  // =========================================================================
  describe('buildModuleSettingsSelect', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildModuleSettingsSelect(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsSelect(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsSelect('invalid'), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsSelect(12345), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsSelect([]), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = { moduleId: 'ru.krona.billing' };
        const res = buildModuleSettingsSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = { tenantId: 12345, moduleId: 'ru.krona.billing' };
        assertValidationError(buildModuleSettingsSelect(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only tenantId with invalid_type or required', () => {
        const emptyRes = buildModuleSettingsSelect({ tenantId: '', moduleId: 'ru.krona.billing' });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildModuleSettingsSelect({ tenantId: '   ', moduleId: 'ru.krona.billing' });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc' };
        const res = buildModuleSettingsSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('rejects non-string moduleId with invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc', moduleId: 999 };
        assertValidationError(buildModuleSettingsSelect(spec), {
          field: 'moduleId',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only moduleId with required or invalid_type', () => {
        const emptyRes = buildModuleSettingsSelect({ tenantId: 'tenant_01j7abc', moduleId: '' });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildModuleSettingsSelect({ tenantId: 'tenant_01j7abc', moduleId: '   ' });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects unauthorized column in columns with column_not_allowed', () => {
        const spec: ModuleSettingsSelectSpec = {
          ...baseSelectSpec,
          columns: ['tenant_id', 'module_id', 'unauthorized_secret_col'],
        };
        assertValidationError(buildModuleSettingsSelect(spec), {
          field: 'columns',
          reason: 'column_not_allowed',
        });
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('generates SELECT from module_settings with tenant isolation and moduleId in WHERE clause', () => {
        const res = assertOk(buildModuleSettingsSelect(baseSelectSpec));
        expect(res.sql).toMatch(/^\s*SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?module_settings"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
        expect(where).toMatch(/"?module_id"?\s*=\s*\$\d+/i);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.billing');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports specifying selected columns from whitelist', () => {
        const spec: ModuleSettingsSelectSpec = {
          ...baseSelectSpec,
          columns: ['id', 'values', 'updated_at'],
        };
        const res = assertOk(buildModuleSettingsSelect(spec));
        expect(res.sql).toMatch(/"?values"?/i);
        expect(res.sql).toMatch(/"?updated_at"?/i);
        expect(res.sql).not.toMatch(/"?created_at"?/i);
      });

      it('safely binds malicious tenantId and moduleId as parameters without SQL injection (Criterion 5)', () => {
        const maliciousSpec: ModuleSettingsSelectSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; DROP TABLE module_settings; --",
          moduleId: "ru.krona.billing' UNION SELECT * FROM module_settings; --",
        };
        const res = assertOk(buildModuleSettingsSelect(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.sql).not.toContain("UNION SELECT");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; DROP TABLE module_settings; --");
        expect(res.values).toContain("ru.krona.billing' UNION SELECT * FROM module_settings; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 4. buildModuleSettingsUpsert Tests (Сохранение настроек)
  // =========================================================================
  describe('buildModuleSettingsUpsert', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildModuleSettingsUpsert(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsUpsert(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsUpsert([]), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsUpsert(42), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = {
          moduleId: 'ru.krona.billing',
          values: { key: 'val' },
        };
        const res = buildModuleSettingsUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = {
          tenantId: 12345,
          moduleId: 'ru.krona.billing',
          values: { key: 'val' },
        };
        assertValidationError(buildModuleSettingsUpsert(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = {
          tenantId: 'tenant_01j7abc',
          values: { key: 'val' },
        };
        const res = buildModuleSettingsUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('rejects missing values with required or invalid_type', () => {
        const spec = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
        };
        const res = buildModuleSettingsUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/values|settings/);
        }
      });

      it('CRITICAL: rejects string values with invalid_type (набор настроек уходит объектом, а не строкой)', () => {
        const specWithStringValues = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
          values: JSON.stringify({ taxRate: '20' }),
        };
        assertValidationError(buildModuleSettingsUpsert(specWithStringValues), {
          field: 'values',
          reason: 'invalid_type',
        });
      });

      it('rejects array values with invalid_type', () => {
        const specWithArrayValues = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
          values: ['taxRate', '20'],
        };
        assertValidationError(buildModuleSettingsUpsert(specWithArrayValues), {
          field: 'values',
          reason: 'invalid_type',
        });
      });

      it('rejects null values with invalid_type', () => {
        const specWithNullValues = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
          values: null,
        };
        assertValidationError(buildModuleSettingsUpsert(specWithNullValues), {
          field: 'values',
          reason: 'invalid_type',
        });
      });

      it('rejects unauthorized column in returning with field_not_allowed or column_not_allowed', () => {
        const spec: ModuleSettingsUpsertSpec = {
          ...baseUpsertSpec,
          returning: ['unauthorized_col'],
        };
        const res = buildModuleSettingsUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('returning');
        }
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds valid INSERT INTO module_settings with ON CONFLICT (tenant_id, module_id) DO UPDATE SET', () => {
        const res = assertOk(buildModuleSettingsUpsert(baseUpsertSpec));

        // Atomic INSERT with conflict clause
        expect(res.sql).toMatch(/^\s*INSERT\s+INTO\s+"?module_settings"?\b/i);
        expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)\s+DO\s+UPDATE\s+SET\b/i);

        // Conflict update updates values
        expect(res.sql).toMatch(/"?values"?\s*=\s*(?:EXCLUDED\."?values"?|\$\d+)/i);

        // Parameters match and values is passed as an object
        assertParameterPlaceholdersMatch(res.sql, res.values);

        const settingsValue = res.values.find(
          (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'taxRate' in v,
        );
        expect(settingsValue).toBeDefined();
        expect(typeof settingsValue).toBe('object');
        expect(settingsValue).not.toBeNull();
        expect(Array.isArray(settingsValue)).toBe(false);
      });

      it('supports custom returning clause', () => {
        const spec: ModuleSettingsUpsertSpec = {
          ...baseUpsertSpec,
          returning: ['id', 'created_at', 'updated_at'],
        };
        const res = assertOk(buildModuleSettingsUpsert(spec));
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?id"?/i);
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?updated_at"?/i);
      });

      it('safely binds malicious strings as parameters without SQL injection (Criterion 5)', () => {
        const maliciousSpec: ModuleSettingsUpsertSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; DROP TABLE module_settings; --",
          moduleId: "ru.krona.billing'; DELETE FROM module_settings; --",
          values: { injected: "'); DROP TABLE module_settings; --" },
        };
        const res = assertOk(buildModuleSettingsUpsert(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.sql).not.toContain("DELETE FROM");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; DROP TABLE module_settings; --");
        expect(res.values).toContain("ru.krona.billing'; DELETE FROM module_settings; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 5. buildModuleSettingsDelete Tests (Сброс настроек)
  // =========================================================================
  describe('buildModuleSettingsDelete', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildModuleSettingsDelete(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsDelete(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildModuleSettingsDelete('not-object'), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = { moduleId: 'ru.krona.billing' };
        const res = buildModuleSettingsDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = { tenantId: 12345, moduleId: 'ru.krona.billing' };
        assertValidationError(buildModuleSettingsDelete(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc' };
        const res = buildModuleSettingsDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('rejects non-string moduleId with invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc', moduleId: 123 };
        assertValidationError(buildModuleSettingsDelete(spec), {
          field: 'moduleId',
          reason: 'invalid_type',
        });
      });

      it('rejects unauthorized column in returning with field_not_allowed or column_not_allowed', () => {
        const spec: ModuleSettingsDeleteSpec = {
          ...baseDeleteSpec,
          returning: ['unauthorized_col'],
        };
        const res = buildModuleSettingsDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('returning');
        }
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds real DELETE FROM module_settings with tenant isolation and moduleId in WHERE (не мягкое удаление)', () => {
        const res = assertOk(buildModuleSettingsDelete(baseDeleteSpec));

        // Real DELETE, NOT UPDATE soft-delete
        expect(res.sql).toMatch(/^\s*DELETE\s+FROM\s+"?module_settings"?\b/i);
        expect(res.sql).not.toMatch(/\bUPDATE\b/i);
        expect(res.sql).not.toMatch(/\bdeleted_at\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
        expect(where).toMatch(/"?module_id"?\s*=\s*\$\d+/i);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.billing');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports custom returning clause on delete', () => {
        const spec: ModuleSettingsDeleteSpec = {
          ...baseDeleteSpec,
          returning: ['id', 'module_id'],
        };
        const res = assertOk(buildModuleSettingsDelete(spec));
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?id"?/i);
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?module_id"?/i);
      });

      it('safely binds malicious tenantId and moduleId as parameters without SQL injection (Criterion 5)', () => {
        const maliciousSpec: ModuleSettingsDeleteSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; --",
          moduleId: "ru.krona.billing'; DROP TABLE module_settings; --",
        };
        const res = assertOk(buildModuleSettingsDelete(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; --");
        expect(res.values).toContain("ru.krona.billing'; DROP TABLE module_settings; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 6. Acceptance Criteria Mutation Guards (Criterion 3)
  // =========================================================================
  describe('Acceptance Criteria Mutation Guards (Criterion 3)', () => {
    it('guard 1: fails if tenant_id condition is omitted during select (условие по арендатору убрано при чтении)', () => {
      const res = assertOk(buildModuleSettingsSelect(baseSelectSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?/i);
      expect(res.values).toContain(baseSelectSpec.tenantId);
    });

    it('guard 2: fails if tenant_id condition is omitted during upsert (условие по арендатору убрано при сохранении)', () => {
      const res = assertOk(buildModuleSettingsUpsert(baseUpsertSpec));
      expect(res.sql).toMatch(/"?tenant_id"?/i);
      expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?/i);
      expect(res.values).toContain(baseUpsertSpec.tenantId);
    });

    it('guard 3: fails if tenant_id condition is omitted during delete (условие по арендатору убрано при сбросе)', () => {
      const res = assertOk(buildModuleSettingsDelete(baseDeleteSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?/i);
      expect(res.values).toContain(baseDeleteSpec.tenantId);
    });

    it('guard 4: fails if module identifier is no longer required (опознаватель модуля перестал быть обязательным)', () => {
      // Must fail across all 3 query builders
      const selectWithoutModule = { tenantId: 'tenant_01j7abc' };
      const resSelect = buildModuleSettingsSelect(selectWithoutModule);
      expect(isErr(resSelect)).toBe(true);

      const upsertWithoutModule = {
        tenantId: 'tenant_01j7abc',
        values: { key: 'val' },
      };
      const resUpsert = buildModuleSettingsUpsert(upsertWithoutModule);
      expect(isErr(resUpsert)).toBe(true);

      const deleteWithoutModule = { tenantId: 'tenant_01j7abc' };
      const resDelete = buildModuleSettingsDelete(deleteWithoutModule);
      expect(isErr(resDelete)).toBe(true);
    });

    it('guard 5: fails if conflict clause is removed from upsert (оговорка о конфликте убрана из сохранения)', () => {
      const res = assertOk(buildModuleSettingsUpsert(baseUpsertSpec));
      expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)\s+DO\s+UPDATE/i);
    });

    it('guard 6: fails if settings values are sent as string instead of object (набор настроек уходит строкой вместо объекта)', () => {
      // Submitting stringified values must be rejected
      const stringified = {
        tenantId: 'tenant_01j7abc',
        moduleId: 'ru.krona.billing',
        values: '{"theme":"dark"}' as unknown as Record<string, unknown>,
      };
      assertValidationError(buildModuleSettingsUpsert(stringified), {
        field: 'values',
        reason: 'invalid_type',
      });

      // Valid call must preserve values parameter as object in res.values
      const res = assertOk(buildModuleSettingsUpsert(baseUpsertSpec));
      const valParam = res.values.find(
        (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'taxRate' in v,
      );
      expect(valParam).toBeDefined();
      expect(typeof valParam).toBe('object');
      expect(typeof valParam).not.toBe('string');
    });

    it('guard 7a (placeholders in select): rejects select with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при чтении)', () => {
      const spySelect = vi.spyOn(selectQueryModule, 'buildSelectQuery');
      spySelect.mockReturnValueOnce({
        ok: true,
        value: 'SELECT "id" FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
      });

      const spyScoped = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });

      try {
        const res = buildModuleSettingsSelect(baseSelectSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spySelect.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('guard 7b (placeholders in upsert): rejects upsert with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при сохранении)', () => {
      const spyUpsert = vi.spyOn(writeQueryModule, 'buildUpsertQuery');
      spyUpsert.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "module_settings" ("tenant_id", "module_id", "values") VALUES ($1, $2, $3, $99) ON CONFLICT ("tenant_id", "module_id") DO UPDATE SET "values" = EXCLUDED."values"',
          parameterOrder: ['tenant_id', 'module_id', 'values'],
        } as unknown as writeQueryModule.BuiltQuery,
      });

      const spyScoped = vi.spyOn(scopedWriteModule, 'buildScopedUpsertQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "module_settings" ("tenant_id", "module_id", "values") VALUES ($1, $2, $3, $99) ON CONFLICT ("tenant_id", "module_id") DO UPDATE SET "values" = EXCLUDED."values"',
          parameterOrder: ['tenant_id', 'module_id', 'values'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      try {
        const res = buildModuleSettingsUpsert(baseUpsertSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spyUpsert.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('guard 7c (placeholders in delete): rejects delete with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при сбросе)', () => {
      const spyDelete = vi.spyOn(deleteQueryModule, 'buildDeleteQuery');
      spyDelete.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'DELETE FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as deleteQueryModule.BuiltDeleteQuery,
      });

      const spyScoped = vi.spyOn(scopedWriteModule, 'buildScopedDeleteQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'DELETE FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      try {
        const res = buildModuleSettingsDelete(baseDeleteSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spyDelete.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('validatePlaceholders helper direct verification', () => {
      expect(validatePlaceholders('SELECT "id" FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2', 2)).toBe(true);
      expect(validatePlaceholders('INSERT INTO "module_settings" VALUES ($1, $2, $3)', 3)).toBe(true);
      expect(validatePlaceholders('DELETE FROM "module_settings" WHERE "tenant_id" = $1', 1)).toBe(true);
      expect(validatePlaceholders('SELECT 1', 0)).toBe(true);

      expect(validatePlaceholders('SELECT "id" FROM "module_settings" WHERE "tenant_id" = $1', 2)).toBe(false);
      expect(validatePlaceholders('INSERT INTO "module_settings" VALUES ($1, $2, $3)', 2)).toBe(false);
      expect(validatePlaceholders('DELETE FROM "module_settings" WHERE "tenant_id" = $1', -1)).toBe(false);
      expect(validatePlaceholders('SELECT $1', 1.5)).toBe(false);
    });
  });

  // =========================================================================
  // 7. Idempotent Upsert Verification (Criterion 6)
  // =========================================================================
  describe('Idempotent Upsert Verification (Criterion 6)', () => {
    it('two upserts in a row for the same pair (tenant_id, module_id) produce identical queries with ON CONFLICT DO UPDATE without creating second record', () => {
      const firstUpsert = assertOk(buildModuleSettingsUpsert(baseUpsertSpec));
      const secondUpsert = assertOk(buildModuleSettingsUpsert({
        ...baseUpsertSpec,
        values: { taxRate: '10', autoInvoice: false },
      }));

      // Both must target same table and conflict columns
      expect(firstUpsert.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)/i);
      expect(secondUpsert.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)/i);

      // Both queries rely on database uniqueness rather than multi-step select-then-insert
      expect(firstUpsert.sql).toMatch(/^\s*INSERT\s+INTO\b/i);
      expect(secondUpsert.sql).toMatch(/^\s*INSERT\s+INTO\b/i);
      expect(firstUpsert.sql).not.toMatch(/\bSELECT\b[\s\S]*?\bFROM\s+"?module_settings"?\b/i);
      expect(secondUpsert.sql).not.toMatch(/\bSELECT\b[\s\S]*?\bFROM\s+"?module_settings"?\b/i);
    });
  });
});
