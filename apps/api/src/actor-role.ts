import { isOrganizationRole, ORGANIZATION_ROLES, type OrganizationRole } from '@krona/core';
import type { RequestContext } from './request-context.js';

/**
 * The actor's role as the tenant's roles table names it: the most senior built-in role held.
 * Permissions are consulted only when the context carries no role names at all.
 * FND-API-98
 */
export function resolveActorRole(context: RequestContext): OrganizationRole | undefined {
  if (!context || typeof context !== 'object') {
    return undefined;
  }

  if ('roles' in context && context.roles !== undefined) {
    if (!Array.isArray(context.roles) || context.roles.length === 0) {
      return undefined;
    }
    const orgRoles = context.roles.filter(isOrganizationRole);
    for (const role of ORGANIZATION_ROLES) {
      if (orgRoles.includes(role)) {
        return role;
      }
    }
    return undefined;
  }

  if (Array.isArray(context.permissions)) {
    if (context.permissions.some((p) => p === 'role:owner' || p === 'owner')) {
      return 'owner';
    }
    if (context.permissions.some((p) => p === 'role:admin' || p === 'admin')) {
      return 'admin';
    }
    if (
      context.permissions.some(
        (p) =>
          p === 'organization:write' ||
          p === 'invites:write' ||
          p === 'members:write',
      )
    ) {
      return 'admin';
    }
    if (context.permissions.some((p) => p === 'role:member' || p === 'member')) {
      return 'member';
    }
    if (context.permissions.some((p) => p === 'role:guest' || p === 'guest')) {
      return 'guest';
    }
  }

  return undefined;
}
