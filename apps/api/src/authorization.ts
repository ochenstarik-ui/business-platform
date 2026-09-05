import {
  hasPermission,
  NotFoundError,
  type ActorContext,
  type PermissionRequirement,
} from '@krona/core';

/**
 * Fail closed before a database-backed use case starts. The same public error is
 * used for a missing object so callers cannot probe whether the object exists.
 */
export function requirePermission(actor: ActorContext, requirement: PermissionRequirement): void {
  if (!hasPermission(actor, requirement)) throw new NotFoundError();
}
