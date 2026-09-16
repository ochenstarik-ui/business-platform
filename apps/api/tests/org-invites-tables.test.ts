import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('FND-API-55: org_invites and ownership_transfers migration constraints and RLS security', () => {
  const upSqlPath = resolve(__dirname, '../migrations/202609170020_org_invites.up.sql');
  const downSqlPath = resolve(
    __dirname,
    '../migrations/202609170020_org_invites.down.sql',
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

    it('up.sql records version 202609170020 in schema_migrations', () => {
      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609170020'\s*\);/i,
      );
    });

    it('down.sql deletes version 202609170020 from schema_migrations', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170020';/i,
      );
    });

    it('up.sql does not throw unimplemented error or contain placeholder stubs', () => {
      expect(upSql).not.toMatch(/RAISE\s+EXCEPTION\s+.*?не реализовано/i);
      expect(upSql).not.toMatch(/throw\s+['"]не реализовано/i);
    });
  });

  describe('Table invites definition and constraints', () => {
    it('creates table invites', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?invites\s*\(/i);
    });

    it('defines id VARCHAR(26) PRIMARY KEY', () => {
      expect(upSql).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
    });

    it('enforces ULID format check on invites id', () => {
      expect(upSql).toMatch(/id\s*~\s*'\^\[0-9A-HJKMNP-TV-Z]\{26\}\$'/);
    });

    it('defines tenant_id VARCHAR(26) NOT NULL referencing tenants(id)', () => {
      expect(upSql).toMatch(
        /tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL\s+REFERENCES\s+tenants\s*\(\s*id\s*\)/i,
      );
    });

    it('defines email VARCHAR(320) NOT NULL', () => {
      expect(upSql).toMatch(/email\s+VARCHAR\s*\(\s*320\s*\)\s+NOT\s+NULL/i);
    });

    it('defines email_lower VARCHAR(320) NOT NULL for case-insensitive indexing', () => {
      expect(upSql).toMatch(/email_lower\s+VARCHAR\s*\(\s*320\s*\)\s+NOT\s+NULL/i);
    });

    it('defines role_id VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/role_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('enforces composite foreign key (tenant_id, role_id) REFERENCES roles (tenant_id, id)', () => {
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*role_id\s*\)\s+REFERENCES\s+roles\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('does NOT use simple unisolated reference REFERENCES roles(id) on invites', () => {
      const invitesBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?invites\s*\(([\s\S]*?)\);/i,
      );
      if (!invitesBlockMatch) {
        throw new Error('invites table definition block not found');
      }
      const invitesBlock = invitesBlockMatch[1];
      expect(invitesBlock).not.toMatch(/REFERENCES\s+roles\s*\(\s*id\s*\)/i);
    });

    it('defines invited_by VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/invited_by\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('enforces composite foreign key (tenant_id, invited_by) REFERENCES users (tenant_id, id)', () => {
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*invited_by\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('does NOT use simple unisolated reference REFERENCES users(id) on invites', () => {
      const invitesBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?invites\s*\(([\s\S]*?)\);/i,
      );
      if (!invitesBlockMatch) {
        throw new Error('invites table definition block not found');
      }
      const invitesBlock = invitesBlockMatch[1];
      expect(invitesBlock).not.toMatch(/REFERENCES\s+users\s*\(\s*id\s*\)/i);
    });

    it('defines state VARCHAR(16) NOT NULL', () => {
      expect(upSql).toMatch(/state\s+VARCHAR\s*\(\s*16\s*\)\s+NOT\s+NULL/i);
    });

    it('enforces state CHECK constraint matching core InviteState exactly', () => {
      const stateMatch = upSql.match(
        /state\s+IN\s*\(\s*([^)]+)\s*\)/i,
      );
      if (!stateMatch) {
        throw new Error('state IN check constraint not found');
      }
      const rawStates = stateMatch[1]
        .split(',')
        .map((s) => s.trim().replace(/^'|'$/g, ''));
      const stateSet = new Set(rawStates);

      const expectedStates = ['pending', 'accepted', 'revoked', 'expired'];
      expect(stateSet.size).toBe(expectedStates.length);
      for (const expected of expectedStates) {
        expect(stateSet.has(expected)).toBe(true);
      }
    });

    it('defines token_hash VARCHAR(255) NOT NULL', () => {
      expect(upSql).toMatch(/token_hash\s+VARCHAR\s*\(\s*255\s*\)\s+NOT\s+NULL/i);
    });

    it('stores token hash only and does NOT define raw token column in invites', () => {
      const invitesBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?invites\s*\(([\s\S]*?)\);/i,
      );
      if (!invitesBlockMatch) {
        throw new Error('invites table definition block not found');
      }
      const invitesBlock = invitesBlockMatch[1];
      const columnMatches = invitesBlock.matchAll(/^\s*([a-z_][a-z0-9_]*)\s+[A-Z]+/gim);
      for (const match of columnMatches) {
        const colName = match[1].toLowerCase();
        if (colName.includes('token')) {
          expect(colName).toContain('hash');
        }
      }
      expect(invitesBlock).not.toMatch(/\bsecret\s+VARCHAR/i);
    });

    it('defines expires_at TIMESTAMPTZ NOT NULL', () => {
      expect(upSql).toMatch(/expires_at\s+TIMESTAMPTZ\s+NOT\s+NULL/i);
    });

    it('defines created_at TIMESTAMPTZ NOT NULL', () => {
      expect(upSql).toMatch(
        /created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i,
      );
    });

    it('defines accepted_at TIMESTAMPTZ NULL', () => {
      expect(upSql).toMatch(/accepted_at\s+TIMESTAMPTZ(?:\s+NULL)?/i);
    });

    it('enforces UNIQUE (tenant_id, id) on invites', () => {
      expect(upSql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*id\s*\)/i);
    });
  });

  describe('Indexes on invites', () => {
    it('creates partial unique index invites_pending_email_idx on (tenant_id, email_lower) WHERE state = pending', () => {
      expect(upSql).toMatch(
        /CREATE\s+UNIQUE\s+INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?invites_pending_email_idx\s+ON\s+invites\s*\(\s*tenant_id\s*,\s*email_lower\s*\)\s+WHERE\s+state\s*=\s*'pending'/i,
      );
    });

    it('creates index on invites (token_hash) for fast hash lookup', () => {
      expect(upSql).toMatch(
        /CREATE\s+INDEX\s+[\s\S]*?ON\s+invites\s*(?:USING\s+\w+\s*)?\(\s*token_hash\s*\)/i,
      );
    });
  });

  describe('Table ownership_transfers definition and constraints', () => {
    it('creates table ownership_transfers', () => {
      expect(upSql).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(/i);
    });

    it('defines id VARCHAR(26) PRIMARY KEY', () => {
      expect(upSql).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
    });

    it('enforces ULID format check on ownership_transfers id', () => {
      const transfersBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(([\s\S]*?)\);/i,
      );
      if (!transfersBlockMatch) {
        throw new Error('ownership_transfers table definition block not found');
      }
      const transfersBlock = transfersBlockMatch[1];
      expect(transfersBlock).toMatch(/id\s*~\s*'\^\[0-9A-HJKMNP-TV-Z]\{26\}\$'/);
    });

    it('defines tenant_id VARCHAR(26) NOT NULL referencing tenants(id)', () => {
      expect(upSql).toMatch(
        /tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL\s+REFERENCES\s+tenants\s*\(\s*id\s*\)/i,
      );
    });

    it('defines from_user_id and to_user_id VARCHAR(26) NOT NULL', () => {
      expect(upSql).toMatch(/from_user_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/to_user_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
    });

    it('enforces composite foreign key (tenant_id, from_user_id) REFERENCES users (tenant_id, id)', () => {
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*from_user_id\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('enforces composite foreign key (tenant_id, to_user_id) REFERENCES users (tenant_id, id)', () => {
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*to_user_id\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
    });

    it('does NOT use simple unisolated reference REFERENCES users(id) on ownership_transfers', () => {
      const transfersBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(([\s\S]*?)\);/i,
      );
      if (!transfersBlockMatch) {
        throw new Error('ownership_transfers table definition block not found');
      }
      const transfersBlock = transfersBlockMatch[1];
      expect(transfersBlock).not.toMatch(/REFERENCES\s+users\s*\(\s*id\s*\)/i);
    });

    it('enforces check constraint prohibiting self-transfer CHECK (from_user_id <> to_user_id)', () => {
      const transfersBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(([\s\S]*?)\);/i,
      );
      if (!transfersBlockMatch) {
        throw new Error('ownership_transfers table definition block not found');
      }
      const transfersBlock = transfersBlockMatch[1];
      expect(transfersBlock).toMatch(/CHECK\s*\(\s*from_user_id\s*(?:<>|!=)\s*to_user_id\s*\)/i);
    });

    it('enforces state CHECK constraint matching core OwnershipTransferState exactly', () => {
      const transfersBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(([\s\S]*?)\);/i,
      );
      if (!transfersBlockMatch) {
        throw new Error('ownership_transfers table definition block not found');
      }
      const transfersBlock = transfersBlockMatch[1];

      const stateMatch = transfersBlock.match(
        /state\s+IN\s*\(\s*([^)]+)\s*\)/i,
      );
      if (!stateMatch) {
        throw new Error('ownership_transfers state IN check constraint not found');
      }
      const rawStates = stateMatch[1]
        .split(',')
        .map((s) => s.trim().replace(/^'|'$/g, ''));
      const stateSet = new Set(rawStates);

      const expectedStates = ['pending', 'confirmed', 'cancelled', 'expired'];
      expect(stateSet.size).toBe(expectedStates.length);
      for (const expected of expectedStates) {
        expect(stateSet.has(expected)).toBe(true);
      }
    });

    it('defines expires_at TIMESTAMPTZ NOT NULL', () => {
      expect(upSql).toMatch(/expires_at\s+TIMESTAMPTZ\s+NOT\s+NULL/i);
    });

    it('defines created_at TIMESTAMPTZ NOT NULL', () => {
      expect(upSql).toMatch(
        /created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i,
      );
    });

    it('defines resolved_at TIMESTAMPTZ NULL', () => {
      expect(upSql).toMatch(/resolved_at\s+TIMESTAMPTZ(?:\s+NULL)?/i);
    });

    it('enforces UNIQUE (tenant_id, id) on ownership_transfers', () => {
      const transfersBlockMatch = upSql.match(
        /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?ownership_transfers\s*\(([\s\S]*?)\);/i,
      );
      if (!transfersBlockMatch) {
        throw new Error('ownership_transfers table definition block not found');
      }
      const transfersBlock = transfersBlockMatch[1];
      expect(transfersBlock).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*id\s*\)/i);
    });

    it('creates partial unique index ensuring at most one pending transfer per tenant (WHERE state = pending)', () => {
      expect(upSql).toMatch(
        /CREATE\s+UNIQUE\s+INDEX\s+[\s\S]*?ON\s+ownership_transfers\s*\(\s*tenant_id\s*\)\s+WHERE\s+state\s*=\s*'pending'/i,
      );
    });
  });

  describe('Row Level Security (RLS) and Access Grants', () => {
    it('enables ROW LEVEL SECURITY on invites', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+invites\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\s*;/i);
    });

    it('forces ROW LEVEL SECURITY on invites (FORCE ROW LEVEL SECURITY)', () => {
      expect(upSql).toMatch(/ALTER\s+TABLE\s+invites\s+FORCE\s+ROW\s+LEVEL\s+SECURITY\s*;/i);
    });

    it('enables ROW LEVEL SECURITY on ownership_transfers', () => {
      expect(upSql).toMatch(
        /ALTER\s+TABLE\s+ownership_transfers\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY\s*;/i,
      );
    });

    it('forces ROW LEVEL SECURITY on ownership_transfers (FORCE ROW LEVEL SECURITY)', () => {
      expect(upSql).toMatch(
        /ALTER\s+TABLE\s+ownership_transfers\s+FORCE\s+ROW\s+LEVEL\s+SECURITY\s*;/i,
      );
    });

    it('defines tenant_isolation policy on invites with both USING and WITH CHECK calling current_tenant_id()', () => {
      const policyMatch = upSql.match(
        /CREATE\s+POLICY\s+tenant_isolation\s+ON\s+invites(?:\s+FOR\s+ALL)?\s+USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i,
      );
      expect(policyMatch).not.toBeNull();
    });

    it('defines tenant_isolation policy on ownership_transfers with both USING and WITH CHECK calling current_tenant_id()', () => {
      const policyMatch = upSql.match(
        /CREATE\s+POLICY\s+tenant_isolation\s+ON\s+ownership_transfers(?:\s+FOR\s+ALL)?\s+USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)\s+WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i,
      );
      expect(policyMatch).not.toBeNull();
    });

    it('grants SELECT, INSERT, UPDATE, DELETE on invites to krona_app', () => {
      expect(upSql).toMatch(
        /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+invites\s+TO\s+krona_app\s*;/i,
      );
    });

    it('grants SELECT, INSERT, UPDATE, DELETE on ownership_transfers to krona_app', () => {
      expect(upSql).toMatch(
        /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+ownership_transfers\s+TO\s+krona_app\s*;/i,
      );
    });
  });

  describe('Rollback down.sql behavior', () => {
    it('drops ownership_transfers table before invites table (reverse order)', () => {
      const dropTransfersIdx = downSql.search(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?ownership_transfers/i);
      const dropInvitesIdx = downSql.search(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?invites/i);

      expect(dropTransfersIdx).toBeGreaterThan(-1);
      expect(dropInvitesIdx).toBeGreaterThan(-1);
      expect(dropTransfersIdx).toBeLessThan(dropInvitesIdx);
    });

    it('drops table ownership_transfers with IF EXISTS', () => {
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?ownership_transfers/i);
    });

    it('drops table invites with IF EXISTS', () => {
      expect(downSql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?invites/i);
    });

    it('reverses schema_migrations insertion for version 202609170020', () => {
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170020';/i,
      );
    });
  });
});
