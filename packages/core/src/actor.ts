/**
 * Domain-neutral authorization types and pure permission checks.
 * Persistence / HTTP guards live in the backend — not here.
 */

import type { Ulid } from './ulid.js';

/** Stable permission identifier, e.g. `orders:write`. */
export type Permission = string & { readonly __brand: 'Permission' };

export type Role = {
  readonly id: Ulid;
  readonly name: string;
  readonly permissions: readonly Permission[];
};

/**
 * Authenticated actor snapshot for a request.
 * Field names are camelCase in TypeScript; wire mapping is elsewhere.
 *
 * `deniedPermissions` (optional) lists explicit denials. A denial always
 * overrides an allowance for the same permission string.
 */
export type ActorContext = {
  readonly tenantId: Ulid;
  readonly userId: Ulid;
  readonly permissions: readonly Permission[];
  /** Explicit denials; win over entries in `permissions`. */
  readonly deniedPermissions?: readonly Permission[];
};

/** Single permission, or a group: all-of / any-of. */
export type PermissionRequirement =
  | Permission
  | { readonly allOf: readonly Permission[] }
  | { readonly anyOf: readonly Permission[] };

export function permission(value: string): Permission {
  return value as Permission;
}

function isDenied(actor: ActorContext, perm: Permission): boolean {
  const denied = actor.deniedPermissions;
  if (denied === undefined || denied.length === 0) return false;
  return denied.includes(perm);
}

function isAllowed(actor: ActorContext, perm: Permission): boolean {
  if (isDenied(actor, perm)) return false;
  return actor.permissions.includes(perm);
}

/**
 * Whether `actor` satisfies `required`.
 * Denial beats allowance for every leaf permission.
 * - bare Permission: must be allowed and not denied
 * - allOf: every member allowed (and not denied)
 * - anyOf: at least one member allowed (and not denied)
 */
export function hasPermission(
  actor: ActorContext,
  required: PermissionRequirement,
): boolean {
  if (typeof required === 'string') {
    return isAllowed(actor, required);
  }
  if ('allOf' in required) {
    if (required.allOf.length === 0) return true;
    return required.allOf.every((p) => isAllowed(actor, p));
  }
  if (required.anyOf.length === 0) return false;
  return required.anyOf.some((p) => isAllowed(actor, p));
}
