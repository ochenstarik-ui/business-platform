import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { ORGANIZATION_ROLES } from '@krona/core';

import { ALL_API_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from '../src/permissions.js';

// FND-API-76 (review finding): the migration that grants the owner the full api set and creates
// the organization roles is plain SQL, so its text is checked against the single source in code.
// Any permission or role present on one side and missing on the other fails here.

const currentDir = dirname(fileURLToPath(import.meta.url));
const upSqlPath = resolve(currentDir, '../migrations/202609190020_owner_permissions_and_roles.up.sql');
const upSql = readFileSync(upSqlPath, 'utf8');
const sqlBody = upSql.replace(/--[^\n]*/g, '');

const ROLE_DEFAULTS_INSERT_RE = /INSERT INTO role_defaults \(name, permissions\) VALUES([\s\S]*?);/g;
const ROLE_ROW_RE = /\(\s*'([a-z]+)'\s*,\s*ARRAY\[([^\]]*)\]\s*\)/g;
const QUOTED_RE = /'([^']*)'/g;
const PERMISSION_LITERAL_RE = /'([a-z]+:[a-z]+)'/g;

function quotedValues(text: string): string[] {
  return [...text.matchAll(QUOTED_RE)].map((m) => m[1] ?? '');
}

function roleDefaultsBlocks(): string[] {
  return [...sqlBody.matchAll(ROLE_DEFAULTS_INSERT_RE)].map((m) => m[1] ?? '');
}

function parseRoleDefaults(block: string): Map<string, string[]> {
  const rows = new Map<string, string[]>();
  for (const row of block.matchAll(ROLE_ROW_RE)) {
    const name = row[1] ?? '';
    if (rows.has(name)) {
      throw new Error(`role ${name} is listed twice in role_defaults`);
    }
    rows.set(name, quotedValues(row[2] ?? ''));
  }
  return rows;
}

function statementsContaining(fragment: string): string[] {
  return sqlBody
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.includes(fragment));
}

function normalizeSpace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

