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
  buildInstalledModuleSelect,
  buildInstalledModulesSelect,
  buildInstalledModuleSelectAll,
  buildInstalledModuleUpsert,
  buildInstalledModuleDelete,
  buildModuleRegistrySelect,
  buildModuleRegistrySelectAll,
  buildModuleRegistryUpsert,
  buildModuleRegistryDelete,
  INSTALLED_MODULES_SYSTEM_COLUMNS,
  INSTALLED_MODULE_STATES,
  type InstalledModuleSystemColumn,
  type InstalledModuleState,
  type InstalledModuleSelectSpec,
  type InstalledModulesSelectSpec,
  type InstalledModuleUpsertSpec,
  type InstalledModuleDeleteSpec,
  type EntityRecordWrite,
} from '../src/index.js';

describe('FND-DB-30 — Installed Modules Registry Query Builders & Migration', () => {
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

  const baseSelectSpec: InstalledModuleSelectSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.staff',
  };

  const baseSelectAllSpec: InstalledModulesSelectSpec = {
    tenantId: 'tenant_01j7abc',
  };

  const baseUpsertSpec: InstalledModuleUpsertSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.staff',
    serviceUrl: 'http://staff-service.internal:8080',
    installedVersion: '1.2.0',
    apiPrefix: '/api/v1/staff',
    state: 'installed',
    manifest: {
      id: 'ru.krona.staff',
      version: '1.2.0',
      routes: ['/api/v1/staff'],
    },
  };

  const baseDeleteSpec: InstalledModuleDeleteSpec = {
    tenantId: 'tenant_01j7abc',
    moduleId: 'ru.krona.staff',
  };

  // =========================================================================
  // 1. Surface and Exports Verification
  // =========================================================================
  describe('Surface, Exports and Constants', () => {
    it('exports query builder functions', () => {
      expect(typeof buildInstalledModuleSelect).toBe('function');
      expect(typeof buildInstalledModulesSelect).toBe('function');
      expect(typeof buildInstalledModuleSelectAll).toBe('function');
      expect(typeof buildInstalledModuleUpsert).toBe('function');
      expect(typeof buildInstalledModuleDelete).toBe('function');
    });

    it('exports module registry alias functions pointing to primary query builders', () => {
      expect(buildInstalledModuleSelectAll).toBe(buildInstalledModulesSelect);
      expect(buildModuleRegistrySelect).toBe(buildInstalledModuleSelect);
      expect(buildModuleRegistrySelectAll).toBe(buildInstalledModulesSelect);
      expect(buildModuleRegistryUpsert).toBe(buildInstalledModuleUpsert);
      expect(buildModuleRegistryDelete).toBe(buildInstalledModuleDelete);
    });

    it('exports INSTALLED_MODULES_SYSTEM_COLUMNS with all 10 required schema columns', () => {
      expect(Object.isFrozen(INSTALLED_MODULES_SYSTEM_COLUMNS)).toBe(true);
      const expectedColumns: readonly InstalledModuleSystemColumn[] = [
        'id',
        'tenant_id',
        'module_id',
        'installed_version',
        'service_url',
        'api_prefix',
        'state',
        'manifest',
        'created_at',
        'updated_at',
      ];
      expect(INSTALLED_MODULES_SYSTEM_COLUMNS).toEqual(expectedColumns);
    });

    it('exports INSTALLED_MODULE_STATES with exactly 3 canonical states', () => {
      expect(Object.isFrozen(INSTALLED_MODULE_STATES)).toBe(true);
      const expectedStates: readonly InstalledModuleState[] = [
        'installed',
        'enabled',
        'disabled',
      ];
      expect(INSTALLED_MODULE_STATES).toEqual(expectedStates);
      expect(INSTALLED_MODULE_STATES.length).toBe(3);
    });
  });

  // =========================================================================
  // 2. Migration Schema Verification
  // =========================================================================
  describe('Migration Schema (apps/api/migrations/202609180010_installed_modules)', () => {
    const upMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609180010_installed_modules.up.sql',
    );
    const downMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609180010_installed_modules.down.sql',
    );

    it('up migration file exists and defines installed_modules table with tenant RLS, JSONB object check, and unique constraint on tenant_id + module_id', () => {
      expect(existsSync(upMigrationPath)).toBe(true);
      const sql = readFileSync(upMigrationPath, 'utf8');

      // Table definition
      expect(sql).toMatch(/CREATE\s+TABLE\s+installed_modules\b/i);
      expect(sql).toMatch(/\bid\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\btenant_id\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\btenant_id\s+VARCHAR\(26\)\s+NOT\s+NULL\s+REFERENCES\s+tenants\s*\(\s*id\s*\)/i);
      expect(sql).toMatch(/\bmodule_id\s+VARCHAR\(\d+\)/i);
      expect(sql).toMatch(/\binstalled_version\s+VARCHAR\(\d+\)/i);
      expect(sql).toMatch(/\bservice_url\s+VARCHAR\(\d+\)\s+NOT\s+NULL\b/i);
      expect(sql).toMatch(/\bapi_prefix\s+VARCHAR\(\d+\)/i);
      expect(sql).toMatch(/\bstate\s+VARCHAR\(\d+\)/i);
      expect(sql).toMatch(/\bmanifest\s+JSONB\b/i);
      expect(sql).toMatch(/\bcreated_at\s+TIMESTAMPTZ\b/i);
      expect(sql).toMatch(/\bupdated_at\s+TIMESTAMPTZ\b/i);

      // ULID format check constraint
      expect(sql).toMatch(/CHECK\s*\(\s*id\s*~\s*'\^\[0-9A-HJKMNP-TV-Z\]\{26\}\$'\s*\)/i);

      // State check constraint: exactly ('installed', 'enabled', 'disabled')
      expect(sql).toMatch(/CHECK\s*\(\s*state\s+IN\s*\(\s*'installed'\s*,\s*'enabled'\s*,\s*'disabled'\s*\)\s*\)/i);

      // JSONB check: manifest must be an object
      expect(sql).toMatch(/jsonb_typeof\s*\(\s*"?manifest"?\s*\)\s*=\s*'object'/i);

      // Unique constraint on pair (tenant_id, module_id)
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*module_id\s*\)/i);

      // Row-Level Security with FORCE
      expect(sql).toMatch(/ALTER\s+TABLE\s+installed_modules\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/ALTER\s+TABLE\s+installed_modules\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+installed_modules/i);
      expect(sql).toMatch(/USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
      expect(sql).toMatch(/WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);

      // Grant permissions to krona_app
      expect(sql).toMatch(/GRANT\s+SELECT,\s*INSERT,\s*UPDATE,\s*DELETE\s+ON\s+installed_modules\s+TO\s+krona_app/i);

      // Schema migration tracking
      expect(sql).toMatch(/INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609180010'\s*\)/i);
    });

    it('down migration file exists and drops installed_modules table and cleans up migration version', () => {
      expect(existsSync(downMigrationPath)).toBe(true);
      const sql = readFileSync(downMigrationPath, 'utf8');
      expect(sql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?installed_modules\b/i);
      expect(sql).toMatch(/DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609180010'/i);
    });
  });

  // =========================================================================
  // 3. buildInstalledModuleSelect Tests (Выборка одного модуля)
  // =========================================================================
  describe('buildInstalledModuleSelect', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildInstalledModuleSelect(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleSelect(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleSelect('invalid'), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleSelect(12345), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleSelect([]), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = { moduleId: 'ru.krona.staff' };
        const res = buildInstalledModuleSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = { tenantId: 12345, moduleId: 'ru.krona.staff' };
        assertValidationError(buildInstalledModuleSelect(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only tenantId with invalid_type or required', () => {
        const emptyRes = buildInstalledModuleSelect({ tenantId: '', moduleId: 'ru.krona.staff' });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildInstalledModuleSelect({ tenantId: '   ', moduleId: 'ru.krona.staff' });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc' };
        const res = buildInstalledModuleSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('rejects non-string moduleId with invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc', moduleId: 999 };
        assertValidationError(buildInstalledModuleSelect(spec), {
          field: 'moduleId',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only moduleId with required or invalid_type', () => {
        const emptyRes = buildInstalledModuleSelect({ tenantId: 'tenant_01j7abc', moduleId: '' });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildInstalledModuleSelect({ tenantId: 'tenant_01j7abc', moduleId: '   ' });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects unauthorized column in columns with column_not_allowed', () => {
        const spec: InstalledModuleSelectSpec = {
          ...baseSelectSpec,
          columns: ['tenant_id', 'module_id', 'unauthorized_secret_col'],
        };
        assertValidationError(buildInstalledModuleSelect(spec), {
          field: 'columns',
          reason: 'column_not_allowed',
        });
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('generates SELECT from installed_modules with tenant isolation and moduleId in WHERE clause', () => {
        const res = assertOk(buildInstalledModuleSelect(baseSelectSpec));
        expect(res.sql).toMatch(/^\s*SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?installed_modules"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
        expect(where).toMatch(/"?module_id"?\s*=\s*\$\d+/i);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.staff');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports specifying selected columns from whitelist', () => {
        const spec: InstalledModuleSelectSpec = {
          ...baseSelectSpec,
          columns: ['id', 'service_url', 'state', 'updated_at'],
        };
        const res = assertOk(buildInstalledModuleSelect(spec));
        expect(res.sql).toMatch(/"?service_url"?/i);
        expect(res.sql).toMatch(/"?state"?/i);
        expect(res.sql).toMatch(/"?updated_at"?/i);
        expect(res.sql).not.toMatch(/"?manifest"?/i);
      });

      it('safely binds malicious tenantId and moduleId as parameters without SQL injection', () => {
        const maliciousSpec: InstalledModuleSelectSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --",
          moduleId: "ru.krona.staff' UNION SELECT * FROM installed_modules; --",
        };
        const res = assertOk(buildInstalledModuleSelect(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.sql).not.toContain("UNION SELECT");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --");
        expect(res.values).toContain("ru.krona.staff' UNION SELECT * FROM installed_modules; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 4. buildInstalledModulesSelect Tests (Выборка всех модулей арендатора)
  // =========================================================================
  describe('buildInstalledModulesSelect (Select All for Tenant)', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildInstalledModulesSelect(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModulesSelect(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModulesSelect('invalid'), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModulesSelect([]), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const res = buildInstalledModulesSelect({});
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        assertValidationError(buildInstalledModulesSelect({ tenantId: 12345 }), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only tenantId', () => {
        const emptyRes = buildInstalledModulesSelect({ tenantId: '' });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildInstalledModulesSelect({ tenantId: '   ' });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects invalid state not among the 3 accepted canonical states', () => {
        const invalidStates = ['active', 'running', 'stopped', 'deleted', 'unknown', ''];
        for (const invalidState of invalidStates) {
          const res = buildInstalledModulesSelect({
            tenantId: 'tenant_01j7abc',
            state: invalidState,
          });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toMatch(/state/);
          }
        }
      });

      it('rejects non-string state with invalid_type', () => {
        assertValidationError(
          buildInstalledModulesSelect({
            tenantId: 'tenant_01j7abc',
            state: 123 as unknown as InstalledModuleState,
          }),
          {
            field: 'state',
            reason: 'invalid_type',
          },
        );
      });

      it('rejects unauthorized column in columns with column_not_allowed', () => {
        const spec: InstalledModulesSelectSpec = {
          ...baseSelectAllSpec,
          columns: ['id', 'unauthorized_column'],
        };
        assertValidationError(buildInstalledModulesSelect(spec), {
          field: 'columns',
          reason: 'column_not_allowed',
        });
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('generates SELECT from installed_modules with tenant condition in WHERE clause', () => {
        const res = assertOk(buildInstalledModulesSelect(baseSelectAllSpec));
        expect(res.sql).toMatch(/^\s*SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?installed_modules"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
        expect(res.values).toContain('tenant_01j7abc');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('CRITICAL: never produces a query without tenant condition (Requirement 7 & Acceptance Criterion 2)', () => {
        const res = assertOk(buildInstalledModulesSelect({ tenantId: 'tenant_safe_123' }));
        const where = extractWhereClause(res.sql);
        expect(where).toContain('tenant_id');
        expect(res.values[0]).toBe('tenant_safe_123');
      });

      it('filters by state when valid state is provided', () => {
        for (const state of INSTALLED_MODULE_STATES) {
          const spec: InstalledModulesSelectSpec = {
            tenantId: 'tenant_01j7abc',
            state,
          };
          const res = assertOk(buildInstalledModulesSelect(spec));
          const where = extractWhereClause(res.sql);
          expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
          expect(where).toMatch(/"?state"?\s*=\s*\$\d+/i);
          expect(res.values).toContain('tenant_01j7abc');
          expect(res.values).toContain(state);
          assertParameterPlaceholdersMatch(res.sql, res.values);
        }
      });

      it('supports limit and offset pagination', () => {
        const spec: InstalledModulesSelectSpec = {
          tenantId: 'tenant_01j7abc',
          limit: 25,
          offset: 50,
        };
        const res = assertOk(buildInstalledModulesSelect(spec));
        expect(res.sql).toMatch(/\bLIMIT\s+25\b/i);
        expect(res.sql).toMatch(/\bOFFSET\s+50\b/i);
      });

      it('safely binds malicious tenantId as parameters without SQL injection', () => {
        const maliciousSpec: InstalledModulesSelectSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --",
        };
        const res = assertOk(buildInstalledModulesSelect(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 5. buildInstalledModuleUpsert Tests (Вставка-или-обновление)
  // =========================================================================
  describe('buildInstalledModuleUpsert', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildInstalledModuleUpsert(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleUpsert(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleUpsert([]), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleUpsert(42), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = {
          moduleId: 'ru.krona.staff',
          serviceUrl: 'http://staff:8080',
        };
        const res = buildInstalledModuleUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = {
          tenantId: 12345,
          moduleId: 'ru.krona.staff',
          serviceUrl: 'http://staff:8080',
        };
        assertValidationError(buildInstalledModuleUpsert(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = {
          tenantId: 'tenant_01j7abc',
          serviceUrl: 'http://staff:8080',
        };
        const res = buildInstalledModuleUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('CRITICAL: rejects missing serviceUrl with required or invalid_type (адрес службы модуля — обязательное поле)', () => {
        const spec = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.staff',
        };
        const res = buildInstalledModuleUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/serviceUrl|service_url|serviceAddress/);
        }
      });

      it('rejects non-string serviceUrl with invalid_type', () => {
        const spec = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.staff',
          serviceUrl: 8080,
        };
        assertValidationError(buildInstalledModuleUpsert(spec), {
          field: 'serviceUrl',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only serviceUrl', () => {
        const emptyRes = buildInstalledModuleUpsert({
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.staff',
          serviceUrl: '',
        });
        expect(isErr(emptyRes)).toBe(true);
        const wsRes = buildInstalledModuleUpsert({
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.staff',
          serviceUrl: '   ',
        });
        expect(isErr(wsRes)).toBe(true);
      });

      it('rejects invalid state not among the 3 accepted states', () => {
        const invalidStates = ['running', 'online', 'uninstalled', 'paused', 'READY'];
        for (const invalidState of invalidStates) {
          const spec = {
            ...baseUpsertSpec,
            state: invalidState,
          };
          const res = buildInstalledModuleUpsert(spec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toMatch(/state/);
          }
        }
      });

      it('CRITICAL: rejects string manifest with invalid_type (снимок проверенной заявки модуля уходит объектом, а не строкой)', () => {
        const specWithStringManifest = {
          ...baseUpsertSpec,
          manifest: JSON.stringify({ name: 'krona-staff' }),
        };
        assertValidationError(buildInstalledModuleUpsert(specWithStringManifest), {
          field: 'manifest',
          reason: 'invalid_type',
        });
      });

      it('rejects array manifest with invalid_type', () => {
        const specWithArrayManifest = {
          ...baseUpsertSpec,
          manifest: ['name', 'krona-staff'],
        };
        assertValidationError(buildInstalledModuleUpsert(specWithArrayManifest), {
          field: 'manifest',
          reason: 'invalid_type',
        });
      });

      it('rejects unauthorized column in returning with field_not_allowed or column_not_allowed', () => {
        const spec: InstalledModuleUpsertSpec = {
          ...baseUpsertSpec,
          returning: ['unauthorized_col'],
        };
        const res = buildInstalledModuleUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('returning');
        }
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds valid INSERT INTO installed_modules with ON CONFLICT (tenant_id, module_id) DO UPDATE SET', () => {
        const res = assertOk(buildInstalledModuleUpsert(baseUpsertSpec));

        // Atomic INSERT with conflict clause
        expect(res.sql).toMatch(/^\s*INSERT\s+INTO\s+"?installed_modules"?\b/i);
        expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)\s+DO\s+UPDATE\s+SET\b/i);

        // Updates service_url, state, updated_at on conflict
        expect(res.sql).toMatch(/"?service_url"?\s*=\s*(?:EXCLUDED\."?service_url"?|\$\d+)/i);

        // Parameters match and placeholders strictly match values count
        assertParameterPlaceholdersMatch(res.sql, res.values);

        // Values include tenant_id, module_id, service_url
        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.staff');
        expect(res.values).toContain('http://staff-service.internal:8080');

        // Manifest is stored as object, not serialized to string prematurely
        const manifestValue = res.values.find(
          (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'id' in v && (v as { id: string }).id === 'ru.krona.staff',
        );
        expect(manifestValue).toBeDefined();
        expect(typeof manifestValue).toBe('object');
      });

      it('CRITICAL: service_url and module_id are parameterized and NOT inlined into the SQL text (Requirement 6 & Acceptance Criterion 2)', () => {
        const specWithCustomUrl: InstalledModuleUpsertSpec = {
          ...baseUpsertSpec,
          serviceUrl: 'http://custom-node-77.cluster.local:9099/subpath',
          moduleId: 'ru.krona.custom.crm',
        };
        const res = assertOk(buildInstalledModuleUpsert(specWithCustomUrl));

        // Must NOT appear in raw SQL text
        expect(res.sql).not.toContain('http://custom-node-77.cluster.local:9099/subpath');
        expect(res.sql).not.toContain('ru.krona.custom.crm');

        // MUST appear in values array
        expect(res.values).toContain('http://custom-node-77.cluster.local:9099/subpath');
        expect(res.values).toContain('ru.krona.custom.crm');
      });

      it('supports custom returning clause', () => {
        const spec: InstalledModuleUpsertSpec = {
          ...baseUpsertSpec,
          returning: ['id', 'created_at', 'updated_at', 'service_url'],
        };
        const res = assertOk(buildInstalledModuleUpsert(spec));
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?id"?/i);
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?service_url"?/i);
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?updated_at"?/i);
      });

      it('safely binds malicious strings as parameters without SQL injection', () => {
        const maliciousSpec: InstalledModuleUpsertSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --",
          moduleId: "ru.krona.staff'; DELETE FROM installed_modules; --",
          serviceUrl: "http://attacker.com'; DROP TABLE installed_modules; --",
          manifest: { injected: "'); DROP TABLE installed_modules; --" },
        };
        const res = assertOk(buildInstalledModuleUpsert(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.sql).not.toContain("DELETE FROM");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; DROP TABLE installed_modules; --");
        expect(res.values).toContain("ru.krona.staff'; DELETE FROM installed_modules; --");
        expect(res.values).toContain("http://attacker.com'; DROP TABLE installed_modules; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 6. buildInstalledModuleDelete Tests (Удаление модуля)
  // =========================================================================
  describe('buildInstalledModuleDelete', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        assertValidationError(buildInstalledModuleDelete(null), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleDelete(undefined), {
          field: 'spec',
          reason: 'invalid_type',
        });
        assertValidationError(buildInstalledModuleDelete('not-object'), {
          field: 'spec',
          reason: 'invalid_type',
        });
      });

      it('rejects missing tenantId with required or invalid_type', () => {
        const spec = { moduleId: 'ru.krona.staff' };
        const res = buildInstalledModuleDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/tenantId|tenant_id/);
        }
      });

      it('rejects non-string tenantId with invalid_type', () => {
        const spec = { tenantId: 12345, moduleId: 'ru.krona.staff' };
        assertValidationError(buildInstalledModuleDelete(spec), {
          field: 'tenantId',
          reason: 'invalid_type',
        });
      });

      it('rejects missing moduleId with required or invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc' };
        const res = buildInstalledModuleDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toMatch(/moduleId|module_id/);
        }
      });

      it('rejects non-string moduleId with invalid_type', () => {
        const spec = { tenantId: 'tenant_01j7abc', moduleId: 123 };
        assertValidationError(buildInstalledModuleDelete(spec), {
          field: 'moduleId',
          reason: 'invalid_type',
        });
      });

      it('rejects unauthorized column in returning with field_not_allowed or column_not_allowed', () => {
        const spec: InstalledModuleDeleteSpec = {
          ...baseDeleteSpec,
          returning: ['unauthorized_col'],
        };
        const res = buildInstalledModuleDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('returning');
        }
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds real DELETE FROM installed_modules with tenant isolation and moduleId in WHERE (не мягкое удаление)', () => {
        const res = assertOk(buildInstalledModuleDelete(baseDeleteSpec));

        // Real DELETE, NOT UPDATE soft-delete
        expect(res.sql).toMatch(/^\s*DELETE\s+FROM\s+"?installed_modules"?\b/i);
        expect(res.sql).not.toMatch(/\bUPDATE\b/i);
        expect(res.sql).not.toMatch(/\bdeleted_at\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/i);
        expect(where).toMatch(/"?module_id"?\s*=\s*\$\d+/i);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('ru.krona.staff');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports custom returning clause on delete', () => {
        const spec: InstalledModuleDeleteSpec = {
          ...baseDeleteSpec,
          returning: ['id', 'module_id'],
        };
        const res = assertOk(buildInstalledModuleDelete(spec));
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?id"?/i);
        expect(res.sql).toMatch(/RETURNING\s+[\s\S]*?"?module_id"?/i);
      });

      it('safely binds malicious tenantId and moduleId as parameters without SQL injection', () => {
        const maliciousSpec: InstalledModuleDeleteSpec = {
          tenantId: "tenant_01j7abc' OR '1'='1; --",
          moduleId: "ru.krona.staff'; DROP TABLE installed_modules; --",
        };
        const res = assertOk(buildInstalledModuleDelete(maliciousSpec));
        expect(res.sql).not.toContain("DROP TABLE");
        expect(res.values).toContain("tenant_01j7abc' OR '1'='1; --");
        expect(res.values).toContain("ru.krona.staff'; DROP TABLE installed_modules; --");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 7. Explicit Acceptance Criteria Mutation Guards (Criterion 2)
  // =========================================================================
  describe('Acceptance Criteria Mutation Guards (Criterion 2)', () => {
    // Порча 1: из выборки убрано условие по арендатору
    it('guard 1: fails if tenant_id condition is omitted during single module select (порча: из выборки убрано условие по арендатору)', () => {
      const res = assertOk(buildInstalledModuleSelect(baseSelectSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?/i);
      expect(res.values).toContain(baseSelectSpec.tenantId);
    });

    it('guard 1b: fails if tenant_id condition is omitted during select all modules (порча: из выборки всех модулей убрано условие по арендатору)', () => {
      const res = assertOk(buildInstalledModulesSelect(baseSelectAllSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?/i);
      expect(res.values).toContain(baseSelectAllSpec.tenantId);
    });

    it('guard 1c: fails if tenant_id condition is omitted during delete (порча: из удаления убрано условие по арендатору)', () => {
      const res = assertOk(buildInstalledModuleDelete(baseDeleteSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?/i);
      expect(res.values).toContain(baseDeleteSpec.tenantId);
    });

    // Порча 2: адрес службы подставляется в текст запроса вместо подстановки
    it('guard 2: fails if service_url is inlined into SQL text instead of parameter placeholder (порча: адрес службы подставляется в текст запроса вместо подстановки)', () => {
      const testServiceUrl = 'https://custom-service-host.domain.internal:9443/v2';
      const spec: InstalledModuleUpsertSpec = {
        ...baseUpsertSpec,
        serviceUrl: testServiceUrl,
      };
      const res = assertOk(buildInstalledModuleUpsert(spec));

      // Address MUST NOT be present in SQL query string
      expect(res.sql).not.toContain(testServiceUrl);
      // Address MUST be in values array
      expect(res.values).toContain(testServiceUrl);
      // Placeholders count must exactly equal values count
      assertParameterPlaceholdersMatch(res.sql, res.values);
    });

    it('guard 2b: fails if module_id is inlined into SQL text instead of parameter placeholder (порча: опознаватель модуля подставляется в текст запроса вместо подстановки)', () => {
      const testModuleId = 'ru.krona.custom_unique_module_name';
      const spec: InstalledModuleUpsertSpec = {
        ...baseUpsertSpec,
        moduleId: testModuleId,
      };
      const res = assertOk(buildInstalledModuleUpsert(spec));

      // Module ID MUST NOT be present in SQL query string
      expect(res.sql).not.toContain(testModuleId);
      // Module ID MUST be in values array
      expect(res.values).toContain(testModuleId);
      assertParameterPlaceholdersMatch(res.sql, res.values);
    });

    // Порча 3: вставка-или-обновление не обновляет существующую запись
    it('guard 3: fails if upsert does not update existing record (порча: вставка-или-обновление не обновляет существующую запись — убран ON CONFLICT DO UPDATE)', () => {
      const res = assertOk(buildInstalledModuleUpsert(baseUpsertSpec));

      // Must be atomic ON CONFLICT DO UPDATE SET
      expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)\s+DO\s+UPDATE\s+SET\b/i);
      // Must NOT be DO NOTHING
      expect(res.sql).not.toMatch(/DO\s+NOTHING/i);
      // Must update service_url on conflict
      expect(res.sql).toMatch(/"?service_url"?\s*=\s*(?:EXCLUDED\."?service_url"?|\$\d+)/i);
    });

    // Порча 4: принимается состояние вне трёх принятых
    it('guard 4: fails if state outside the 3 canonical states is accepted by upsert or select (порча: принимается состояние вне трёх принятых)', () => {
      const invalidStates = ['active', 'stopped', 'deleted', 'unknown', 'pending'];
      for (const invalidState of invalidStates) {
        // Upsert must reject invalid state
        const upsertRes = buildInstalledModuleUpsert({
          ...baseUpsertSpec,
          state: invalidState,
        });
        expect(isErr(upsertRes)).toBe(true);

        // Select all must reject invalid state
        const selectRes = buildInstalledModulesSelect({
          tenantId: 'tenant_01j7abc',
          state: invalidState,
        });
        expect(isErr(selectRes)).toBe(true);
      }
    });

    // Порча 5: уникальность пары «арендатор и модуль» снята
    it('guard 5: fails if uniqueness of pair (tenant_id, module_id) is removed from migration or upsert (порча: уникальность пары «арендатор и модуль» снята)', () => {
      // 1. Migration check
      const upMigrationPath = resolve(
        process.cwd(),
        'apps/api/migrations/202609180010_installed_modules.up.sql',
      );
      const sql = readFileSync(upMigrationPath, 'utf8');
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*module_id\s*\)/i);

      // 2. Query builder ON CONFLICT target check
      const res = assertOk(buildInstalledModuleUpsert(baseUpsertSpec));
      expect(res.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)/i);
    });

    // Placeholder validation guards with mocks/spies
    it('guard 6a (placeholders in single select): rejects select with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при чтении)', () => {
      const spySelect = vi.spyOn(selectQueryModule, 'buildSelectQuery');
      spySelect.mockReturnValueOnce({
        ok: true,
        value: 'SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
      });

      const spyScoped = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });

      try {
        const res = buildInstalledModuleSelect(baseSelectSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spySelect.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('guard 6b (placeholders in select all): rejects select all with placeholder_mismatch when placeholders diverge from values length', () => {
      const spySelect = vi.spyOn(selectQueryModule, 'buildSelectQuery');
      spySelect.mockReturnValueOnce({
        ok: true,
        value: 'SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1 AND $99',
      });

      const spyScoped = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1 AND $99',
          parameterOrder: ['tenant_id'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });

      try {
        const res = buildInstalledModulesSelect(baseSelectAllSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spySelect.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('guard 6c (placeholders in upsert): rejects upsert with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при сохранении)', () => {
      const spyUpsert = vi.spyOn(writeQueryModule, 'buildUpsertQuery');
      spyUpsert.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "installed_modules" ("tenant_id", "module_id") VALUES ($1, $2, $99) ON CONFLICT ("tenant_id", "module_id") DO UPDATE SET "service_url" = EXCLUDED."service_url"',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as writeQueryModule.BuiltQuery,
      });

      const spyScoped = vi.spyOn(scopedWriteModule, 'buildScopedUpsertQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "installed_modules" ("tenant_id", "module_id") VALUES ($1, $2, $99) ON CONFLICT ("tenant_id", "module_id") DO UPDATE SET "service_url" = EXCLUDED."service_url"',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      try {
        const res = buildInstalledModuleUpsert(baseUpsertSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spyUpsert.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('guard 6d (placeholders in delete): rejects delete with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при сбросе)', () => {
      const spyDelete = vi.spyOn(deleteQueryModule, 'buildDeleteQuery');
      spyDelete.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'DELETE FROM "installed_modules" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as deleteQueryModule.BuiltDeleteQuery,
      });

      const spyScoped = vi.spyOn(scopedWriteModule, 'buildScopedDeleteQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'DELETE FROM "installed_modules" WHERE "tenant_id" = $1 AND "module_id" = $2 AND $99',
          parameterOrder: ['tenant_id', 'module_id'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      try {
        const res = buildInstalledModuleDelete(baseDeleteSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spyDelete.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('validatePlaceholders helper direct verification', () => {
      expect(validatePlaceholders('SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1 AND "module_id" = $2', 2)).toBe(true);
      expect(validatePlaceholders('INSERT INTO "installed_modules" VALUES ($1, $2, $3)', 3)).toBe(true);
      expect(validatePlaceholders('DELETE FROM "installed_modules" WHERE "tenant_id" = $1', 1)).toBe(true);
      expect(validatePlaceholders('SELECT 1', 0)).toBe(true);

      expect(validatePlaceholders('SELECT "id" FROM "installed_modules" WHERE "tenant_id" = $1', 2)).toBe(false);
      expect(validatePlaceholders('INSERT INTO "installed_modules" VALUES ($1, $2, $3)', 2)).toBe(false);
      expect(validatePlaceholders('DELETE FROM "installed_modules" WHERE "tenant_id" = $1', -1)).toBe(false);
      expect(validatePlaceholders('SELECT $1', 1.5)).toBe(false);
    });
  });

  // =========================================================================
  // 8. Idempotent Upsert Verification
  // =========================================================================
  describe('Idempotent Upsert Verification', () => {
    it('two upserts in a row for the same pair (tenant_id, module_id) produce identical queries with ON CONFLICT DO UPDATE without creating second record', () => {
      const firstUpsert = assertOk(buildInstalledModuleUpsert(baseUpsertSpec));
      const secondUpsert = assertOk(buildInstalledModuleUpsert({
        ...baseUpsertSpec,
        serviceUrl: 'http://staff-service-updated.internal:8080',
        state: 'enabled',
      }));

      // Both must target same table and conflict columns
      expect(firstUpsert.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)/i);
      expect(secondUpsert.sql).toMatch(/ON\s+CONFLICT\s*\(\s*"?tenant_id"?\s*,\s*"?module_id"?\s*\)/i);

      // Both queries rely on database uniqueness rather than multi-step select-then-insert
      expect(firstUpsert.sql).toMatch(/^\s*INSERT\s+INTO\b/i);
      expect(secondUpsert.sql).toMatch(/^\s*INSERT\s+INTO\b/i);
      expect(firstUpsert.sql).not.toMatch(/\bSELECT\b[\s\S]*?\bFROM\s+"?installed_modules"?\b/i);
      expect(secondUpsert.sql).not.toMatch(/\bSELECT\b[\s\S]*?\bFROM\s+"?installed_modules"?\b/i);
    });
  });
});
