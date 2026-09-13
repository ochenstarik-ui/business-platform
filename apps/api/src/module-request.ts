import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';

export interface ModuleRequestInput {
  readonly pathname: string;
  readonly table: ModuleMountTable;
  readonly registry: ModulePermissionRegistry;
  readonly requiredPermission?: string; // право, объявленное маршрутом модуля
  readonly grantedPermissions: readonly string[]; // права актора
}

export type ModuleDecision =
  | { readonly kind: 'dispatch'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'unavailable'; readonly moduleId: string } // lifecycle disabled → 503
  | { readonly kind: 'forbidden' } // нет права → закрываем
  | { readonly kind: 'not_found' };

export function resolveModuleRequest(_input: unknown): Result<ModuleDecision, ValidationError> {
  throw new Error('не реализовано');
}
