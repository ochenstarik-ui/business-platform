import { type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';

export interface MountedModule {
  readonly id: string; // 'ru.krona.staff'
  readonly apiPrefix: string; // '/api/v1/staff'
  readonly state: ModuleState; // из lifecycle
}

export type ModuleRouteMatch =
  | { readonly kind: 'match'; readonly moduleId: string; readonly rest: string }
  | {
      readonly kind: 'unavailable';
      readonly moduleId: string;
      readonly statusCode: 503;
      readonly reason: string;
    }
  | { readonly kind: 'none' };

export function matchModuleRoute(
  pathname: string,
  modules: readonly MountedModule[],
): Result<ModuleRouteMatch, ValidationError> {
  void pathname;
  void modules;
  throw new Error('не реализовано');
}
