import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('FND-API-42: tenant_domains migration and resolve_tenant_by_domain function', () => {
  const upSqlPath = resolve(__dirname, '../migrations/202609160010_tenant_domains.up.sql');
  const downSqlPath = resolve(__dirname, '../migrations/202609160010_tenant_domains.down.sql');

  const upSql = readFileSync(upSqlPath, 'utf8');
  const downSql = readFileSync(downSqlPath, 'utf8');

  describe('Migration files existence and basic transaction wrapping', () => {
    it('loads non-empty up and down SQL files', () => {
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

    it('up.sql records version 202609160010 in schema_migrations', () => {
      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160010'\s*\);/i,
      );
    });

    it('down.sql deletes version 202609160010 from schema_migrations', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160010';/i,
      );
    });
  });

  describe('Critical Invariant: find_login_principals MUST NOT be dropped', () => {
    it('up.sql does not contain DROP FUNCTION find_login_principals', () => {
      expect(upSql).not.toMatch(/DROP\s+FUNCTION\s+.*?find_login_principals/i);
    });

    it('down.sql does not contain DROP FUNCTION find_login_principals', () => {
      expect(downSql).not.toMatch(/DROP\s+FUNCTION\s+.*?find_login_principals/i);
    });
  });

  describe('Table tenant_domains definition', () => {
    it('creates table tenant_domains', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?tenant_domains\s*\(/i);
    });

    it('defines domain VARCHAR(63) PRIMARY KEY', () => {
      expect(upSql).toMatch(/domain\s+VARCHAR\s*\(\s*63\s*\)\s+PRIMARY\s+KEY/i);
    });

    it('defines tenant_id VARCHAR(26) NOT NULL referencing tenants(id)', () => {
      expect(upSql).toMatch(
        /tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL\s+REFERENCES\s+tenants\s*\(\s*id\s*\)/i,
      );
    });

    it('defines kind VARCHAR(16) NOT NULL CHECK in primary, custom', () => {
      expect(upSql).toMatch(/kind\s+VARCHAR\s*\(\s*16\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/CHECK\s*\(\s*kind\s+IN\s*\(\s*'primary'\s*,\s*'custom'\s*\)\s*\)/i);
    });

    it('defines created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP', () => {
      expect(upSql).toMatch(
        /created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i,
      );
    });

    it('enforces domain format constraints matching core normalizeTenantDomain rules', () => {
      // regex ^[a-z0-9][a-z0-9-]*[a-z0-9]$
      expect(upSql).toMatch(/domain\s*~\s*'\^\[a-z0-9]\[a-z0-9-]\*\[a-z0-9]\$'/);
      // char_length between 3 and 63
      expect(upSql).toMatch(/char_length\s*\(\s*domain\s*\)\s+BETWEEN\s+3\s+AND\s+63/i);
      // domain NOT LIKE '%--%'
      expect(upSql).toMatch(/domain\s+NOT\s+LIKE\s+'%--%'/i);
    });

    it('does not duplicate reserved domain names in database migration constraints', () => {
      // Reserved names must stay in core only, not in SQL table constraints
      expect(upSql).not.toMatch(/domain\s+(?:NOT\s+IN|!=)\s*\([^)]*(?:'api'|'admin'|'billing'|'auth')/i);
    });

    it('creates partial unique index on tenant_id for primary domains', () => {
      expect(upSql).toMatch(
        /CREATE\s+UNIQUE\s+INDEX\s+[\s\S]*?ON\s+tenant_domains\s*\(\s*tenant_id\s*\)\s+WHERE\s+kind\s*=\s*'primary'/i,
      );
    });
  });

  describe('Isolation and RLS security for tenant_domains', () => {
    it('enables ROW LEVEL SECURITY on tenant_domains', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+tenant_domains\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\s*;/i);
    });

    it('forces ROW LEVEL SECURITY on tenant_domains (FORCE ROW LEVEL SECURITY)', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+tenant_domains\s+FORCE\s+ROW\s+LEVEL\s+SECURITY\s*;/i);
    });

    it('defines tenant_isolation policy with current_tenant_id() in USING and WITH CHECK', () => {
      const policyMatch = upSql.match(
        /CREATE\s+POLICY\s+tenant_isolation\s+ON\s+tenant_domains(?:\s+FOR\s+ALL)?\s+USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i,
      );
      expect(policyMatch).not.toBeNull();
    });

    it('grants SELECT, INSERT, UPDATE, DELETE on tenant_domains to krona_app', () => {
      expect(upSql).toMatch(
        /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+tenant_domains\s+TO\s+krona_app\s*;/i,
      );
    });
  });

  describe('Function resolve_tenant_by_domain', () => {
    it('defines resolve_tenant_by_domain function taking candidate TEXT', () => {
      expect(upSql).toMatch(
        /CREATE(?:\s+OR\s+REPLACE)?\s+FUNCTION\s+resolve_tenant_by_domain\s*\(\s*candidate\s+TEXT\s*\)/i,
      );
    });

    it('is configured with SECURITY DEFINER', () => {
      const fnSlice = upSql.slice(upSql.indexOf('resolve_tenant_by_domain'));
      expect(fnSlice).toMatch(/SECURITY\s+DEFINER/i);
    });

    it('explicitly sets search_path to pg_catalog, public', () => {
      const fnSlice = upSql.slice(upSql.indexOf('resolve_tenant_by_domain'));
      expect(fnSlice).toMatch(/SET\s+search_path\s*=\s*pg_catalog\s*,\s*public/i);
    });

    it('disables row_security (SET row_security = off)', () => {
      const fnSlice = upSql.slice(upSql.indexOf('resolve_tenant_by_domain'));
      expect(fnSlice).toMatch(/SET\s+row_security\s*=\s*off/i);
    });

    it('is marked as STABLE', () => {
      const fnSlice = upSql.slice(upSql.indexOf('resolve_tenant_by_domain'));
      expect(fnSlice).toMatch(/\bSTABLE\b/i);
    });

    it('returns only tenant_id, tenant_name, default_locale', () => {
      const fnSlice = upSql.slice(upSql.indexOf('resolve_tenant_by_domain'));
      const returnsMatch = fnSlice.match(/RETURNS\s+TABLE\s*\(([\s\S]*?)\)\s*(?:LANGUAGE|STABLE|SECURITY|AS)/i);
      expect(returnsMatch).not.toBeNull();
      const tableFields = returnsMatch![1];
      expect(tableFields).toMatch(/tenant_id\s+/i);
      expect(tableFields).toMatch(/tenant_name\s+/i);
      expect(tableFields).toMatch(/default_locale\s+/i);
      // Ensure no extra columns returned
      expect(tableFields).not.toMatch(/\bemail\b/i);
      expect(tableFields).not.toMatch(/\bpassword\b/i);
      expect(tableFields).not.toMatch(/\buser(?:s|_id)?\b/i);
    });

    it('does NOT contain sensitive words email, password_hash, or users in function definition', () => {
      // Extract the resolve_tenant_by_domain definition block
      const startIdx = upSql.indexOf('resolve_tenant_by_domain');
      expect(startIdx).toBeGreaterThan(-1);
      // Find end of function (first semicolon after $$ LANGUAGE ... or return)
      const endMatch = upSql.slice(startIdx).match(/;\s*(?:REVOKE|GRANT|ALTER|CREATE|INSERT|COMMIT)/i);
      const fnBody = endMatch ? upSql.slice(startIdx, startIdx + endMatch.index!) : upSql.slice(startIdx);

      expect(fnBody).not.toMatch(/\bemail\b/i);
      expect(fnBody).not.toMatch(/\bpassword_hash\b/i);
      expect(fnBody).not.toMatch(/\busers\b/i);
    });

    it('performs exact equality comparison without lower() or LIKE', () => {
      const startIdx = upSql.indexOf('resolve_tenant_by_domain');
      const endMatch = upSql.slice(startIdx).match(/;\s*(?:REVOKE|GRANT|ALTER|CREATE|INSERT|COMMIT)/i);
      const fnBody = endMatch ? upSql.slice(startIdx, startIdx + endMatch.index!) : upSql.slice(startIdx);

      expect(fnBody).toMatch(/(?:tenant_domains\.)?domain\s*=\s*candidate/i);
      expect(fnBody).not.toMatch(/lower\s*\(\s*candidate\s*\)/i);
      expect(fnBody).not.toMatch(/lower\s*\(\s*domain\s*\)/i);
      expect(fnBody).not.toMatch(/LIKE|ILIKE/i);
    });

    it('revokes execute from PUBLIC and grants execute to krona_app', () => {
      expect(upSql).toMatch(
        /REVOKE\s+ALL\s+ON\s+FUNCTION\s+resolve_tenant_by_domain\s*\(\s*TEXT\s*\)\s+FROM\s+PUBLIC\s*;/i,
      );
      expect(upSql).toMatch(
        /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+resolve_tenant_by_domain\s*\(\s*TEXT\s*\)\s+TO\s+krona_app\s*;/i,
      );
    });
  });

  describe('Tenants table MFA columns', () => {
    it('adds mfa_required BOOLEAN NOT NULL DEFAULT false to tenants', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+tenants[\s\S]*?mfa_required\s+BOOLEAN\s+NOT\s+NULL\s+DEFAULT\s+false/i);
    });

    it('adds mfa_required_since TIMESTAMPTZ NULL to tenants', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+tenants[\s\S]*?mfa_required_since\s+TIMESTAMPTZ\s+(?:DEFAULT\s+)?NULL/i);
    });
  });

  describe('Brute-force protection scope check update in auth_login_attempts', () => {
    it('dynamically locates and drops the unnamed scope check constraint via pg_constraint', () => {
      expect(upSql).toMatch(/pg_constraint/i);
      expect(upSql).toMatch(/auth_login_attempts/i);
      expect(upSql).toMatch(/DROP\s+CONSTRAINT/i);
    });

    it('adds named check constraint auth_login_attempts_scope_check allowing domain', () => {
      expect(upSql).toMatch(
        /CONSTRAINT\s+auth_login_attempts_scope_check\s+CHECK\s*\(\s*scope\s+IN\s*\(\s*'account'\s*,\s*'source'\s*,\s*'domain'\s*\)\s*\)/i,
      );
    });
  });

  describe('Rollback down.sql actions', () => {
    it('reverts scope check in auth_login_attempts back to account and source', () => {
      expect(downSql).toMatch(/auth_login_attempts/i);
      expect(downSql).toMatch(/CHECK\s*\(\s*scope\s+IN\s*\(\s*'account'\s*,\s*'source'\s*\)\s*\)/i);
    });

    it('drops mfa_required_since and mfa_required columns from tenants', () => {
      expect(downSql).toMatch(/ALTER\s+TABLE\s+tenants\s+DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?mfa_required_since/i);
      expect(downSql).toMatch(/ALTER\s+TABLE\s+tenants\s+DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?mfa_required/i);
    });

    it('revokes execute on resolve_tenant_by_domain and drops function', () => {
      expect(downSql).toMatch(
        /DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?resolve_tenant_by_domain\s*\(\s*TEXT\s*\)/i,
      );
    });

    it('drops table tenant_domains', () => {
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?tenant_domains/i);
    });
  });
});
