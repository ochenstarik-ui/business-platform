import { type Result, ValidationError } from '@krona/core';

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

export function buildModulePermissionRegistry(
  _input: unknown,
): Result<ModulePermissionRegistry, ValidationError> {
  throw new Error('не реализовано');
}
