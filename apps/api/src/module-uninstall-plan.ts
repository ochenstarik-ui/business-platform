import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { type ModuleEventRoutes } from './module-events.js';

export interface UninstallImpact {
  /** 'dependent_modules' | 'permissions_revoked' | 'events_orphaned' | 'routes_removed' */
  readonly kind: string;
  readonly count: number;
}

export interface ModuleUninstallPlan {
  readonly moduleId: string;
  readonly impacts: readonly UninstallImpact[];
  /** true, если ни один установленный модуль не зависит от снимаемого. */
  readonly safe: boolean;
  /** true, если модуля нет в таблице — снимать нечего. */
  readonly notInstalled: boolean;
}

export function buildModuleUninstallPlan(
  moduleId: unknown,
  table: ModuleMountTable,
  registry: ModulePermissionRegistry,
  eventRoutes: ModuleEventRoutes,
  manifests: readonly unknown[],
): Result<ModuleUninstallPlan, ValidationError> {
  void moduleId;
  void table;
  void registry;
  void eventRoutes;
  void manifests;
  throw new Error('не реализовано');
}