describe('FND-API-76 review: migration 202609190020 takes its permission lists from the code', () => {
  it('writes the role defaults exactly once, one row per organization role', () => {
    const blocks = roleDefaultsBlocks();
    expect(blocks).toHaveLength(1);
    const rows = parseRoleDefaults(blocks[0] ?? '');

    expect([...rows.keys()]).toEqual([...ORGANIZATION_ROLES]);
    expect([...rows.keys()]).toEqual(Object.keys(DEFAULT_ROLE_PERMISSIONS));
    expect(rows.size).toBeGreaterThan(1);
  });

  it('gives every role the same permissions, in the same order, as DEFAULT_ROLE_PERMISSIONS', () => {
    const rows = parseRoleDefaults(roleDefaultsBlocks()[0] ?? '');
    for (const role of ORGANIZATION_ROLES) {
      const expected = [...DEFAULT_ROLE_PERMISSIONS[role]];
      expect(expected.length).toBeGreaterThan(0);
      expect(rows.get(role), `role ${role} in migration`).toEqual(expected);
    }
  });

  it('gives the owner exactly ALL_API_PERMISSIONS', () => {
    const rows = parseRoleDefaults(roleDefaultsBlocks()[0] ?? '');
    const owner = rows.get('owner');
    expect(owner).toBeDefined();
    expect(owner).toEqual([...ALL_API_PERMISSIONS]);
    expect(owner).toHaveLength(ALL_API_PERMISSIONS.length);
    expect(new Set(owner).size).toBe(ALL_API_PERMISSIONS.length);
  });

  it('names no permission the code does not declare, and omits none the code declares', () => {
    const inMigration = new Set(
      [...sqlBody.matchAll(PERMISSION_LITERAL_RE)].map((m) => m[1] ?? ''),
    );
    const inCode = new Set<string>(ALL_API_PERMISSIONS);
    expect(inMigration.size).toBeGreaterThan(0);

    const unknownToCode = [...inMigration].filter((p) => !inCode.has(p));
    expect(unknownToCode, 'permissions written in the migration but absent from ALL_API_PERMISSIONS').toEqual([]);

    const missingFromMigration = [...inCode].filter((p) => !inMigration.has(p));
    expect(missingFromMigration, 'permissions declared in code but absent from the migration').toEqual([]);
  });

  it('keeps every permission literal inside the role_defaults rows: no second hand-written list', () => {
    const everywhere = [...sqlBody.matchAll(PERMISSION_LITERAL_RE)].length;
    const inRows = [...(roleDefaultsBlocks()[0] ?? '').matchAll(PERMISSION_LITERAL_RE)].length;
    expect(inRows).toBeGreaterThan(0);
    expect(everywhere).toBe(inRows);

    // One ARRAY[...] per role and nothing else: a second copy of any list shows up as an extra one.
    const arrayLiterals = (sqlBody.match(/ARRAY\[/g) ?? []).length;
    expect(arrayLiterals).toBe(ORGANIZATION_ROLES.length);
  });

  it('grants the full set only to the owner role and only from role_defaults', () => {
    const grants = statementsContaining('SET permissions =');
    expect(grants).toHaveLength(1);
    const grant = normalizeSpace(grants[0] ?? '');
    expect(grant).toMatch(/^UPDATE roles SET permissions = ARRAY\(/);
    expect(grant).toContain('FROM role_defaults');
    expect(grant).toContain("role_defaults.name = 'owner'");
    expect(grant).toContain("roles.name = 'owner'");
    expect(grant).not.toMatch(/'(admin|member|guest)'/);
    expect(grant).not.toContain('ARRAY[');
  });

  it('creates every missing role of every tenant from role_defaults, never from a literal list', () => {
    const inserts = statementsContaining('INSERT INTO roles (id, tenant_id, name, permissions)');
    expect(inserts).toHaveLength(1);
    const insert = normalizeSpace(inserts[0] ?? '');
    expect(insert).toContain('SELECT generate_ulid(), t.id, d.name, d.permissions FROM tenants t CROSS JOIN role_defaults d');
    expect(insert).toContain('WHERE NOT EXISTS ( SELECT 1 FROM roles r WHERE r.tenant_id = t.id AND r.name = d.name )');
    expect(insert).not.toContain('ARRAY[');
    expect(insert).not.toMatch(/'(owner|admin|member|guest)'/);
  });

  it('drops the role_defaults table with the transaction', () => {
    expect(normalizeSpace(sqlBody)).toContain(
      'CREATE TEMP TABLE role_defaults ( name TEXT PRIMARY KEY, permissions TEXT[] NOT NULL ) ON COMMIT DROP',
    );
    expect(sqlBody.trim().startsWith('BEGIN;')).toBe(true);
    expect(sqlBody.trim().endsWith('COMMIT;')).toBe(true);
  });
});

describe('FND-API-76 review: the rename to owner touches only the tenant creator\'s role', () => {
  function renameStatement(): string {
    const renames = statementsContaining("SET name = 'owner'");
    expect(renames).toHaveLength(1);
    return normalizeSpace(renames[0] ?? '');
  }

  it('selects the roles to rename through a subquery, never by name alone', () => {
    const rename = renameStatement();
    expect(rename).toMatch(/^UPDATE roles SET name = 'owner' WHERE id IN \(/);
    // The old form renamed every admin role of the tenant: a bare name filter at the top level.
    expect(rename).not.toMatch(/WHERE name = 'admin'/);
  });

  it('picks exactly one role per tenant, in a fixed order', () => {
    const rename = renameStatement();
    expect(rename).toContain('SELECT DISTINCT ON (r.tenant_id) r.id FROM roles r');
    expect(rename).toMatch(/ORDER BY r\.tenant_id, r\.created_at, r\.id \)$/);
  });

  it('follows the binding of the tenant creator: the earliest user, through user_roles', () => {
    const rename = renameStatement();
    expect(rename).toContain('JOIN user_roles ur ON ur.tenant_id = r.tenant_id AND ur.role_id = r.id');
    expect(rename).toContain('JOIN users creator ON creator.tenant_id = ur.tenant_id AND creator.id = ur.user_id');
    expect(rename).toContain(
      'creator.id = ( SELECT first_user.id FROM users first_user WHERE first_user.tenant_id = r.tenant_id ORDER BY first_user.created_at, first_user.id LIMIT 1 )',
    );
  });

  it("renames only an 'admin' role and only where the tenant has no 'owner' yet", () => {
    const rename = renameStatement();
    expect(rename).toContain("WHERE r.name = 'admin'");
    expect(rename).toContain(
      "NOT EXISTS ( SELECT 1 FROM roles existing_owner WHERE existing_owner.tenant_id = r.tenant_id AND existing_owner.name = 'owner' )",
    );
    expect((rename.match(/'admin'/g) ?? []).length).toBe(1);
  });
});
