import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { RESERVED_KEYS } from '../../../packages/core/src/field-definition.js';

describe('FND-API-54: Entity Engine tables migration constraints and RLS security', () => {
  const upSqlPath = resolve(__dirname, '../migrations/202609170010_entity_engine.up.sql');
  const downSqlPath = resolve(
    __dirname,
    '../migrations/202609170010_entity_engine.down.sql',
  );

  const upSql = readFileSync(upSqlPath, 'utf8');
  const downSql = readFileSync(downSqlPath, 'utf8');

  describe('Migration files existence and transaction wrapping', () => {
    it('loads non-empty up and down SQL files', () => {
      expect(existsSync(upSqlPath)).toBe(true);
      expect(existsSync(downSqlPath)).toBe(true);
      expect(upSql.trim().length).toBeGreaterThan(0);
      expect(downSql.trim().length).toBeGreaterThan(0);
    });

    it('up.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
      const trimmed = upSql.trim();
      expect(trimmed).toMatch(/^BEGIN;/i);
      expect(trimmed).toMatch(/COMMIT;$/i);
    });

    it('down.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
      const trimmed = downSql.trim();
      expect(trimmed).toMatch(/^BEGIN;/i);
      expect(trimmed).toMatch(/COMMIT;$/i);
    });

    it('up.sql records version 202609170010 in schema_migrations', () => {
      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609170010'\s*\);/i,
      );
    });

    it('down.sql deletes version 202609170010 from schema_migrations', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170010';/i,
      );
    });

    it('up.sql does not throw unimplemented error or contain placeholder stubs', () => {
      expect(upSql).not.toMatch(/RAISE\s+EXCEPTION\s+.*?не реализовано/i);
      expect(upSql).not.toMatch(/throw\s+['"]не реализовано/i);
    });
  });

  describe('Table entity_types definition and constraints', () => {
    it('creates table entity_types', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?entity_types\s*\(/i);
    });

    it('defines id VARCHAR(26) PRIMARY KEY', () => {
      expect(upSql).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
    });

    it('defines tenant_id VARCHAR(26) NOT NULL referencing tenants(id)', () => {
      expect(upSql).toMatch(
        /tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL\s+REFERENCES\s+tenants\s*\(\s*id\s*\)/i,
      );
    });

    it('defines slug VARCHAR(63) NOT NULL with check matching identifier regex ^[a-z][a-z0-9_]{0,62}$', () => {
      expect(upSql).toMatch(/slug\s+VARCHAR\s*\(\s*63\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/slug\s*~\s*'\^\[a-z]\[a-z0-9_]\{0,62\}\$'/);
    });

    it('defines name VARCHAR(255) NOT NULL', () => {
      expect(upSql).toMatch(/name\s+VARCHAR\s*\(\s*255\s*\)\s+NOT\s+NULL/i);
    });

    it('defines is_system BOOLEAN NOT NULL DEFAULT false', () => {
      expect(upSql).toMatch(/is_system\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+false/i);
    });

    it('defines created_at and updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP', () => {
      expect(upSql).toMatch(
        /created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i,
      );
      expect(upSql).toMatch(
        /updated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i,
      );
    });

    it('enforces UNIQUE (tenant_id, slug)', () => {
      expect(upSql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*slug\s*\)/i);
    });

    it('enforces UNIQUE (tenant_id, id) for composite foreign key targets', () => {
      expect(upSql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*id\s*\)/i);
    });
  });

  describe('Table field_definitions definition and constraints', () => {
    it('creates table field_definitions', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?field_definitions\s*\(/i);
    });

    it('defines id VARCHAR(26) PRIMARY KEY and tenant_id VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
      expect(upSql).toMatch(/tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('defines entity_type_id VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/entity_type_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('enforces composite foreign key (tenant_id, entity_type_id) REFERENCES entity_types (tenant_id, id)', () => {
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*entity_type_id\s*\)\s+REFERENCES\s+entity_types\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('does NOT use unisolated simple reference REFERENCES entity_types(id) on field_definitions', () => {
      const fieldDefsBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?field_definitions\s*\(([\s\S]*?)\);/i,
      );
      if (!fieldDefsBlockMatch) {
        throw new Error('field_definitions table definition block not found');
      }
      const block = fieldDefsBlockMatch[1];
      expect(block).not.toMatch(/REFERENCES\s+entity_types\s*\(\s*id\s*\)/i);
    });

    it('defines key VARCHAR(63) NOT NULL with identifier format check', () => {
      expect(upSql).toMatch(/key\s+VARCHAR\s*\(\s*63\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/key\s*~\s*'\^\[a-z]\[a-z0-9_]\{0,62\}\$'/);
    });

    it('defines field_type VARCHAR(16) NOT NULL with check matching exactly the 7 core types', () => {
      expect(upSql).toMatch(/field_type\s+VARCHAR\s*\(\s*16\s*\)\s+NOT\s+NULL/i);

      const fieldTypeMatch = upSql.match(
        /field_type\s+IN\s*\(\s*([^)]+)\s*\)/i,
      );
      if (!fieldTypeMatch) {
        throw new Error('field_type IN check constraint not found');
      }
      const rawTypes = fieldTypeMatch[1]
        .split(',')
        .map((t) => t.trim().replace(/^'|'$/g, ''));
      const typeSet = new Set(rawTypes);

      const expectedTypes = ['text', 'integer', 'boolean', 'date', 'datetime', 'money', 'json'];
      expect(typeSet.size).toBe(expectedTypes.length);
      for (const expected of expectedTypes) {
        expect(typeSet.has(expected)).toBe(true);
      }
    });

    it('defines is_required BOOLEAN NOT NULL DEFAULT false', () => {
      expect(upSql).toMatch(/is_required\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+false/i);
    });

    it('defines validation_rules JSONB NOT NULL DEFAULT {} with object type check', () => {
      expect(upSql).toMatch(/validation_rules\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb/i);
      expect(upSql).toMatch(/CHECK\s*\(\s*jsonb_typeof\s*\(\s*validation_rules\s*\)\s*=\s*'object'\s*\)/i);
    });

    it('enforces UNIQUE (tenant_id, entity_type_id, key)', () => {
      expect(upSql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*entity_type_id\s*,\s*key\s*\)/i);
    });

    it('prohibits reserved keys with CHECK constraint matching RESERVED_KEYS exactly', () => {
      const reservedMatch = upSql.match(
        /key\s+NOT\s+IN\s*\(\s*([^)]+)\s*\)/i,
      );
      if (!reservedMatch) {
        throw new Error('key NOT IN check constraint not found');
      }
      const rawReserved = reservedMatch[1]
        .split(',')
        .map((k) => k.trim().replace(/^'|'$/g, ''));
      const reservedSet = new Set(rawReserved);

      expect(reservedSet.size).toBe(RESERVED_KEYS.size);
      for (const key of RESERVED_KEYS) {
        expect(reservedSet.has(key)).toBe(true);
      }
    });
  });

  describe('Table entity_records definition and constraints', () => {
    it('creates table entity_records', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?entity_records\s*\(/i);
    });

    it('defines id VARCHAR(26) PRIMARY KEY and tenant_id VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
      expect(upSql).toMatch(/tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('defines entity_type_id VARCHAR(26) NOT NULL with composite foreign key', () => {
      expect(upSql).toMatch(/entity_type_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*entity_type_id\s*\)\s+REFERENCES\s+entity_types\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('does NOT use unisolated simple reference REFERENCES entity_types(id) on entity_records', () => {
      const entityRecordsBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?entity_records\s*\(([\s\S]*?)\);/i,
      );
      if (!entityRecordsBlockMatch) {
        throw new Error('entity_records table definition block not found');
      }
      const block = entityRecordsBlockMatch[1];
      expect(block).not.toMatch(/REFERENCES\s+entity_types\s*\(\s*id\s*\)/i);
    });

    it('defines fields JSONB NOT NULL DEFAULT {} with object type check', () => {
      expect(upSql).toMatch(/fields\s+JSONB\s+NOT\s+NULL\s+DEFAULT\s+'\{\}'::jsonb/i);
      expect(upSql).toMatch(/CHECK\s*\(\s*jsonb_typeof\s*\(\s*fields\s*\)\s*=\s*'object'\s*\)/i);
    });

    it('defines owner_id VARCHAR(26) NULL', () => {
      expect(upSql).toMatch(/owner_id\s+VARCHAR\s*\(\s*26\s*\)\s+NULL/i);
    });

    it('defines created_at, updated_at, and soft-delete deleted_at TIMESTAMPTZ NULL', () => {
      expect(upSql).toMatch(/created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i);
      expect(upSql).toMatch(/updated_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i);
      expect(upSql).toMatch(/deleted_at\s+TIMESTAMPTZ\s+(?:DEFAULT\s+)?NULL/i);
    });

    it('enforces UNIQUE (tenant_id, id) on entity_records', () => {
      expect(upSql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*id\s*\)/i);
    });

    it('creates composite index for scoped selection (tenant_id, entity_type_id, id)', () => {
      expect(upSql).toMatch(
        /CREATE\s+INDEX\s+[\s\S]*?ON\s+entity_records\s*\(\s*tenant_id\s*,\s*entity_type_id\s*,\s*id\s*\)/i,
      );
    });

    it('creates GIN index on fields JSONB column for search', () => {
      expect(upSql).toMatch(
        /CREATE\s+INDEX\s+[\s\S]*?ON\s+entity_records\s+USING\s+gin\s*\(\s*fields\s*\)/i,
      );
    });
  });

  describe('Row Level Security and permissions across all three tables', () => {
    const requiredTables = ['entity_types', 'field_definitions', 'entity_records'] as const;

    for (const tableName of requiredTables) {
      it(`enables ROW LEVEL SECURITY on ${tableName}`, () => {
        const pattern = new RegExp(
          `ALTER\\s+TABLE\\s+${tableName}\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY\\s*;`,
          'i',
        );
        expect(upSql).toMatch(pattern);
      });

      it(`forces ROW LEVEL SECURITY on ${tableName}`, () => {
        const pattern = new RegExp(
          `ALTER\\s+TABLE\\s+${tableName}\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY\\s*;`,
          'i',
        );
        expect(upSql).toMatch(pattern);
      });

      it(`defines tenant_isolation policy with both USING and WITH CHECK on ${tableName}`, () => {
        const pattern = new RegExp(
          `CREATE\\s+POLICY\\s+tenant_isolation\\s+ON\\s+${tableName}[\\s\\S]*?USING\\s*\\(\\s*tenant_id\\s*=\\s*current_tenant_id\\(\\)\\s*\\)[\\s\\S]*?WITH\\s+CHECK\\s*\\(\\s*tenant_id\\s*=\\s*current_tenant_id\\(\\)\\s*\\)`,
          'i',
        );
        expect(upSql).toMatch(pattern);
      });

      it(`grants CRUD operations on ${tableName} to krona_app`, () => {
        const pattern = new RegExp(
          `GRANT\\s+SELECT\\s*,\\s*INSERT\\s*,\\s*UPDATE\\s*,\\s*DELETE\\s+ON\\s+${tableName}\\s+TO\\s+krona_app\\s*;`,
          'i',
        );
        expect(upSql).toMatch(pattern);
      });
    }
  });

  describe('Rollback down.sql behavior', () => {
    it('drops entity_records, field_definitions, and entity_types in reverse dependency order', () => {
      const recordsDropIndex = downSql.indexOf('entity_records');
      const fieldsDropIndex = downSql.indexOf('field_definitions');
      const typesDropIndex = downSql.indexOf('entity_types');

      expect(recordsDropIndex).toBeGreaterThan(-1);
      expect(fieldsDropIndex).toBeGreaterThan(recordsDropIndex);
      expect(typesDropIndex).toBeGreaterThan(fieldsDropIndex);
    });

    it('drops all three tables with DROP TABLE IF EXISTS', () => {
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?entity_records\s*;/i);
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?field_definitions\s*;/i);
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?entity_types\s*;/i);
    });

    it('reverses schema_migrations insertion', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170010';/i,
      );
    });
  });

  describe('FND-API-54 finding: composite tenant owner foreign key migration (202609170030)', () => {
    const ownerTenantUpSqlPath = resolve(
      __dirname,
      '../migrations/202609170030_entity_records_owner_tenant.up.sql',
    );
    const ownerTenantDownSqlPath = resolve(
      __dirname,
      '../migrations/202609170030_entity_records_owner_tenant.down.sql',
    );

    const getOwnerTenantUpSql = () =>
      existsSync(ownerTenantUpSqlPath) ? readFileSync(ownerTenantUpSqlPath, 'utf8') : '';
    const getOwnerTenantDownSql = () =>
      existsSync(ownerTenantDownSqlPath) ? readFileSync(ownerTenantDownSqlPath, 'utf8') : '';

    describe('Migration files existence and transaction wrapping', () => {
      it('loads non-empty up and down SQL files', () => {
        expect(existsSync(ownerTenantUpSqlPath)).toBe(true);
        expect(existsSync(ownerTenantDownSqlPath)).toBe(true);
        expect(getOwnerTenantUpSql().trim().length).toBeGreaterThan(0);
        expect(getOwnerTenantDownSql().trim().length).toBeGreaterThan(0);
      });

      it('up.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
        const trimmed = getOwnerTenantUpSql().trim();
        expect(trimmed).toMatch(/^BEGIN;/i);
        expect(trimmed).toMatch(/COMMIT;$/i);
      });

      it('down.sql is wrapped in a transaction starting with BEGIN; and ending with COMMIT;', () => {
        const trimmed = getOwnerTenantDownSql().trim();
        expect(trimmed).toMatch(/^BEGIN;/i);
        expect(trimmed).toMatch(/COMMIT;$/i);
      });

      it('up.sql records version 202609170030 in schema_migrations', () => {
        expect(getOwnerTenantUpSql()).toMatch(
          /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609170030'\s*\);/i,
        );
      });

      it('down.sql deletes version 202609170030 from schema_migrations', () => {
        expect(getOwnerTenantDownSql()).toMatch(
          /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170030';/i,
        );
      });

      it('up.sql does not throw unimplemented error or contain placeholder stubs', () => {
        expect(getOwnerTenantUpSql()).not.toMatch(/RAISE\s+EXCEPTION\s+.*?не реализовано/i);
        expect(getOwnerTenantUpSql()).not.toMatch(/throw\s+['"]не реализовано/i);
      });
    });

    describe('Dropping existing unisolated owner foreign key constraint', () => {
      it('dynamically locates and drops the existing owner constraint via pg_constraint on entity_records', () => {
        const up = getOwnerTenantUpSql();
        expect(up).toMatch(/pg_constraint/i);
        expect(up).toMatch(/entity_records/i);
        expect(up).toMatch(/ALTER\s+TABLE\s+entity_records\s+DROP\s+CONSTRAINT/i);
      });
    });

    describe('Composite foreign key constraint on (tenant_id, owner_id)', () => {
      it('adds composite foreign key constraint entity_records_owner_tenant_fk on (tenant_id, owner_id) referencing users(tenant_id, id)', () => {
        expect(getOwnerTenantUpSql()).toMatch(
          /ALTER\s+TABLE\s+entity_records\s+ADD\s+CONSTRAINT\s+entity_records_owner_tenant_fk\s+FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*owner_id\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
        );
      });

      it('enforces composite relationship (tenant_id, owner_id) referencing users (tenant_id, id)', () => {
        expect(getOwnerTenantUpSql()).toMatch(
          /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*owner_id\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
        );
      });
    });

    describe('Rollback down.sql actions', () => {
      it('drops composite foreign key constraint entity_records_owner_tenant_fk', () => {
        expect(getOwnerTenantDownSql()).toMatch(
          /ALTER\s+TABLE\s+entity_records\s+DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?entity_records_owner_tenant_fk/i,
        );
      });

      it('restores foreign key referencing users(id)', () => {
        expect(getOwnerTenantDownSql()).toMatch(
          /ALTER\s+TABLE\s+entity_records\s+ADD\s+(?:CONSTRAINT\s+\w+\s+)?FOREIGN\s+KEY\s*\(\s*owner_id\s*\)\s+REFERENCES\s+users\s*\(\s*id\s*\)/i,
        );
      });
    });
  });
});
