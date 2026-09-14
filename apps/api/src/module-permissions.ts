import { err, ok, type Result, ValidationError } from '@krona/core';

export interface ModulePermissionDeclaration {
  readonly moduleId: string; // 'ru.krona.staff'
  readonly permissions: readonly string[]; // ['staff.employee.read', ...]
}

export interface RegisteredPermission {
  readonly permission: string;
  readonly moduleId: string;
}

export interface ModulePermissionRegistry {
  readonly permissions: readonly RegisteredPermission[]; // отсортированы по permission ↑
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
export const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** Permission format: lowercase segments separated by dots, ≥2 segments */
const PERMISSION_RE = /^[a-z0-9]+(?:\.[a-z0-9_]+)+$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function buildModulePermissionRegistry(
  input: unknown,
): Result<ModulePermissionRegistry, ValidationError> {
  try {
    if (!Array.isArray(input)) {
      return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
    }

    if (input.length === 0) {
      return ok(
        Object.freeze({
          permissions: Object.freeze([]),
        }),
      );
    }

    const seenModuleIds = new Set<string>();
    const seenShortNames = new Set<string>();
    const seenPermissions = new Set<string>();
    const registeredPermissions: RegisteredPermission[] = [];

    for (let i = 0; i < input.length; i++) {
      const item = input[i];

      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }

      // 1. Validate moduleId
      if (!hasOwn(item, 'moduleId')) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }
      const rawModuleId = (item as Record<string, unknown>).moduleId;
      if (typeof rawModuleId !== 'string' || !MODULE_ID_RE.test(rawModuleId)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'invalid_id' }));
      }

      // 2. Duplicate moduleId check
      if (seenModuleIds.has(rawModuleId)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'duplicate_module_id' }));
      }

      // Extract short name of moduleId (last segment of reverse-DNS)
      const lastDotIndex = rawModuleId.lastIndexOf('.');
      const shortName = rawModuleId.slice(lastDotIndex + 1);

      // 3. Duplicate shortName check (before parsing module permissions)
      if (seenShortNames.has(shortName)) {
        return err(new ValidationError({ field: 'moduleId', reason: 'duplicate_short_name' }));
      }

      // 4. Validate permissions array
      if (!hasOwn(item, 'permissions')) {
        return err(new ValidationError({ field: 'permissions', reason: 'invalid_type' }));
      }
      const rawPermissions = (item as Record<string, unknown>).permissions;
      if (!Array.isArray(rawPermissions)) {
        return err(new ValidationError({ field: 'permissions', reason: 'invalid_type' }));
      }

      // 5. Validate each permission
      for (let j = 0; j < rawPermissions.length; j++) {
        const rawPerm = rawPermissions[j];

        if (typeof rawPerm !== 'string' || !PERMISSION_RE.test(rawPerm)) {
          return err(new ValidationError({ field: 'permissions', reason: 'invalid_permission' }));
        }

        // Check namespace invariant: first segment must equal shortName
        const firstDotIndex = rawPerm.indexOf('.');
        const permFirstSegment = rawPerm.slice(0, firstDotIndex);
        if (permFirstSegment !== shortName) {
          return err(
            new ValidationError({ field: 'permissions', reason: 'permission_out_of_namespace' }),
          );
        }

        // Check duplicate permission
        if (seenPermissions.has(rawPerm)) {
          return err(new ValidationError({ reason: 'duplicate_permission' }));
        }

        seenPermissions.add(rawPerm);
        registeredPermissions.push(
          Object.freeze({
            permission: rawPerm,
            moduleId: rawModuleId,
          }),
        );
      }

      seenModuleIds.add(rawModuleId);
      seenShortNames.add(shortName);
    }

    // 6. Sort permissions ascending by permission (< / >)
    registeredPermissions.sort((a, b) => {
      if (a.permission < b.permission) return -1;
      if (a.permission > b.permission) return 1;
      return 0;
    });

    return ok(
      Object.freeze({
        permissions: Object.freeze(registeredPermissions),
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
  }
}
