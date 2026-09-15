import {
  type Result,
  type ValidationError,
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

export function buildBootstrapPlan(
  _input: unknown,
  _deps: { readonly passwordHash: string; readonly ids: BootstrapIds },
): Result<BootstrapPlan, ValidationError> {
  throw new Error('не реализовано');
}

