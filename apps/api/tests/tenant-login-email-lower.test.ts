import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('FND-API-53: tenant_login_email_lower migration and function contract', () => {
  const migrationsDir = resolve(__dirname, '../migrations');
  const upSqlPath = resolve(migrationsDir, '202609160050_tenant_login_email_lower.up.sql');
  const downSqlPath = resolve(migrationsDir, '202609160050_tenant_login_email_lower.down.sql');
  const oldUpSqlPath = resolve(migrationsDir, '202609160020_tenant_login_principal.up.sql');
  const oldDownSqlPath = resolve(migrationsDir, '202609160020_tenant_login_principal.down.sql');

  const upSql = readFileSync(upSqlPath, 'utf8');
  const downSql = readFileSync(downSqlPath, 'utf8');
  const oldUpSql = readFileSync(oldUpSqlPath, 'utf8');
  const oldDownSql = readFileSync(oldDownSqlPath, 'utf8');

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

    it('up.sql records version 202609160050 in schema_migrations', () => {
      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160050'\s*\);/i,
      );
    });

    it('down.sql removes version 202609160050 from schema_migrations', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160050';/i,
      );
    });

    it('historical migration 202609160020 files are left unchanged', () => {
      expect(existsSync(oldUpSqlPath)).toBe(true);
      expect(existsSync(oldDownSqlPath)).toBe(true);
      expect(oldUpSql).toMatch(/INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160020'\s*\);/i);
      expect(oldDownSql).toMatch(/DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160020';/i);
    });
  });

  describe('Function replacement and email normalization', () => {
    it('up.sql uses CREATE OR REPLACE FUNCTION find_tenant_login_principal', () => {
      expect(upSql).toMatch(
        /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*candidate_domain\s+TEXT\s*,\s*candidate_email\s+TEXT\s*\)/i,
      );
    });

    it('up.sql normalizes both sides of email comparison using lower()', () => {
      expect(upSql).toMatch(/lower\s*\(\s*users\.email\s*\)\s*=\s*lower\s*\(\s*candidate_email\s*\)/i);
      expect(upSql).not.toMatch(/lower\s*\(\s*users\.email\s*\)\s*=\s*candidate_email\b/i);
    });

    it('down.sql uses CREATE OR REPLACE FUNCTION to restore previous definition', () => {
      expect(downSql).toMatch(
        /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*candidate_domain\s+TEXT\s*,\s*candidate_email\s+TEXT\s*\)/i,
      );
    });

    it('down.sql reverts email comparison back to single lower() on users.email', () => {
      expect(downSql).toMatch(/lower\s*\(\s*users\.email\s*\)\s*=\s*candidate_email;/i);
      expect(downSql).not.toMatch(/lower\s*\(\s*candidate_email\s*\)/i);
    });
  });

  describe('Preservation of function security attributes, search_path, and privileges', () => {
    it('preserves LANGUAGE sql', () => {
      expect(upSql).toMatch(/LANGUAGE\s+sql/i);
      expect(downSql).toMatch(/LANGUAGE\s+sql/i);
    });

    it('preserves STABLE volatility', () => {
      expect(upSql).toMatch(/\bSTABLE\b/);
      expect(downSql).toMatch(/\bSTABLE\b/);
    });

    it('preserves SECURITY DEFINER', () => {
      expect(upSql).toMatch(/\bSECURITY\s+DEFINER\b/i);
      expect(downSql).toMatch(/\bSECURITY\s+DEFINER\b/i);
    });

    it('preserves SET search_path = pg_catalog, public', () => {
      expect(upSql).toMatch(/SET\s+search_path\s*=\s*pg_catalog\s*,\s*public/i);
      expect(downSql).toMatch(/SET\s+search_path\s*=\s*pg_catalog\s*,\s*public/i);
    });

    it('preserves SET row_security = off', () => {
      expect(upSql).toMatch(/SET\s+row_security\s*=\s*off/i);
      expect(downSql).toMatch(/SET\s+row_security\s*=\s*off/i);
    });

    it('preserves REVOKE ALL ON FUNCTION from PUBLIC', () => {
      expect(upSql).toMatch(
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*TEXT\s*,\s*TEXT\s*\)\s+FROM\s+PUBLIC\s*;/i,
      );
      expect(downSql).toMatch(
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*TEXT\s*,\s*TEXT\s*\)\s+FROM\s+PUBLIC\s*;/i,
      );
    });

    it('preserves GRANT EXECUTE ON FUNCTION to krona_app', () => {
      expect(upSql).toMatch(
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*TEXT\s*,\s*TEXT\s*\)\s+TO\s+krona_app\s*;/i,
      );
      expect(downSql).toMatch(
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+find_tenant_login_principal\s*\(\s*TEXT\s*,\s*TEXT\s*\)\s+TO\s+krona_app\s*;/i,
      );
    });
  });

  describe('Preservation of return table structure and query joins', () => {
    it('returns table matching exact columns and types from 202609160020', () => {
      const upReturns = upSql.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i);
      const oldReturns = oldUpSql.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*LANGUAGE/i);

      expect(upReturns).not.toBeNull();
      expect(oldReturns).not.toBeNull();

      const normalizeTableCols = (str: string) =>
        str
          .split(',')
          .map((s) => s.trim().replace(/\s+/g, ' ').toLowerCase())
          .filter(Boolean);

      expect(normalizeTableCols(upReturns![1])).toEqual(normalizeTableCols(oldReturns![1]));
    });

    it('retains all essential tables, joins, and filters', () => {
      expect(upSql).toMatch(/FROM\s+public\.tenant_domains/i);
      expect(upSql).toMatch(/JOIN\s+public\.users\s+ON\s+users\.tenant_id\s*=\s*tenant_domains\.tenant_id/i);
      expect(upSql).toMatch(/JOIN\s+public\.tenants\s+ON\s+tenants\.id\s*=\s*users\.tenant_id/i);
      expect(upSql).toMatch(/FROM\s+public\.user_roles/i);
      expect(upSql).toMatch(/JOIN\s+public\.roles/i);
      expect(upSql).toMatch(/WHERE\s+tenant_domains\.domain\s*=\s*candidate_domain/i);
      expect(upSql).toMatch(/users\.deleted_at\s+IS\s+NULL/i);
      expect(upSql).toMatch(/lower\s*\(\s*users\.email\s*\)\s*=\s*lower\s*\(\s*candidate_email\s*\)/i);
    });
  });

  describe('Diff Invariance: function body unchanged except for lower(candidate_email)', () => {
    it('only changes CREATE -> CREATE OR REPLACE, candidate_email -> lower(candidate_email), and migration version', () => {
      const cleanFunctionBody = (sql: string) => {
        return sql
          .replace(/CREATE(\s+OR\s+REPLACE)?\s+FUNCTION/i, 'CREATE FUNCTION')
          .replace(/lower\s*\(\s*users\.email\s*\)\s*=\s*lower\s*\(\s*candidate_email\s*\)/i, 'lower(users.email) = candidate_email')
          .replace(/202609160050/g, 'VERSION_PLACEHOLDER')
          .replace(/202609160020/g, 'VERSION_PLACEHOLDER')
          .trim();
      };

      const normalizedUp = cleanFunctionBody(upSql);
      const normalizedOld = cleanFunctionBody(oldUpSql);

      expect(normalizedUp).toBe(normalizedOld);
    });
  });

  describe('Auditing other migrations for unnormalized users.email comparisons', () => {
    it('verifies that no other active migration compares users.email without lower() on both sides', () => {
      const files = readdirSync(migrationsDir).filter(
        (f) => f.endsWith('.up.sql') && f !== '202609160020_tenant_login_principal.up.sql',
      );

      for (const file of files) {
        const content = readFileSync(resolve(migrationsDir, file), 'utf8');
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line.includes('users.email') && line.includes('=')) {
            expect(
              line,
              `File ${file} line ${i + 1} contains unnormalized users.email comparison: ${line}`,
            ).toMatch(/lower\s*\(\s*users\.email\s*\)\s*=\s*lower\s*\(/i);
          }
        }
      }
    });
  });
});
