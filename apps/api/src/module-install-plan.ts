import { type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { MODULE_ID_RE, type ModulePermissionRegistry } from './module-permissions.js';

export interface InstallConflict {
  /** 'duplicate_module_id' | 'duplicate_short_name' | 'api_prefix_conflict' | 'permission_taken' */
  readonly kind: string;
  /** Сколько сущностей затронуто — без имён. */
  readonly count: number;
}

export interface ModuleInstallPlan {
  readonly moduleId: string;
  /** Префикс, под которым смонтируются маршруты; '' если модуль его не объявляет. */
  readonly apiPrefix: string;
  readonly permissionCount: number;
  readonly emittedEventCount: number;
  readonly conflicts: readonly InstallConflict[];
  /** true, если конфликтов нет и установка возможна. */
  readonly installable: boolean;
}

export function buildModuleInstallPlan(
  _manifest: unknown,
  _table: ModuleMountTable,
  _registry: ModulePermissionRegistry,
): Result<ModuleInstallPlan, ValidationError> {
  void MODULE_ID_RE;
  throw new Error('не реализовано');
}
