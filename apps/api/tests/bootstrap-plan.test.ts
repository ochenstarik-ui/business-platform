import { describe, expect, it } from 'vitest';

import { isErr, isOk, ORGANIZATION_ROLES, ValidationError } from '@krona/core';

import {
  BOOTSTRAP_ADMIN_PERMISSIONS,
  buildBootstrapPlan,
  type BootstrapAdminInput,
  type BootstrapIds,
  type BootstrapPlan,
  type BootstrapStatement,
} from '../src/db/bootstrap-plan.js';
import * as apiIndex from '../src/index.js';
import {
  ALL_API_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CONTACTS_READ,
  PERMISSION_CONTACTS_WRITE,
  PERMISSION_CONTEXT_READ,
  PERMISSION_INVITES_READ,
  PERMISSION_INVITES_WRITE,
  PERMISSION_MEMBERS_READ,
  PERMISSION_MEMBERS_WRITE,
  PERMISSION_ORDERS_READ,
  PERMISSION_ORDERS_WRITE,
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
  PERMISSION_RECORDS_READ,
  PERMISSION_RECORDS_WRITE,
  PERMISSION_SESSION_REVOKE,
  PERMISSION_SETTINGS_READ,
  PERMISSION_SETTINGS_WRITE,
} from '../src/permissions.js';

// FND-API-76: the plan holds four fixed statements (tenants, tenant_domains, users, user_roles)
// plus one `roles` statement per organization role declared in DEFAULT_ROLE_PERMISSIONS.
// The counts below are derived from the code, never written by hand.
const FIXED_TABLES = ['tenants', 'tenant_domains', 'users', 'user_roles'] as const;
const ROLE_NAMES: readonly string[] = Object.freeze(Object.keys(DEFAULT_ROLE_PERMISSIONS));
const EXPECTED_STATEMENT_COUNT = FIXED_TABLES.length + ROLE_NAMES.length;
const OWNER_ROLE_STATEMENT_INDEX = 2;
const EXTRA_ROLE_STATEMENTS_START = 5;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

function tableOf(stmt: BootstrapStatement): string {
  const match = /^INSERT INTO (\w+) /.exec(stmt.sql);
  if (!match || match[1] === undefined) {
    throw new Error(`Cannot read table name from sql: ${stmt.sql}`);
  }
  return match[1];
}

function permissionParams(stmt: BootstrapStatement): string[] {
  return stmt.columns
    .map((col, idx) => ({ col, val: stmt.params[idx] }))
    .filter((p) => p.col === 'permissions')
    .map((p) => p.val);
}

