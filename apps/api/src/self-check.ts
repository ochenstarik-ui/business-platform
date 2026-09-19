import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type OrganizationRole, type Permission } from '@krona/core';
import { FIELD_DEFINITIONS_SYSTEM_COLUMNS } from '@krona/db';

export function runSelfChecks(
  allPermissions?: readonly Permission[],
  rolePermissions?: Readonly<Record<OrganizationRole, readonly Permission[]>>,
): void {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const migrationsDir = resolve(currentDir, '../migrations');

  if (!existsSync(migrationsDir)) {
    return;
  }

  // 1. Self-Check: All permissions required by API services are present in ALL_API_PERMISSIONS
  const REQUIRED_API_PERMISSIONS: readonly string[] = Object.freeze([
    'contacts:read',
    'contacts:write',
    'context:read',
    'invites:read',
    'invites:write',
    'members:read',
    'members:write',
    'orders:read',
    'orders:write',
    'organization:read',
    'organization:write',
    'records:read',
    'records:write',
    'session:revoke',
    'settings:read',
    'settings:write',
  ]);

  const permissionsList = allPermissions ?? [];
  const codePermSet = new Set<string>(permissionsList.map((p) => String(p)));
  for (const perm of REQUIRED_API_PERMISSIONS) {
    if (!codePermSet.has(perm)) {
      throw new Error(`Self-check failed: ALL_API_PERMISSIONS is missing required permission "${perm}"`);
    }
  }

  // 2. Self-Check: Permissions in migration 202609190020_owner_permissions_and_roles.up.sql
  const migration20File = resolve(migrationsDir, '202609190020_owner_permissions_and_roles.up.sql');
  if (!existsSync(migration20File)) {
    throw new Error('Self-check failed: migration 202609190020_owner_permissions_and_roles.up.sql not found');
  }

  const migration20Sql = readFileSync(migration20File, 'utf8');
  const cleanMigration20Sql = migration20Sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

  // Extract all quoted permission strings 'domain:action' from migration
  const permRegex = /'([a-z0-9_]+:[a-z0-9_]+)'/g;
  let match: RegExpExecArray | null;
  const migrationPerms = new Set<string>();
  while ((match = permRegex.exec(cleanMigration20Sql)) !== null) {
    const p = match[1];
    if (p) {
      migrationPerms.add(p);
    }
  }

  for (const p of migrationPerms) {
    if (!codePermSet.has(p)) {
      throw new Error(`Self-check failed: migration contains permission "${p}" not declared in code`);
    }
  }

  // Ensure owner role in migration has all code permissions
  for (const p of permissionsList) {
    if (!migrationPerms.has(String(p))) {
      throw new Error(`Self-check failed: migration is missing permission "${p}" for owner role`);
    }
  }

  // Ensure admin, member, guest role permissions match DEFAULT_ROLE_PERMISSIONS if provided
  if (rolePermissions) {
    for (const [roleName, expectedPerms] of Object.entries(rolePermissions)) {
      const roleInsertRegex = new RegExp(
        `INSERT\\s+INTO\\s+roles\\s*\\([^)]*\\)\\s*SELECT[^,]+,\\s*t\\.id,\\s*'${roleName}',\\s*ARRAY\\[([\\s\\S]*?)\\]::text\\[\\]`,
        'i',
      );
      const roleMatch = roleInsertRegex.exec(cleanMigration20Sql);
      if (roleMatch && roleMatch[1]) {
        const permsInSql = new Set<string>();
        const sqlPermRegex = /'([a-z0-9_]+:[a-z0-9_]+)'/g;
        let pm: RegExpExecArray | null;
        while ((pm = sqlPermRegex.exec(roleMatch[1])) !== null) {
          if (pm[1]) permsInSql.add(pm[1]);
        }
        for (const ep of expectedPerms) {
          if (!permsInSql.has(String(ep))) {
            throw new Error(`Self-check failed: migration role "${roleName}" is missing permission "${ep}"`);
          }
        }
        for (const sp of permsInSql) {
          if (!expectedPerms.some((ep) => String(ep) === sp)) {
            throw new Error(`Self-check failed: migration role "${roleName}" has unexpected permission "${sp}"`);
          }
        }
      }
    }
  }

  // 3. Self-Check: Migration rename must strictly target the tenant creator's role and NOT touch a second admin role
  const updateSplit = cleanMigration20Sql.split(/UPDATE\s+roles\s+SET\s+permissions/i);
  const renameSection = updateSplit[0] ?? '';

  const hasUnscopedAdminRename = /UPDATE\s+roles\s+SET\s+name\s*=\s*'owner'\s+WHERE\s+(?:roles\.)?name\s*=\s*'admin'\s+AND\s+NOT\s+EXISTS/i.test(
    renameSection,
  );
  const bindsCreator =
    renameSection.includes('users') &&
    renameSection.includes('user_roles') &&
    renameSection.includes('LIMIT 1') &&
    (renameSection.includes('ORDER BY') || renameSection.includes('creator'));

  if (hasUnscopedAdminRename || !bindsCreator) {
    throw new Error(
      'Self-check failed: migration role rename touches multiple admin roles instead of restricting to tenant creator',
    );
  }

  // 4. Self-Check: Field definitions columns requested by queries are defined in migrations
  const migration10File = resolve(migrationsDir, '202609170010_entity_engine.up.sql');
  const migration11File = resolve(migrationsDir, '202609190010_field_definitions_columns.up.sql');

  if (!existsSync(migration10File) || !existsSync(migration11File)) {
    throw new Error('Self-check failed: field definitions migration files not found');
  }

  const migration10Sql = readFileSync(migration10File, 'utf8');
  const migration11Sql = readFileSync(migration11File, 'utf8');
  const combinedFieldDefSql = migration10Sql + '\n' + migration11Sql;
  const cleanCombinedFieldDefSql = combinedFieldDefSql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

  const fieldDefCols = new Set<string>();

  const createTableMatch = /CREATE\s+TABLE\s+field_definitions\s*\(([\s\S]*?)\);/i.exec(cleanCombinedFieldDefSql);
  if (createTableMatch && createTableMatch[1]) {
    const lines = createTableMatch[1].split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      const colMatch = /^([a-z_][a-z0-9_]*)\s+(?:VARCHAR|BOOLEAN|JSONB|TIMESTAMPTZ|TEXT|INT|BIGINT)/i.exec(trimmed);
      if (colMatch && colMatch[1]) {
        fieldDefCols.add(colMatch[1]);
      }
    }
  }

  const alterRegex = /ALTER\s+TABLE\s+field_definitions\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi;
  let alterMatch: RegExpExecArray | null;
  while ((alterMatch = alterRegex.exec(cleanCombinedFieldDefSql)) !== null) {
    if (alterMatch[1]) {
      fieldDefCols.add(alterMatch[1]);
    }
  }

  for (const col of FIELD_DEFINITIONS_SYSTEM_COLUMNS) {
    if (!fieldDefCols.has(col)) {
      throw new Error(
        `Self-check failed: column "${col}" requested by field definitions query is not created by database migrations`,
      );
    }
  }
}
