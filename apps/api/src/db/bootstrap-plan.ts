import { createHash } from 'node:crypto';
import {
  checkPasswordPolicy,
  err,
  normalizeLoginEmail,
  normalizeTenantDomain,
  ok,
  type Result,
  ValidationError,
} from '@krona/core';

import { ALL_API_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from '../permissions.js';

export interface BootstrapAdminInput {
  readonly tenantName: string;
  readonly domain: string;
  readonly email: string;
  readonly password: string;
  readonly defaultLocale?: string;
}

export interface BootstrapIds {
  readonly tenantId: string;
  readonly userId: string;
  readonly roleId: string;
  readonly adminRoleId?: string;
  readonly memberRoleId?: string;
  readonly guestRoleId?: string;
  readonly roleIds?: Readonly<Record<string, string>>;
}

export interface BootstrapStatement {
  readonly sql: string;
  readonly params: readonly string[];
  readonly columns: readonly string[];
}

export interface BootstrapPlan {
  readonly statements: readonly BootstrapStatement[];
  readonly ids: BootstrapIds;
  readonly normalizedEmail: string;
}

export const BOOTSTRAP_ADMIN_PERMISSIONS: readonly string[] = ALL_API_PERMISSIONS;

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function deterministicUlid(seed: string): string {
  const hash = createHash('sha256').update(seed).digest();
  let out = CROCKFORD[hash[0]! % 8]!;
  for (let i = 1; i < 26; i++) {
    out += CROCKFORD[hash[i]! % 32]!;
  }
  return out;
}

function buildInsertSql(table: string, columns: readonly string[]): string {
  const colGroups = new Map<string, number[]>();
  columns.forEach((col, idx) => {
    const list = colGroups.get(col);
    if (list) {
      list.push(idx + 1);
    } else {
      colGroups.set(col, [idx + 1]);
    }
  });

  const colNames: string[] = [];
  const valueExpressions: string[] = [];

  for (const [col, indices] of colGroups.entries()) {
    colNames.push(col);
    if (col === 'permissions' || indices.length > 1) {
      valueExpressions.push(`ARRAY[${indices.map((i) => `$${i}`).join(', ')}]`);
    } else {
      const idx = indices[0];
      if (idx !== undefined) {
        valueExpressions.push(`$${idx}`);
      }
    }
  }

  return `INSERT INTO ${table} (${colNames.join(', ')}) VALUES (${valueExpressions.join(', ')})`;
}

function createBootstrapStatement(
  table: string,
  columns: readonly string[],
  params: readonly string[],
): BootstrapStatement {
  const sql = buildInsertSql(table, columns);
  return Object.freeze({
    sql,
    params: Object.freeze([...params]),
    columns: Object.freeze([...columns]),
  });
}

export function buildBootstrapPlan(
  input: unknown,
  deps: { readonly passwordHash: string; readonly ids: BootstrapIds },
): Result<BootstrapPlan, ValidationError> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return err(new ValidationError(Object.freeze({ field: 'input', reason: 'invalid_type' })));
  }
  const inputRecord = input as Record<string, unknown>;

  if (typeof deps !== 'object' || deps === null || Array.isArray(deps)) {
    return err(new ValidationError(Object.freeze({ field: 'deps', reason: 'invalid_type' })));
  }

  // 1. Validate tenantName
  const tenantNameRaw = inputRecord.tenantName;
  if (
    typeof tenantNameRaw !== 'string' ||
    tenantNameRaw.trim().length === 0 ||
    tenantNameRaw.trim().length > 255
  ) {
    return err(new ValidationError(Object.freeze({ field: 'tenantName', reason: 'invalid_value' })));
  }
  const tenantName = tenantNameRaw.trim();

  // 2. Validate domain
  const domainRaw = inputRecord.domain;
  const domainRes = normalizeTenantDomain(domainRaw);
  if (!domainRes.ok) {
    const reason = typeof domainRes.error.details?.reason === 'string'
      ? domainRes.error.details.reason
      : 'invalid_value';
    return err(new ValidationError(Object.freeze({ field: 'domain', reason })));
  }
  const normalizedDomain = domainRes.value;

  // 3. Validate email
  const emailRaw = inputRecord.email;
  const emailRes = normalizeLoginEmail(emailRaw);
  if (!emailRes.ok) {
    return err(new ValidationError(Object.freeze({ field: 'email', reason: 'invalid_value' })));
  }
  const normalizedEmail = emailRes.value;

  // 4. Validate password with checkPasswordPolicy (identityParts from normalized email)
  const passwordRaw = inputRecord.password;
  if (typeof passwordRaw !== 'string') {
    return err(new ValidationError(Object.freeze({ field: 'password', reason: 'policy_violation' })));
  }

  const atIdx = normalizedEmail.indexOf('@');
  const localPart = atIdx !== -1 ? normalizedEmail.slice(0, atIdx) : normalizedEmail;
  const subParts = localPart.split(/[._+-]/).filter((p) => p.length >= 3);

  const identityParts = Array.from(
    new Set([normalizedEmail, localPart, ...subParts].filter((p) => p.length > 0)),
  );

  const policyIssues = checkPasswordPolicy(passwordRaw, {
    identityParts,
  });
  if (policyIssues.length > 0) {
    return err(new ValidationError(Object.freeze({ field: 'password', reason: 'policy_violation' })));
  }

  // 5. Validate defaultLocale (optional, defaults to 'ru-RU')
  let defaultLocale = 'ru-RU';
  const defaultLocaleRaw = inputRecord.defaultLocale;
  if (defaultLocaleRaw !== undefined) {
    if (typeof defaultLocaleRaw !== 'string') {
      return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
    }
    const trimmed = defaultLocaleRaw.trim();
    if (trimmed.length === 0 || trimmed.length > 35 || defaultLocaleRaw.length > 35) {
      return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
    }
    try {
      const canonical = Intl.getCanonicalLocales(trimmed);
      if (!canonical || canonical.length !== 1 || !canonical[0]) {
        return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
      }
      if (canonical[0].length > 35) {
        return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
      }
      defaultLocale = canonical[0];
    } catch (e) {
      if (e instanceof RangeError) {
        return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
      }
      return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
    }
  }

  // 6. Validate deps.ids (all 3 required must be ULIDs)
  const idsRaw = deps.ids as unknown;
  if (
    typeof idsRaw !== 'object' ||
    idsRaw === null ||
    Array.isArray(idsRaw)
  ) {
    return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
  }

  const idsRecord = idsRaw as Record<string, unknown>;
  const tenantId = idsRecord.tenantId;
  const userId = idsRecord.userId;
  const roleId = idsRecord.roleId;

  if (
    typeof tenantId !== 'string' ||
    !ULID_RE.test(tenantId) ||
    typeof userId !== 'string' ||
    !ULID_RE.test(userId) ||
    typeof roleId !== 'string' ||
    !ULID_RE.test(roleId)
  ) {
    return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
  }

  let adminRoleId: string;
  if (idsRecord.adminRoleId !== undefined) {
    if (typeof idsRecord.adminRoleId !== 'string' || !ULID_RE.test(idsRecord.adminRoleId)) {
      return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
    }
    adminRoleId = idsRecord.adminRoleId;
  } else if (idsRecord.roleIds && typeof idsRecord.roleIds === 'object' && !Array.isArray(idsRecord.roleIds)) {
    const rIds = idsRecord.roleIds as Record<string, unknown>;
    if (rIds.admin !== undefined) {
      if (typeof rIds.admin !== 'string' || !ULID_RE.test(rIds.admin)) {
        return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
      }
      adminRoleId = rIds.admin;
    } else {
      adminRoleId = deterministicUlid(`${tenantId}:admin`);
    }
  } else {
    adminRoleId = deterministicUlid(`${tenantId}:admin`);
  }

  let memberRoleId: string;
  if (idsRecord.memberRoleId !== undefined) {
    if (typeof idsRecord.memberRoleId !== 'string' || !ULID_RE.test(idsRecord.memberRoleId)) {
      return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
    }
    memberRoleId = idsRecord.memberRoleId;
  } else if (idsRecord.roleIds && typeof idsRecord.roleIds === 'object' && !Array.isArray(idsRecord.roleIds)) {
    const rIds = idsRecord.roleIds as Record<string, unknown>;
    if (rIds.member !== undefined) {
      if (typeof rIds.member !== 'string' || !ULID_RE.test(rIds.member)) {
        return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
      }
      memberRoleId = rIds.member;
    } else {
      memberRoleId = deterministicUlid(`${tenantId}:member`);
    }
  } else {
    memberRoleId = deterministicUlid(`${tenantId}:member`);
  }

  let guestRoleId: string;
  if (idsRecord.guestRoleId !== undefined) {
    if (typeof idsRecord.guestRoleId !== 'string' || !ULID_RE.test(idsRecord.guestRoleId)) {
      return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
    }
    guestRoleId = idsRecord.guestRoleId;
  } else if (idsRecord.roleIds && typeof idsRecord.roleIds === 'object' && !Array.isArray(idsRecord.roleIds)) {
    const rIds = idsRecord.roleIds as Record<string, unknown>;
    if (rIds.guest !== undefined) {
      if (typeof rIds.guest !== 'string' || !ULID_RE.test(rIds.guest)) {
        return err(new ValidationError(Object.freeze({ field: 'ids', reason: 'invalid_value' })));
      }
      guestRoleId = rIds.guest;
    } else {
      guestRoleId = deterministicUlid(`${tenantId}:guest`);
    }
  } else {
    guestRoleId = deterministicUlid(`${tenantId}:guest`);
  }

  // 7. Validate deps.passwordHash (must start with '$scrypt$')
  const passwordHashRaw = deps.passwordHash as unknown;
  if (
    typeof passwordHashRaw !== 'string' ||
    passwordHashRaw.length === 0 ||
    !passwordHashRaw.startsWith('$scrypt$')
  ) {
    return err(new ValidationError(Object.freeze({ field: 'passwordHash', reason: 'invalid_value' })));
  }

  // 8. Statements: tenants, tenant_domains, roles (owner), users, user_roles, roles (admin, member, guest)
  const ownerColumns = ['id', 'tenant_id', 'name', ...BOOTSTRAP_ADMIN_PERMISSIONS.map(() => 'permissions')];
  const ownerParams = [roleId, tenantId, 'owner', ...BOOTSTRAP_ADMIN_PERMISSIONS];

  const adminPerms = DEFAULT_ROLE_PERMISSIONS.admin;
  const adminColumns = ['id', 'tenant_id', 'name', ...adminPerms.map(() => 'permissions')];
  const adminParams = [adminRoleId, tenantId, 'admin', ...adminPerms];

  const memberPerms = DEFAULT_ROLE_PERMISSIONS.member;
  const memberColumns = ['id', 'tenant_id', 'name', ...memberPerms.map(() => 'permissions')];
  const memberParams = [memberRoleId, tenantId, 'member', ...memberPerms];

  const guestPerms = DEFAULT_ROLE_PERMISSIONS.guest;
  const guestColumns = ['id', 'tenant_id', 'name', ...guestPerms.map(() => 'permissions')];
  const guestParams = [guestRoleId, tenantId, 'guest', ...guestPerms];

  const statements: readonly BootstrapStatement[] = Object.freeze([
    createBootstrapStatement('tenants', ['id', 'name', 'default_locale'], [tenantId, tenantName, defaultLocale]),
    createBootstrapStatement('tenant_domains', ['tenant_id', 'domain', 'kind'], [tenantId, normalizedDomain, 'primary']),
    createBootstrapStatement('roles', ownerColumns, ownerParams),
    createBootstrapStatement('users', ['id', 'tenant_id', 'email', 'password_hash'], [userId, tenantId, normalizedEmail, passwordHashRaw]),
    createBootstrapStatement('user_roles', ['tenant_id', 'user_id', 'role_id'], [tenantId, userId, roleId]),
    createBootstrapStatement('roles', adminColumns, adminParams),
    createBootstrapStatement('roles', memberColumns, memberParams),
    createBootstrapStatement('roles', guestColumns, guestParams),
  ]);

  const returnedIds: Record<string, unknown> = {
    tenantId,
    userId,
    roleId,
  };
  if (idsRecord.adminRoleId !== undefined) {
    returnedIds.adminRoleId = adminRoleId;
  }
  if (idsRecord.memberRoleId !== undefined) {
    returnedIds.memberRoleId = memberRoleId;
  }
  if (idsRecord.guestRoleId !== undefined) {
    returnedIds.guestRoleId = guestRoleId;
  }
  if (idsRecord.roleIds !== undefined) {
    returnedIds.roleIds = Object.freeze({
      owner: roleId,
      admin: adminRoleId,
      member: memberRoleId,
      guest: guestRoleId,
    });
  }

  return ok(
    Object.freeze({
      statements,
      ids: Object.freeze(returnedIds as unknown as BootstrapIds),
      normalizedEmail,
    }),
  );
}
