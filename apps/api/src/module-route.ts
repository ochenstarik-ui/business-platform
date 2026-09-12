import { type Result, ValidationError } from '@krona/core';

export interface MountedModule {
  readonly id: string; // 'ru.krona.staff'
  readonly apiPrefix: string; // '/api/v1/staff'
  readonly enabled: boolean; // из lifecycle (disable → 503)
}

export type ModuleRouteMatch =
  | { readonly kind: 'match'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'disabled'; readonly moduleId: string }
  | { readonly kind: 'none' };

export function matchModuleRoute(
  pathname: string,
  modules: readonly MountedModule[],
): Result<ModuleRouteMatch, ValidationError> {
  void pathname;
  void modules;
  throw new Error('не реализовано');
}
