import { err, ok, type Result, ValidationError } from '@krona/core';
import { validateBlockManifest } from '@krona/contracts';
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

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function cleanPrefix(p: string): string {
  let trimmed = p.trim();
  if (trimmed === '') {
    return '';
  }
  if (!trimmed.startsWith('/')) {
    trimmed = '/' + trimmed;
  }
  if (trimmed === '/') {
    return '/';
  }
  return trimmed.replace(/\/+$/, '');
}

function isPrefixConflict(p1: string, p2: string): boolean {
  const norm1 = cleanPrefix(p1);
  const norm2 = cleanPrefix(p2);
  if (norm1 === '' || norm2 === '') {
    return false;
  }
  if (norm1 === norm2) {
    return true;
  }
  if (norm1 === '/' || norm2 === '/') {
    return true;
  }
  if (norm1.startsWith(norm2 + '/')) {
    return true;
  }
  if (norm2.startsWith(norm1 + '/')) {
    return true;
  }
  return false;
}

export function buildModuleInstallPlan(
  manifest: unknown,
  table: ModuleMountTable,
  registry: ModulePermissionRegistry,
): Result<ModuleInstallPlan, ValidationError> {
  let stage: 'manifest' | 'table' | 'registry' = 'manifest';
  try {
    // 1. manifest validation
    const manifestResult = validateBlockManifest(manifest);
    if (!manifestResult.ok) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'manifest',
            reason: 'invalid_manifest',
          }),
        ),
      );
    }
    const validManifest = manifestResult.value;

    // 2. table validation
    stage = 'table';
    if (typeof table !== 'object' || table === null || Array.isArray(table)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'table',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const tableRecord = table as unknown as Record<string, unknown>;
    if (!hasOwn(tableRecord, 'modules') || !Array.isArray(tableRecord.modules)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'table',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const tableModules = tableRecord.modules as unknown[];
    for (let i = 0; i < tableModules.length; i++) {
      const m = tableModules[i];
      if (typeof m !== 'object' || m === null || Array.isArray(m)) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'table',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      const mRecord = m as Record<string, unknown>;
      const hasModuleId =
        hasOwn(mRecord, 'moduleId') &&
        typeof mRecord.moduleId === 'string' &&
        mRecord.moduleId.length > 0;
      const hasId =
        hasOwn(mRecord, 'id') && typeof mRecord.id === 'string' && mRecord.id.length > 0;
      if (!hasModuleId && !hasId) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'table',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      const rawId = hasId ? (mRecord.id as string) : (mRecord.moduleId as string);
      if (!MODULE_ID_RE.test(rawId)) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'table',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      if (!hasOwn(mRecord, 'apiPrefix') || typeof mRecord.apiPrefix !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'table',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      if (hasOwn(mRecord, 'state')) {
        const rawState = mRecord.state;
        if (
          typeof rawState !== 'string' ||
          (rawState !== 'installed' &&
            rawState !== 'enabled' &&
            rawState !== 'disabled' &&
            rawState !== 'failed')
        ) {
          return err(
            new ValidationError(
              Object.freeze({
                field: 'table',
                reason: 'invalid_type',
              }),
            ),
          );
        }
      }
    }

    // 3. registry validation
    stage = 'registry';
    if (typeof registry !== 'object' || registry === null || Array.isArray(registry)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'registry',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const registryRecord = registry as unknown as Record<string, unknown>;
    if (!hasOwn(registryRecord, 'permissions') || !Array.isArray(registryRecord.permissions)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'registry',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const registryPermissions = registryRecord.permissions as unknown[];
    for (let i = 0; i < registryPermissions.length; i++) {
      const p = registryPermissions[i];
      if (typeof p !== 'object' || p === null || Array.isArray(p)) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'registry',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      const pRecord = p as Record<string, unknown>;
      if (!hasOwn(pRecord, 'permission') || typeof pRecord.permission !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'registry',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      if (!hasOwn(pRecord, 'moduleId') || typeof pRecord.moduleId !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'registry',
              reason: 'invalid_type',
            }),
          ),
        );
      }
    }

    // Computed plan properties
    const moduleId = validManifest.id;
    const apiPrefix =
      typeof validManifest.apiPrefix === 'string' ? cleanPrefix(validManifest.apiPrefix) : '';
    const permissionCount = Array.isArray(validManifest.permissions)
      ? validManifest.permissions.length
      : 0;
    const emittedEventCount = Array.isArray(validManifest.eventsEmitted)
      ? validManifest.eventsEmitted.length
      : 0;

    const conflicts: InstallConflict[] = [];

    // Conflict 1: duplicate_module_id
    let duplicateModuleIdCount = 0;
    for (let i = 0; i < tableModules.length; i++) {
      const mRecord = tableModules[i] as Record<string, unknown>;
      const mId =
        hasOwn(mRecord, 'id') && typeof mRecord.id === 'string'
          ? mRecord.id
          : (mRecord.moduleId as string);
      if (mId === moduleId) {
        duplicateModuleIdCount++;
      }
    }
    if (duplicateModuleIdCount > 0) {
      conflicts.push({
        kind: 'duplicate_module_id',
        count: duplicateModuleIdCount,
      });
    }

    // Conflict 2: duplicate_short_name
    const manifestLastDot = moduleId.lastIndexOf('.');
    const manifestShortName = moduleId.slice(manifestLastDot + 1);
    let duplicateShortNameCount = 0;
    for (let i = 0; i < tableModules.length; i++) {
      const mRecord = tableModules[i] as Record<string, unknown>;
      const mId =
        hasOwn(mRecord, 'id') && typeof mRecord.id === 'string'
          ? mRecord.id
          : (mRecord.moduleId as string);
      if (mId !== moduleId) {
        const lastDot = mId.lastIndexOf('.');
        const shortName = mId.slice(lastDot + 1);
        if (shortName === manifestShortName) {
          duplicateShortNameCount++;
        }
      }
    }
    if (duplicateShortNameCount > 0) {
      conflicts.push({
        kind: 'duplicate_short_name',
        count: duplicateShortNameCount,
      });
    }

    // Conflict 3: api_prefix_conflict
    if (apiPrefix !== '') {
      let prefixConflictCount = 0;
      for (let i = 0; i < tableModules.length; i++) {
        const mRecord = tableModules[i] as Record<string, unknown>;
        const mPrefix = mRecord.apiPrefix as string;
        if (mPrefix !== '' && isPrefixConflict(apiPrefix, mPrefix)) {
          prefixConflictCount++;
        }
      }
      if (prefixConflictCount > 0) {
        conflicts.push({
          kind: 'api_prefix_conflict',
          count: prefixConflictCount,
        });
      }
    }

    // Conflict 4: permission_taken
    const manifestPermissions = new Set(
      Array.isArray(validManifest.permissions) ? validManifest.permissions : [],
    );
    const takenPermissions = new Set<string>();
    for (let i = 0; i < registryPermissions.length; i++) {
      const pRecord = registryPermissions[i] as Record<string, unknown>;
      const perm = pRecord.permission as string;
      const permModuleId = pRecord.moduleId as string;
      if (manifestPermissions.has(perm) && permModuleId !== moduleId) {
        takenPermissions.add(perm);
      }
    }
    if (takenPermissions.size > 0) {
      conflicts.push({
        kind: 'permission_taken',
        count: takenPermissions.size,
      });
    }

    // Sort conflicts ascending by kind (< / >)
    conflicts.sort((a, b) => {
      if (a.kind < b.kind) return -1;
      if (a.kind > b.kind) return 1;
      return 0;
    });

    const installable = conflicts.length === 0;

    return ok(
      Object.freeze({
        moduleId,
        apiPrefix,
        permissionCount,
        emittedEventCount,
        conflicts: Object.freeze(
          conflicts.map((c) =>
            Object.freeze({
              kind: c.kind,
              count: c.count,
            }),
          ),
        ),
        installable,
      }),
    );
  } catch {
    if (stage === 'manifest') {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'manifest',
            reason: 'invalid_manifest',
          }),
        ),
      );
    }
    return err(
      new ValidationError(
        Object.freeze({
          field: stage,
          reason: 'invalid_type',
        }),
      ),
    );
  }
}
