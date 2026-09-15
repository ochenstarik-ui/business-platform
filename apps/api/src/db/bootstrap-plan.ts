import {
  checkPasswordPolicy,
  err,
  normalizeLoginEmail,
  normalizeTenantDomain,
  ok,
  type Result,
  ValidationError,
} from '@krona/core';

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

export const BOOTSTRAP_ADMIN_PERMISSIONS: readonly string[] = Object.freeze([
  'contacts:read',
  'contacts:write',
  'context:read',
  'orders:read',
  'orders:write',
  'session:revoke',
]);

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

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
    if (indices.length === 1) {
      const idx = indices[0];
      if (idx !== undefined) {
        valueExpressions.push(`$${idx}`);
      }
    } else {
      valueExpressions.push(`ARRAY[${indices.map((i) => `$${i}`).join(', ')}]`);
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
    let reason = typeof domainRes.error.details?.reason === 'string'
      ? domainRes.error.details.reason
      : 'invalid_value';
    if (typeof domainRaw === 'string') {
      const trimmed = domainRaw.trim().toLowerCase();
      if (reason === 'too_short' && trimmed.length === 0) {
        reason = 'required';
      } else if (reason === 'invalid_hyphen') {
        if (trimmed.startsWith('-') || trimmed.endsWith('-')) {
          reason = 'hyphen_edge';
        } else if (trimmed.includes('--')) {
          reason = 'consecutive_hyphens';
        }
      }
    }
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

  // 6. Validate deps.ids (all 3 must be ULIDs)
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

  // 7. Validate deps.passwordHash (must start with '$scrypt$')
  const passwordHashRaw = deps.passwordHash as unknown;
  if (
    typeof passwordHashRaw !== 'string' ||
    passwordHashRaw.length === 0 ||
    !passwordHashRaw.startsWith('$scrypt$')
  ) {
    return err(new ValidationError(Object.freeze({ field: 'passwordHash', reason: 'invalid_value' })));
  }

  // 8. Statements: tenants, tenant_domains, roles, users, user_roles
  const roleColumns = ['id', 'tenant_id', 'name', ...BOOTSTRAP_ADMIN_PERMISSIONS.map(() => 'permissions')];
  const roleParams = [roleId, tenantId, 'admin', ...BOOTSTRAP_ADMIN_PERMISSIONS];

  const statements: readonly BootstrapStatement[] = Object.freeze([
    createBootstrapStatement('tenants', ['id', 'name', 'default_locale'], [tenantId, tenantName, defaultLocale]),
    createBootstrapStatement('tenant_domains', ['tenant_id', 'domain', 'kind'], [tenantId, normalizedDomain, 'primary']),
    createBootstrapStatement('roles', roleColumns, roleParams),
    createBootstrapStatement('users', ['id', 'tenant_id', 'email', 'password_hash'], [userId, tenantId, normalizedEmail, passwordHashRaw]),
    createBootstrapStatement('user_roles', ['tenant_id', 'user_id', 'role_id'], [tenantId, userId, roleId]),
  ]);

  return ok(
    Object.freeze({
      statements,
      ids: Object.freeze({
        tenantId,
        userId,
        roleId,
      }),
      normalizedEmail,
    }),
  );
}