describe('FND-API-41: buildBootstrapPlan and BOOTSTRAP_ADMIN_PERMISSIONS', () => {
  const validIds: BootstrapIds = {
    tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA1',
    userId: '01ARZ3NDEKTSV4RRFFQ69G5FA2',
    roleId: '01ARZ3NDEKTSV4RRFFQ69G5FA3',
  };

  const validPasswordHash =
    '$scrypt$N=16384,r=8,p=1$c29tZXNhbHQ$dGVzdGhhc2h2YWx1ZXNwZWNpZmljYXRpb24';

  const validSecretPassword = 'Correct-Horse-Battery-Staple-99!';

  const validRawInput: BootstrapAdminInput = {
    tenantName: 'Acme Enterprises',
    domain: 'acme-shop',
    email: 'admin.super+ops@krona-platform.example',
    password: validSecretPassword,
    defaultLocale: 'ru-RU',
  };

  function getStatementParam(stmt: BootstrapStatement, columnName: string): string {
    const idx = stmt.columns.indexOf(columnName);
    if (idx === -1) {
      throw new Error(
        `Column "${columnName}" not found in statement columns: [${stmt.columns.join(', ')}]`,
      );
    }
    return stmt.params[idx];
  }

  describe('Exports and Surface Signatures', () => {
    it('exports buildBootstrapPlan function from bootstrap-plan module', () => {
      expect(typeof buildBootstrapPlan).toBe('function');
    });

    it('re-exports buildBootstrapPlan from apps/api/src/index.ts', () => {
      expect(typeof (apiIndex as Record<string, unknown>).buildBootstrapPlan).toBe('function');
      expect((apiIndex as Record<string, unknown>).buildBootstrapPlan).toBe(buildBootstrapPlan);
    });

    it('exports BOOTSTRAP_ADMIN_PERMISSIONS constant from bootstrap-plan module', () => {
      expect(Array.isArray(BOOTSTRAP_ADMIN_PERMISSIONS)).toBe(true);
    });

    it('re-exports BOOTSTRAP_ADMIN_PERMISSIONS from apps/api/src/index.ts', () => {
      expect(Array.isArray((apiIndex as Record<string, unknown>).BOOTSTRAP_ADMIN_PERMISSIONS)).toBe(
        true,
      );
      expect((apiIndex as Record<string, unknown>).BOOTSTRAP_ADMIN_PERMISSIONS).toBe(
        BOOTSTRAP_ADMIN_PERMISSIONS,
      );
    });

    it('strictly equals ALL_API_PERMISSIONS: the owner gets every permission the api asks for (FND-API-76)', () => {
      // The set is taken from the code, not rewritten by hand: one list, no second copy.
      expect(ALL_API_PERMISSIONS.length).toBeGreaterThan(0);
      expect(BOOTSTRAP_ADMIN_PERMISSIONS).toEqual([...ALL_API_PERMISSIONS]);
      expect(BOOTSTRAP_ADMIN_PERMISSIONS).toHaveLength(ALL_API_PERMISSIONS.length);
      expect(new Set(BOOTSTRAP_ADMIN_PERMISSIONS).size).toBe(BOOTSTRAP_ADMIN_PERMISSIONS.length);

      // Every permission any api service asks for must be in the owner's set. Each constant is
      // named explicitly so that dropping one from ALL_API_PERMISSIONS (records, members, ...)
      // fails here even though the two arrays would still be equal.
      const everyDeclaredPermission = [
        PERMISSION_CONTACTS_READ,
        PERMISSION_CONTACTS_WRITE,
        PERMISSION_CONTEXT_READ,
        PERMISSION_INVITES_READ,
        PERMISSION_INVITES_WRITE,
        PERMISSION_MEMBERS_READ,
        PERMISSION_MEMBERS_WRITE,
        PERMISSION_ORDERS_READ,
        PERMISSION_ORDERS_WRITE,
        PERMISSION_ORGANIZATION_READ,
        PERMISSION_ORGANIZATION_WRITE,
        PERMISSION_RECORDS_READ,
        PERMISSION_RECORDS_WRITE,
        PERMISSION_SESSION_REVOKE,
        PERMISSION_SETTINGS_READ,
        PERMISSION_SETTINGS_WRITE,
      ];
      expect(new Set(everyDeclaredPermission).size).toBe(everyDeclaredPermission.length);
      expect(BOOTSTRAP_ADMIN_PERMISSIONS).toHaveLength(everyDeclaredPermission.length);
      for (const perm of everyDeclaredPermission) {
        expect(BOOTSTRAP_ADMIN_PERMISSIONS, `owner must hold ${perm}`).toContain(perm);
      }

      // The owner's set is the union of every role's set: no role may hold a permission the
      // owner lacks, and the owner role in DEFAULT_ROLE_PERMISSIONS is exactly this set.
      for (const [role, perms] of Object.entries(DEFAULT_ROLE_PERMISSIONS)) {
        for (const perm of perms) {
          expect(BOOTSTRAP_ADMIN_PERMISSIONS, `role ${role} holds ${perm} but owner does not`).toContain(perm);
        }
      }
      expect(DEFAULT_ROLE_PERMISSIONS.owner).toEqual([...BOOTSTRAP_ADMIN_PERMISSIONS]);

      expect(Object.isFrozen(BOOTSTRAP_ADMIN_PERMISSIONS)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (BOOTSTRAP_ADMIN_PERMISSIONS as string[]).push('extra:permission');
      }).toThrow();
    });
  });

  describe('Happy Path: Plan Generation and Immutability', () => {
    it('returns an Ok Result with valid BootstrapPlan structure: 4 fixed statements plus one roles statement per organization role (FND-API-76)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const plan: BootstrapPlan = result.value;
      expect(plan).toBeDefined();
      expect(plan.ids).toEqual(validIds);
      expect(typeof plan.normalizedEmail).toBe('string');
      expect(plan.normalizedEmail).toBe('admin.super+ops@krona-platform.example');
      expect(Array.isArray(plan.statements)).toBe(true);

      // The role set is the full organization role list from core, so the count of `roles`
      // statements is the count of organization roles, not a number written by hand.
      expect([...ROLE_NAMES].sort()).toEqual([...ORGANIZATION_ROLES].sort());
      expect(ROLE_NAMES.length).toBeGreaterThan(1);
      expect(plan.statements).toHaveLength(EXPECTED_STATEMENT_COUNT);

      const roleStatements = plan.statements.filter((s) => tableOf(s) === 'roles');
      expect(roleStatements).toHaveLength(ROLE_NAMES.length);
      const roleNamesInPlan = roleStatements.map((s) => getStatementParam(s, 'name'));
      expect(new Set(roleNamesInPlan).size).toBe(roleNamesInPlan.length);
      expect([...roleNamesInPlan].sort()).toEqual([...ORGANIZATION_ROLES].sort());
      for (const table of FIXED_TABLES) {
        expect(plan.statements.filter((s) => tableOf(s) === table)).toHaveLength(1);
      }

      expect(Object.isFrozen(plan)).toBe(true);
      expect(Object.isFrozen(plan.ids)).toBe(true);
      expect(Object.isFrozen(plan.statements)).toBe(true);
    });

    it('defaults defaultLocale to ru-RU when omitted from input', () => {
      const inputWithoutLocale: BootstrapAdminInput = {
        tenantName: 'Acme Enterprises',
        domain: 'acme-shop',
        email: 'admin@example.com',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(inputWithoutLocale, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(getStatementParam(tenantsStmt, 'default_locale')).toBe('ru-RU');
    });

    it('respects explicit defaultLocale and canonicalizes it (en-us -> en-US)', () => {
      const inputWithEn: BootstrapAdminInput = {
        tenantName: 'Global Corp',
        domain: 'global-corp',
        email: 'admin@example.com',
        password: validSecretPassword,
        defaultLocale: 'en-us',
      };

      const result = buildBootstrapPlan(inputWithEn, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(getStatementParam(tenantsStmt, 'default_locale')).toBe('en-US');
    });

    it('normalizes domain with whitespace: "  Acme-Shop " -> "acme-shop"', () => {
      const input: BootstrapAdminInput = {
        tenantName: 'Acme Enterprises',
        domain: '  Acme-Shop ',
        email: 'admin@example.com',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const domainStmt = result.value.statements[1];
      expect(getStatementParam(domainStmt, 'domain')).toBe('acme-shop');
    });

    it('trims tenantName in plan parameters', () => {
      const input: BootstrapAdminInput = {
        tenantName: '   Spaced Tenant Name   ',
        domain: 'spaced-tenant',
        email: 'admin@example.com',
        password: validSecretPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const tenantsStmt = result.value.statements[0];
      expect(getStatementParam(tenantsStmt, 'name')).toBe('Spaced Tenant Name');
    });
  });

  describe('Statement Ordering, Foreign Key Constraints, and Parameter Integrity', () => {
    it('contains statements in order: tenants -> tenant_domains -> roles(owner) -> users -> user_roles -> roles(other organization roles)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      // Exact table sequence, derived from the role list: the owner role comes before users
      // (user_roles references it), every other organization role follows user_roles.
      const otherRoles = ORGANIZATION_ROLES.filter((r) => r !== 'owner');
      const expectedTables = [
        'tenants',
        'tenant_domains',
        'roles',
        'users',
        'user_roles',
        ...otherRoles.map(() => 'roles'),
      ];
      expect(result.value.statements.map(tableOf)).toEqual(expectedTables);
      expect(result.value.statements).toHaveLength(EXPECTED_STATEMENT_COUNT);
      expect(
        result.value.statements.slice(EXTRA_ROLE_STATEMENTS_START).map((s) => getStatementParam(s, 'name')),
      ).toEqual(otherRoles);

      const [s0, s1, s2, s3, s4] = result.value.statements;

      // 1. tenants
      expect(s0.sql.toLowerCase()).toContain('tenants');
      expect(s0.sql.toLowerCase()).not.toContain('tenant_domains');
      expect(s0.sql.toLowerCase()).not.toContain('user_roles');

      // 2. tenant_domains
      expect(s1.sql.toLowerCase()).toContain('tenant_domains');
      expect(s1.sql.toLowerCase()).not.toContain('user_roles');

      // 3. roles
      expect(s2.sql.toLowerCase()).toContain('roles');
      expect(s2.sql.toLowerCase()).not.toContain('user_roles');

      // 4. users
      expect(s3.sql.toLowerCase()).toContain('users');
      expect(s3.sql.toLowerCase()).not.toContain('user_roles');

      // 5. user_roles
      expect(s4.sql.toLowerCase()).toContain('user_roles');
    });

    it('strictly pairs columns and params for Statement 0: tenants (detects swapped tenantId/tenantName)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const stmt = result.value.statements[0];
      expect(Array.isArray(stmt.columns)).toBe(true);
      expect(stmt.columns.length).toBe(stmt.params.length);
      expect(Object.isFrozen(stmt.columns)).toBe(true);
      expect(Object.isFrozen(stmt.params)).toBe(true);

      expect(getStatementParam(stmt, 'id')).toBe(validIds.tenantId);
      expect(getStatementParam(stmt, 'name')).toBe(validRawInput.tenantName);
      expect(getStatementParam(stmt, 'default_locale')).toBe('ru-RU');

      // Mutation catch: tenantId and tenantName swapped
      expect(getStatementParam(stmt, 'id')).not.toBe(validRawInput.tenantName);
      expect(getStatementParam(stmt, 'name')).not.toBe(validIds.tenantId);
    });

    it('strictly pairs columns and params for Statement 1: tenant_domains (detects swapped tenant_id/domain and hardcoded kind)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const stmt = result.value.statements[1];
      expect(Array.isArray(stmt.columns)).toBe(true);
      expect(stmt.columns.length).toBe(stmt.params.length);
      expect(Object.isFrozen(stmt.columns)).toBe(true);
      expect(Object.isFrozen(stmt.params)).toBe(true);

      expect(getStatementParam(stmt, 'tenant_id')).toBe(validIds.tenantId);
      expect(getStatementParam(stmt, 'domain')).toBe('acme-shop');
      expect(getStatementParam(stmt, 'kind')).toBe('primary');

      // Mutation catch: tenant_id and domain swapped
      expect(getStatementParam(stmt, 'tenant_id')).not.toBe('acme-shop');
      expect(getStatementParam(stmt, 'domain')).not.toBe(validIds.tenantId);

      // kind must be a parameter, never hardcoded into sql text
      expect(stmt.sql).not.toMatch(/'primary'/i);
    });

    it('strictly pairs columns and params for Statement 2: owner role with BOOTSTRAP_ADMIN_PERMISSIONS (FND-API-76)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const stmt = result.value.statements[OWNER_ROLE_STATEMENT_INDEX];
      expect(tableOf(stmt)).toBe('roles');
      expect(Array.isArray(stmt.columns)).toBe(true);
      expect(stmt.columns.length).toBe(stmt.params.length);
      expect(Object.isFrozen(stmt.columns)).toBe(true);
      expect(Object.isFrozen(stmt.params)).toBe(true);

      expect(getStatementParam(stmt, 'id')).toBe(validIds.roleId);
      expect(getStatementParam(stmt, 'tenant_id')).toBe(validIds.tenantId);

      // One name for the tenant owner everywhere: the role bound to the creator is `owner`,
      // the same name isTenantOwner looks up. Mutation catch: the old `admin` name.
      expect(getStatementParam(stmt, 'name')).toBe('owner');
      expect(getStatementParam(stmt, 'name')).not.toBe('admin');
      expect(ORGANIZATION_ROLES).toContain(getStatementParam(stmt, 'name'));

      // Permissions in the owner statement: exactly the full api set, in order, nothing else.
      const permParams = permissionParams(stmt);
      expect(permParams).toEqual([...BOOTSTRAP_ADMIN_PERMISSIONS]);
      expect(permParams).toEqual([...DEFAULT_ROLE_PERMISSIONS.owner]);
      expect(permParams).toHaveLength(ALL_API_PERMISSIONS.length);
      expect(stmt.columns.filter((c) => c.startsWith('permissions'))).toHaveLength(permParams.length);

      // permissions must be sent as a single ARRAY[...] of placeholders, one per permission.
      expect((stmt.sql.match(/ARRAY\[/g) ?? []).length).toBe(1);
      const arrayMatch = /ARRAY\[([^\]]+)\]/.exec(stmt.sql);
      expect(arrayMatch, `expected ARRAY[...] for permissions in: ${stmt.sql}`).not.toBeNull();
      const placeholders = (arrayMatch?.[1] ?? '').split(',').map((s) => s.trim());
      expect(placeholders).toHaveLength(BOOTSTRAP_ADMIN_PERMISSIONS.length);
      expect(placeholders).toEqual(
        BOOTSTRAP_ADMIN_PERMISSIONS.map((_, i) => `$${stmt.columns.indexOf('permissions') + i + 1}`),
      );
      expect((stmt.sql.match(/permissions/g) ?? []).length).toBe(1);
    });

    it('strictly pairs columns and params for Statements 5..: admin/member/guest roles with DEFAULT_ROLE_PERMISSIONS (FND-API-76)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const extraRoleStatements = result.value.statements.slice(EXTRA_ROLE_STATEMENTS_START);
      const otherRoles = ORGANIZATION_ROLES.filter((r) => r !== 'owner');
      expect(extraRoleStatements).toHaveLength(otherRoles.length);

      const seenIds = new Set<string>([validIds.roleId]);
      extraRoleStatements.forEach((stmt, i) => {
        const roleName = otherRoles[i];
        if (roleName === undefined) {
          throw new Error(`No organization role at index ${i}`);
        }
        expect(tableOf(stmt)).toBe('roles');
        expect(stmt.columns.length).toBe(stmt.params.length);
        expect(Object.isFrozen(stmt.columns)).toBe(true);
        expect(Object.isFrozen(stmt.params)).toBe(true);

        expect(getStatementParam(stmt, 'name')).toBe(roleName);
        expect(getStatementParam(stmt, 'tenant_id')).toBe(validIds.tenantId);

        // Each role gets its own id: a valid ULID, distinct from the owner and from each other,
        // and never the tenant or user id.
        const id = getStatementParam(stmt, 'id');
        expect(id, `${roleName} role id must be a ULID`).toMatch(ULID_RE);
        expect(seenIds.has(id), `${roleName} role id must be unique`).toBe(false);
        seenIds.add(id);
        expect(id).not.toBe(validIds.tenantId);
        expect(id).not.toBe(validIds.userId);

        // Each role gets exactly its own declared set, in order.
        const expectedPerms = DEFAULT_ROLE_PERMISSIONS[roleName];
        expect(expectedPerms.length).toBeGreaterThan(0);
        expect(permissionParams(stmt)).toEqual([...expectedPerms]);
        // Mutation catch: no role but the owner may receive the full set.
        expect(permissionParams(stmt)).not.toEqual([...BOOTSTRAP_ADMIN_PERMISSIONS]);

        // Even a single permission is sent as ARRAY[...], never as a bare scalar placeholder.
        expect(stmt.sql).toMatch(/ARRAY\[\$\d+(?:, \$\d+)*\]\)$/);
      });

      // The owner keeps a strictly larger set than any other role.
      for (const roleName of otherRoles) {
        expect(DEFAULT_ROLE_PERMISSIONS[roleName].length).toBeLessThan(BOOTSTRAP_ADMIN_PERMISSIONS.length);
      }
    });

    it('uses explicit admin/member/guest role ids from deps.ids when given and rejects malformed ones', () => {
      const explicit = {
        ...validIds,
        adminRoleId: '01ARZ3NDEKTSV4RRFFQ69G5FB1',
        memberRoleId: '01ARZ3NDEKTSV4RRFFQ69G5FB2',
        guestRoleId: '01ARZ3NDEKTSV4RRFFQ69G5FB3',
      };
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: explicit,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const byName = new Map(
        result.value.statements
          .filter((s) => tableOf(s) === 'roles')
          .map((s) => [getStatementParam(s, 'name'), getStatementParam(s, 'id')] as const),
      );
      expect(byName.get('owner')).toBe(validIds.roleId);
      expect(byName.get('admin')).toBe(explicit.adminRoleId);
      expect(byName.get('member')).toBe(explicit.memberRoleId);
      expect(byName.get('guest')).toBe(explicit.guestRoleId);
      expect(result.value.ids).toEqual(explicit);

      for (const field of ['adminRoleId', 'memberRoleId', 'guestRoleId'] as const) {
        const bad = buildBootstrapPlan(validRawInput, {
          passwordHash: validPasswordHash,
          ids: { ...validIds, [field]: 'not-a-ulid' },
        });
        expect(isErr(bad), `${field} must be validated as a ULID`).toBe(true);
        if (!bad.ok) {
          expect(bad.error.details).toEqual({ field: 'ids', reason: 'invalid_value' });
        }
      }
    });

    it('strictly pairs columns and params for Statement 3: users (detects swapped userId/tenantId and email/password_hash)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const stmt = result.value.statements[3];
      expect(Array.isArray(stmt.columns)).toBe(true);
      expect(stmt.columns.length).toBe(stmt.params.length);
      expect(Object.isFrozen(stmt.columns)).toBe(true);
      expect(Object.isFrozen(stmt.params)).toBe(true);

      expect(getStatementParam(stmt, 'id')).toBe(validIds.userId);
      expect(getStatementParam(stmt, 'tenant_id')).toBe(validIds.tenantId);
      expect(getStatementParam(stmt, 'email')).toBe(result.value.normalizedEmail);
      expect(getStatementParam(stmt, 'password_hash')).toBe(validPasswordHash);

      // Mutation catch: userId and tenantId swapped
      expect(getStatementParam(stmt, 'id')).not.toBe(validIds.tenantId);
      expect(getStatementParam(stmt, 'tenant_id')).not.toBe(validIds.userId);

      // Mutation catch: email and password_hash swapped
      expect(getStatementParam(stmt, 'email')).not.toBe(validPasswordHash);
      expect(getStatementParam(stmt, 'password_hash')).not.toBe(result.value.normalizedEmail);
    });

    it('strictly pairs columns and params for Statement 4: user_roles', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const stmt = result.value.statements[4];
      expect(Array.isArray(stmt.columns)).toBe(true);
      expect(stmt.columns.length).toBe(stmt.params.length);
      expect(Object.isFrozen(stmt.columns)).toBe(true);
      expect(Object.isFrozen(stmt.params)).toBe(true);

      expect(getStatementParam(stmt, 'tenant_id')).toBe(validIds.tenantId);
      expect(getStatementParam(stmt, 'user_id')).toBe(validIds.userId);
      expect(getStatementParam(stmt, 'role_id')).toBe(validIds.roleId);
    });

    it('strictly parameterizes all dynamic values with $1, $2, ... placeholders in order', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        expect(typeof stmt.sql).toBe('string');
        expect(Array.isArray(stmt.params)).toBe(true);
        expect(Array.isArray(stmt.columns)).toBe(true);

        for (const p of stmt.params) {
          expect(typeof p).toBe('string');
        }

        const matches = stmt.sql.match(/\$[0-9]+/g) ?? [];
        expect(matches.length).toBe(stmt.params.length);

        for (let i = 0; i < stmt.params.length; i++) {
          expect(matches[i]).toBe(`$${i + 1}`);
        }
      }
    });

    it('never embeds tenantName, domain, email, passwordHash, or IDs directly in SQL text', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        expect(stmt.sql).not.toContain(validRawInput.tenantName);
        expect(stmt.sql).not.toContain(validRawInput.domain);
        expect(stmt.sql).not.toContain(validRawInput.email);
        expect(stmt.sql).not.toContain(result.value.normalizedEmail);
        expect(stmt.sql).not.toContain(validPasswordHash);
        expect(stmt.sql).not.toContain(validIds.tenantId);
        expect(stmt.sql).not.toContain(validIds.userId);
        expect(stmt.sql).not.toContain(validIds.roleId);
      }
    });
  });

  describe('Email Normalization and Validation (FND-CORE-23 normalizeLoginEmail)', () => {
    it('preserves dots and plus tag for Gmail addresses: Ivan.Petrov@gmail.com -> ivan.petrov@gmail.com', () => {
      const gmailInput: BootstrapAdminInput = {
        ...validRawInput,
        email: 'Ivan.Petrov@gmail.com',
      };

      const result = buildBootstrapPlan(gmailInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      // Dots must NOT be removed (mutation catch: normalizeEmail vs normalizeLoginEmail)
      expect(result.value.normalizedEmail).toBe('ivan.petrov@gmail.com');

      const usersStmt = result.value.statements[3];
      expect(getStatementParam(usersStmt, 'email')).toBe('ivan.petrov@gmail.com');
      expect(getStatementParam(usersStmt, 'email')).not.toBe('ivanpetrov@gmail.com');
    });

    it('preserves dots and plus tag for Gmail with uppercase and spaces', () => {
      const input: BootstrapAdminInput = {
        ...validRawInput,
        email: '  Ivan.Petrov+ops@Gmail.COM  ',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      expect(result.value.normalizedEmail).toBe('ivan.petrov+ops@gmail.com');
      const usersStmt = result.value.statements[3];
      expect(getStatementParam(usersStmt, 'email')).toBe('ivan.petrov+ops@gmail.com');
    });

    it('rejects email missing @ with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        email: 'not-an-email-at-all',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects empty string email with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        email: '',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects whitespace-only email with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        email: '   ',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects email containing internal whitespace with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        email: 'user name@example.com',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects email with empty local or domain part with reason invalid_value', () => {
      for (const bad of ['@example.com', 'user@', '@']) {
        const input = {
          ...validRawInput,
          email: bad,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'email',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects email with multiple @ characters with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        email: 'user@extra@domain.com',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects email exceeding 254 characters with reason invalid_value (any core reason maps to invalid_value)', () => {
      const longEmail = 'a'.repeat(245) + '@gmail.com'; // 255 chars
      const input = {
        ...validRawInput,
        email: longEmail,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error.details).toEqual({
        field: 'email',
        reason: 'invalid_value',
      });
    });

    it('rejects non-string email with reason invalid_value', () => {
      for (const bad of [null, undefined, 123, {}]) {
        const input = {
          ...validRawInput,
          email: bad,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'email',
            reason: 'invalid_value',
          });
        }
      }
    });
  });

  describe('Tenant Domain Validation (FND-CORE-22 normalizeTenantDomain)', () => {
    it('normalizes valid tenant domains: trims and converts to lowercase', () => {
      const cases = [
        { input: '  Acme-Shop ', expected: 'acme-shop' },
        { input: 'MY-PORTAL', expected: 'my-portal' },
        { input: 'shop123', expected: 'shop123' },
        { input: 'a-1', expected: 'a-1' },
      ];

      for (const tc of cases) {
        const input: BootstrapAdminInput = {
          ...validRawInput,
          domain: tc.input,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isOk(result)).toBe(true);
        if (result.ok) {
          const stmt = result.value.statements[1];
          expect(getStatementParam(stmt, 'domain')).toBe(tc.expected);
        }
      }
    });

    it('rejects reserved domains with verbatim core reason "reserved"', () => {
      const reservedList = [
        'admin',
        'api',
        'app',
        'auth',
        'login',
        'mail',
        'root',
        'system',
        'krona',
        'www',
        'help',
        'support',
        'docs',
        'dev',
        'test',
        'staging',
      ];

      for (const domain of reservedList) {
        const input = {
          ...validRawInput,
          domain,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result), `Expected domain "${domain}" to be rejected as reserved`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'domain',
            reason: 'reserved',
          });
        }
      }
    });

    it('rejects empty or whitespace-only domain with verbatim reason "too_short"', () => {
      for (const domain of ['', '   ', '\t\n']) {
        const input = {
          ...validRawInput,
          domain,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'domain',
            reason: 'too_short',
          });
        }
      }
    });

    it('rejects domain shorter than 3 characters with verbatim reason "too_short"', () => {
      for (const domain of ['ab', 'x', '  z  ']) {
        const input = {
          ...validRawInput,
          domain,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'domain',
            reason: 'too_short',
          });
        }
      }
    });

    it('rejects domain longer than 63 characters with verbatim reason "too_long"', () => {
      const input = {
        ...validRawInput,
        domain: 'a'.repeat(64),
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'domain',
          reason: 'too_long',
        });
      }
    });

    it('rejects domain starting or ending with hyphen with verbatim reason "invalid_hyphen"', () => {
      for (const domain of ['-acme', 'acme-', '-acme-']) {
        const input = {
          ...validRawInput,
          domain,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'domain',
            reason: 'invalid_hyphen',
          });
        }
      }
    });

    it('rejects domain with consecutive hyphens with verbatim reason "invalid_hyphen"', () => {
      const input = {
        ...validRawInput,
        domain: 'acme--shop',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'domain',
          reason: 'invalid_hyphen',
        });
      }
    });

    it('rejects domain with invalid characters with verbatim reason "invalid_character"', () => {
      for (const domain of ['acme.shop', 'acme shop', 'acme_shop', 'acme@shop', 'acme!shop']) {
        const input = {
          ...validRawInput,
          domain,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'domain',
            reason: 'invalid_character',
          });
        }
      }
    });

    it('rejects non-string domain with reason from core (invalid_type)', () => {
      for (const bad of [null, undefined, 123, {}]) {
        const input = {
          ...validRawInput,
          domain: bad,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details?.field).toBe('domain');
        }
      }
    });
  });

  describe('Default Locale Validation (Intl.getCanonicalLocales)', () => {
    it('canonicalizes valid locales: ru-ru -> ru-RU, en-us -> en-US', () => {
      const cases = [
        { raw: 'ru-ru', expected: 'ru-RU' },
        { raw: 'en-us', expected: 'en-US' },
        { raw: 'en-gb', expected: 'en-GB' },
        { raw: 'de-de', expected: 'de-DE' },
        { raw: 'en', expected: 'en' },
      ];

      for (const tc of cases) {
        const input: BootstrapAdminInput = {
          ...validRawInput,
          defaultLocale: tc.raw,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isOk(result)).toBe(true);
        if (result.ok) {
          const stmt = result.value.statements[0];
          expect(getStatementParam(stmt, 'default_locale')).toBe(tc.expected);
        }
      }
    });

    it('rejects invalid locale strings with reason invalid_value ("not-a-locale!!")', () => {
      const invalidLocales = [
        'not-a-locale!!',
        'invalid_locale_with_special_#$',
        'ru_RU', // underscore is invalid BCP 47 in Intl.getCanonicalLocales
        '',
        '   ',
      ];

      for (const loc of invalidLocales) {
        const input = {
          ...validRawInput,
          defaultLocale: loc,
        };

        const result = buildBootstrapPlan(input, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result), `Expected locale "${loc}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'defaultLocale',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects defaultLocale longer than 35 characters with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        defaultLocale: 'x'.repeat(36),
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error.details).toEqual({
        field: 'defaultLocale',
        reason: 'invalid_value',
      });
    });

    it('rejects non-string defaultLocale with reason invalid_value', () => {
      const input = {
        ...validRawInput,
        defaultLocale: 12345,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error.details).toEqual({
        field: 'defaultLocale',
        reason: 'invalid_value',
      });
    });
  });

  describe('Security: Strict Password Confidentiality', () => {
    it('NEVER includes the raw password in any SQL query of any statement', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        expect(stmt.sql).not.toContain(validSecretPassword);
      }
    });

    it('NEVER includes the raw password in any parameter of any statement', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      for (const stmt of result.value.statements) {
        for (const param of stmt.params) {
          expect(param).not.toContain(validSecretPassword);
        }
      }
    });

    it('NEVER contains the raw password anywhere in the returned plan object', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      const serialized = JSON.stringify(result.value);
      expect(serialized).not.toContain(validSecretPassword);
    });

    it('NEVER includes the raw password in error details or message when policy fails', () => {
      const weakPassword = 'weak';
      const input: BootstrapAdminInput = {
        ...validRawInput,
        password: weakPassword,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      const serialized = JSON.stringify(result.error);
      expect(serialized).not.toContain(weakPassword);
      expect(result.error.message).not.toContain(weakPassword);
    });
  });

  describe('Validation: Password Policy (FND-CORE-20)', () => {
    it('rejects passwords shorter than 12 characters with policy_violation', () => {
      const input = {
        ...validRawInput,
        password: 'Short1!a',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without uppercase characters', () => {
      const input = {
        ...validRawInput,
        password: 'all_lowercase_12345!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without lowercase characters', () => {
      const input = {
        ...validRawInput,
        password: 'ALL_UPPERCASE_12345!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords without numeric digits', () => {
      const input = {
        ...validRawInput,
        password: 'NoDigitsAllowedHere!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects passwords containing email identity parts derived from normalized login email', () => {
      const input = {
        ...validRawInput,
        email: 'Ivan.Petrov@gmail.com',
        password: 'IvanPetrovPassword123!',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });

    it('rejects non-string password', () => {
      const input = {
        ...validRawInput,
        password: 123456789012,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'password',
        reason: 'policy_violation',
      });
    });
  });

  describe('Validation: tenantName', () => {
    it('rejects empty tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: '',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('rejects whitespace-only tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: '    ',
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantName exceeding 255 characters', () => {
      const input = {
        ...validRawInput,
        tenantName: 'a'.repeat(256),
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });

    it('accepts tenantName of exactly 255 characters after trimming', () => {
      const exact255 = 'x'.repeat(255);
      const input = {
        ...validRawInput,
        tenantName: `  ${exact255}  `,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(result)).toBe(true);
      if (!result.ok) return;

      expect(getStatementParam(result.value.statements[0], 'name')).toBe(exact255);
    });

    it('rejects non-string tenantName', () => {
      const input = {
        ...validRawInput,
        tenantName: 12345,
      };

      const result = buildBootstrapPlan(input, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'tenantName',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: BootstrapIds (Crockford ULID)', () => {
    it('rejects missing or malformed ids object', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: null as unknown as BootstrapIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId with invalid length (25 chars)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId with invalid length (27 chars)', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01ARZ3NDEKTSV4RRFFQ69G5FA12',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects tenantId containing forbidden Crockford characters (I, L, O, U)', () => {
      for (const badChar of ['I', 'L', 'O', 'U']) {
        const result = buildBootstrapPlan(validRawInput, {
          passwordHash: validPasswordHash,
          ids: {
            ...validIds,
            tenantId: `01ARZ3NDEKTSV4RRFFQ69G5FA${badChar}`,
          },
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'ids',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects lowercase characters in tenantId', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          tenantId: '01arz3ndektsv4rrffq69g5fa1',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects invalid userId ULID', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          userId: 'NOT_A_VALID_ULID_STRING!!',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });

    it('rejects invalid roleId ULID', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: {
          ...validIds,
          roleId: '',
        },
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'ids',
        reason: 'invalid_value',
      });
    });
  });

  describe('Validation: passwordHash', () => {
    it('rejects empty passwordHash', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: '',
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'passwordHash',
        reason: 'invalid_value',
      });
    });

    it('rejects hash not starting with $scrypt$', () => {
      const invalidHashes = [
        '$2b$12$e8Y7a2r3v4b5c6d7e8f9g0h1i2j3k4l5m6n7o8p9q0r1s2t3u4v5w',
        '$argon2id$v=19$m=65536,t=3,p=4$somehash',
        'plain_unhashed_password_string',
        'scrypt$without_leading_dollar',
      ];

      for (const badHash of invalidHashes) {
        const result = buildBootstrapPlan(validRawInput, {
          passwordHash: badHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'passwordHash',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects non-string passwordHash', () => {
      const result = buildBootstrapPlan(validRawInput, {
        passwordHash: 12345 as unknown as string,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
      expect(result.error.details).toEqual({
        field: 'passwordHash',
        reason: 'invalid_value',
      });
    });
  });

  describe('Input Object Validation and Pure Function Characteristics', () => {
    it('rejects null input', () => {
      const result = buildBootstrapPlan(null, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
    });

    it('rejects undefined input', () => {
      const result = buildBootstrapPlan(undefined, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isErr(result)).toBe(true);
      if (result.ok) return;

      expect(result.error).toBeInstanceOf(ValidationError);
    });

    it('rejects primitive inputs (number, string, boolean)', () => {
      for (const primitive of [123, 'string', true]) {
        const result = buildBootstrapPlan(primitive, {
          passwordHash: validPasswordHash,
          ids: validIds,
        });

        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('is a pure, deterministic function without side-effects', () => {
      const run1 = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });
      const run2 = buildBootstrapPlan(validRawInput, {
        passwordHash: validPasswordHash,
        ids: validIds,
      });

      expect(isOk(run1)).toBe(true);
      expect(isOk(run2)).toBe(true);
      if (run1.ok && run2.ok) {
        expect(run1.value).toEqual(run2.value);
      }
    });
  });
});
