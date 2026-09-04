/**
 * Domain-neutral authorization types only.
 * Enforcement (guards, RBAC checks) lives in the backend — not here.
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
 */
export type ActorContext = {
  readonly tenantId: Ulid;
  readonly userId: Ulid;
  readonly permissions: readonly Permission[];
};

export function permission(value: string): Permission {
  return value as Permission;
}
