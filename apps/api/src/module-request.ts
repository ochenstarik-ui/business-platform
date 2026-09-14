import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { matchModuleRoute } from './module-route.js';

export interface ModuleRequestInput {
  readonly pathname: string;
  readonly table: ModuleMountTable;
  readonly registry: ModulePermissionRegistry;
  readonly requiredPermissions?: readonly string[] | null; // набор прав, объявленных модулем
  readonly grantedPermissions: readonly string[]; // права актора
}

export type ModuleDecision =
  | { readonly kind: 'dispatch'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'unavailable'; readonly moduleId: string } // lifecycle disabled → 503
  | { readonly kind: 'forbidden' } // нет права → закрываем
  | { readonly kind: 'not_found' };

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function resolveModuleRequest(input: unknown): Result<ModuleDecision, ValidationError> {
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
    }

    if (!hasOwn(input, 'table')) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }
    const table = (input as Record<string, unknown>).table;
    if (typeof table !== 'object' || table === null || Array.isArray(table)) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }
    if (!hasOwn(table, 'modules') || !Array.isArray((table as Record<string, unknown>).modules)) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }

    if (!hasOwn(input, 'registry')) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }
    const registry = (input as Record<string, unknown>).registry;
    if (typeof registry !== 'object' || registry === null || Array.isArray(registry)) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }
    if (
      !hasOwn(registry, 'permissions') ||
      !Array.isArray((registry as Record<string, unknown>).permissions)
    ) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }

    if (!hasOwn(input, 'grantedPermissions')) {
      return err(new ValidationError({ field: 'grantedPermissions', reason: 'invalid_type' }));
    }
    const grantedPermissions = (input as Record<string, unknown>).grantedPermissions;
    if (!Array.isArray(grantedPermissions)) {
      return err(new ValidationError({ field: 'grantedPermissions', reason: 'invalid_type' }));
    }
    for (let i = 0; i < grantedPermissions.length; i++) {
      if (typeof grantedPermissions[i] !== 'string') {
        return err(new ValidationError({ field: 'grantedPermissions', reason: 'invalid_type' }));
      }
    }

    if (hasOwn(input, 'requiredPermission')) {
      return err(new ValidationError({ field: 'requiredPermission', reason: 'invalid_type' }));
    }

    let requiredPermissions: readonly string[] | null | undefined;
    if (hasOwn(input, 'requiredPermissions')) {
      const rawReq = (input as Record<string, unknown>).requiredPermissions;
      if (rawReq === undefined) {
        return err(new ValidationError({ field: 'requiredPermissions', reason: 'invalid_type' }));
      }
      if (rawReq === null) {
        requiredPermissions = null;
      } else if (Array.isArray(rawReq)) {
        for (let i = 0; i < rawReq.length; i++) {
          if (typeof rawReq[i] !== 'string') {
            return err(new ValidationError({ field: 'requiredPermissions', reason: 'invalid_type' }));
          }
        }
        requiredPermissions = Object.freeze([...rawReq]);
      } else {
        return err(new ValidationError({ field: 'requiredPermissions', reason: 'invalid_type' }));
      }
    }

    const rawPathname = hasOwn(input, 'pathname')
      ? (input as Record<string, unknown>).pathname
      : undefined;

    const matchResult = matchModuleRoute(
      rawPathname as string,
      (table as ModuleMountTable).modules,
    );
    if (!matchResult.ok) {
      return matchResult;
    }

    const match = matchResult.value;
    if (match.kind === 'none') {
      return ok(Object.freeze({ kind: 'not_found' }));
    }

    if (match.kind === 'unavailable') {
      return ok(Object.freeze({ kind: 'unavailable', moduleId: match.moduleId }));
    }

    if (requiredPermissions === null || (Array.isArray(requiredPermissions) && requiredPermissions.length === 0)) {
      // Closed decision: 0 required permissions / null -> access cannot be granted
      return ok(Object.freeze({ kind: 'forbidden' }));
    }

    if (requiredPermissions === undefined) {
      const regPermissions = (registry as ModulePermissionRegistry).permissions;
      const modulePerms = regPermissions.filter(
        (p): p is { readonly permission: string; readonly moduleId: string } =>
          typeof p === 'object' &&
          p !== null &&
          'moduleId' in p &&
          (p as { readonly moduleId: unknown }).moduleId === match.moduleId &&
          'permission' in p &&
          typeof (p as { readonly permission: unknown }).permission === 'string',
      );
      if (modulePerms.length === 0) {
        return ok(
          Object.freeze({
            kind: 'dispatch',
            moduleId: match.moduleId,
            rest: match.rest,
          }),
        );
      }
      const hasAny = modulePerms.some((p) => grantedPermissions.includes(p.permission));
      if (!hasAny) {
        return ok(Object.freeze({ kind: 'forbidden' }));
      }
      return ok(
        Object.freeze({
          kind: 'dispatch',
          moduleId: match.moduleId,
          rest: match.rest,
        }),
      );
    }

    const regPermissions = (registry as ModulePermissionRegistry).permissions;
    for (const required of requiredPermissions) {
      const registered = regPermissions.find(
        (p) =>
          typeof p === 'object' &&
          p !== null &&
          (p as { readonly permission?: unknown }).permission === required,
      );

      if (!registered) {
        return ok(Object.freeze({ kind: 'forbidden' }));
      }

      if (registered.moduleId !== match.moduleId) {
        return ok(Object.freeze({ kind: 'forbidden' }));
      }

      if (!grantedPermissions.includes(required)) {
        return ok(Object.freeze({ kind: 'forbidden' }));
      }
    }

    return ok(
      Object.freeze({
        kind: 'dispatch',
        moduleId: match.moduleId,
        rest: match.rest,
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }
}
