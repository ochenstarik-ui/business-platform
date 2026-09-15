import {
  checkPasswordPolicy,
  err,
  normalizeEmail,
  ok,
  type Result,
  ValidationError,
} from '@krona/core';

export interface BootstrapAdminInput {
  readonly tenantName: string;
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

  // 2. Validate email
  const emailRaw = inputRecord.email;
  if (
    typeof emailRaw !== 'string' ||
    emailRaw.trim() === '' ||
    !emailRaw.includes('@')
  ) {
    return err(new ValidationError(Object.freeze({ field: 'email', reason: 'invalid_value' })));
  }
  const emailNorm = normalizeEmail(emailRaw);
  if (emailNorm.normalized === '' || emailNorm.normalized.length > 255) {
    return err(new ValidationError(Object.freeze({ field: 'email', reason: 'invalid_value' })));
  }
  const normalizedEmail = emailNorm.normalized;

  // 3. Validate password with checkPasswordPolicy (identityParts from input email)
  const passwordRaw = inputRecord.password;
  if (typeof passwordRaw !== 'string') {
    return err(new ValidationError(Object.freeze({ field: 'password', reason: 'policy_violation' })));
  }

  const rawTrimmed = emailRaw.trim();
  const atIdx = rawTrimmed.indexOf('@');
  const localPart = atIdx !== -1 ? rawTrimmed.slice(0, atIdx) : rawTrimmed;
  const subParts = localPart.split(/[._+-]/).filter((p) => p.length >= 3);

  const identityParts = Array.from(
    new Set([emailRaw, rawTrimmed, normalizedEmail, localPart, ...subParts].filter((p) => p.length > 0)),
  );

  const policyIssues = checkPasswordPolicy(passwordRaw, {
    identityParts,
  });
  if (policyIssues.length > 0) {
    return err(new ValidationError(Object.freeze({ field: 'password', reason: 'policy_violation' })));
  }

  // 4. Validate defaultLocale (optional, defaults to 'ru-RU')
  let defaultLocale = 'ru-RU';
  const defaultLocaleRaw = inputRecord.defaultLocale;
  if (defaultLocaleRaw !== undefined) {
    if (
      typeof defaultLocaleRaw !== 'string' ||
      defaultLocaleRaw.trim().length === 0 ||
      defaultLocaleRaw.trim().length > 35 ||
      defaultLocaleRaw.length > 35
    ) {
      return err(new ValidationError(Object.freeze({ field: 'defaultLocale', reason: 'invalid_value' })));
    }
    defaultLocale = defaultLocaleRaw.trim();
  }

  // 5. Validate deps.ids (all 3 must be ULIDs)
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

  // 6. Validate deps.passwordHash (must start with '$scrypt$')
  const passwordHashRaw = deps.passwordHash as unknown;
  if (
    typeof passwordHashRaw !== 'string' ||
    passwordHashRaw.length === 0 ||
    !passwordHashRaw.startsWith('$scrypt$')
  ) {
    return err(new ValidationError(Object.freeze({ field: 'passwordHash', reason: 'invalid_value' })));
  }

  // 7. Statements: tenants, roles, users, user_roles
  const rolePlaceholders = BOOTSTRAP_ADMIN_PERMISSIONS.map((_, i) => `$${i + 4}`).join(', ');

  const statements: readonly BootstrapStatement[] = Object.freeze([
    Object.freeze({
      sql: 'INSERT INTO tenants (id, name, default_locale) VALUES ($1, $2, $3)',
      params: Object.freeze([tenantId, tenantName, defaultLocale]),
    }),
    Object.freeze({
      sql: `INSERT INTO roles (id, tenant_id, name, permissions) VALUES ($1, $2, $3, ARRAY[${rolePlaceholders}])`,
      params: Object.freeze([roleId, tenantId, 'admin', ...BOOTSTRAP_ADMIN_PERMISSIONS]),
    }),
    Object.freeze({
      sql: 'INSERT INTO users (id, tenant_id, email, password_hash) VALUES ($1, $2, $3, $4)',
      params: Object.freeze([userId, tenantId, normalizedEmail, passwordHashRaw]),
    }),
    Object.freeze({
      sql: 'INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)',
      params: Object.freeze([tenantId, userId, roleId]),
    }),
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
