import type { OrganizationRole } from '@krona/core';
import type { RequestContext } from './request-context.js';

/**
 * The actor's role as the tenant's roles table names it: the most senior built-in role held.
 * Permissions are consulted only when the context carries no role names at all.
 * FND-API-98
 */
export function resolveActorRole(context: RequestContext): OrganizationRole | undefined {
  void context;
  throw new Error('не реализовано');
}
