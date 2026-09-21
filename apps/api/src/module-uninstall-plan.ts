/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Построение плана безопасного удаления модуля с анализом зависимостей и последствий.
 * Задача плана: С-6 / С-7 / Раздел 5 (Удаление модулей и целостность графа зависимостей).
 */
import { err, ok, type Result, ValidationError } from '@krona/core';
import { type BlockManifest, validateBlockManifest } from '@krona/contracts';
import { type ModuleMountTable } from './module-mount.js';
import { MODULE_ID_RE, type ModulePermissionRegistry } from './module-permissions.js';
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

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function buildModuleUninstallPlan(
  moduleId: unknown,
  table: ModuleMountTable,
  registry: ModulePermissionRegistry,
  eventRoutes: ModuleEventRoutes,
  manifests: readonly unknown[],
): Result<ModuleUninstallPlan, ValidationError> {
  let stage: 'moduleId' | 'table' | 'registry' | 'eventRoutes' | 'manifests' = 'moduleId';
  try {
    // 1. Validate moduleId
    if (typeof moduleId !== 'string' || !MODULE_ID_RE.test(moduleId)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'moduleId',
            reason: 'invalid_id',
          }),
        ),
      );
    }

    // 2. Validate table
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

    // 3. Validate registry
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

    // 4. Validate eventRoutes
    stage = 'eventRoutes';
    if (typeof eventRoutes !== 'object' || eventRoutes === null || Array.isArray(eventRoutes)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'eventRoutes',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const eventRoutesRecord = eventRoutes as unknown as Record<string, unknown>;
    if (!hasOwn(eventRoutesRecord, 'routes') || !Array.isArray(eventRoutesRecord.routes)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'eventRoutes',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    if (
      !hasOwn(eventRoutesRecord, 'danglingConsumed') ||
      !Array.isArray(eventRoutesRecord.danglingConsumed)
    ) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'eventRoutes',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const eventRoutesRoutes = eventRoutesRecord.routes as unknown[];
    for (let i = 0; i < eventRoutesRoutes.length; i++) {
      const r = eventRoutesRoutes[i];
      if (typeof r !== 'object' || r === null || Array.isArray(r)) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'eventRoutes',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      const rRecord = r as Record<string, unknown>;
      if (!hasOwn(rRecord, 'event') || typeof rRecord.event !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'eventRoutes',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      if (!hasOwn(rRecord, 'emittedBy') || typeof rRecord.emittedBy !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'eventRoutes',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      if (!hasOwn(rRecord, 'consumedBy') || !Array.isArray(rRecord.consumedBy)) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'eventRoutes',
              reason: 'invalid_type',
            }),
          ),
        );
      }
      const consumedBy = rRecord.consumedBy as unknown[];
      for (let j = 0; j < consumedBy.length; j++) {
        if (typeof consumedBy[j] !== 'string') {
          return err(
            new ValidationError(
              Object.freeze({
                field: 'eventRoutes',
                reason: 'invalid_type',
              }),
            ),
          );
        }
      }
    }
    const danglingConsumed = eventRoutesRecord.danglingConsumed as unknown[];
    for (let j = 0; j < danglingConsumed.length; j++) {
      if (typeof danglingConsumed[j] !== 'string') {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'eventRoutes',
              reason: 'invalid_type',
            }),
          ),
        );
      }
    }

    // 5. Validate manifests
    stage = 'manifests';
    if (!Array.isArray(manifests)) {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'manifests',
            reason: 'invalid_type',
          }),
        ),
      );
    }
    const validManifests: BlockManifest[] = [];
    for (const item of manifests) {
      const manifestResult = validateBlockManifest(item);
      if (!manifestResult.ok) {
        return err(
          new ValidationError(
            Object.freeze({
              field: 'manifests',
              reason: 'invalid_manifest',
            }),
          ),
        );
      }
      validManifests.push(manifestResult.value);
    }

    // 6. Check if module is installed in table
    let isInstalled = false;
    for (const m of tableModules) {
      const mRecord = m as Record<string, unknown>;
      const mId =
        hasOwn(mRecord, 'id') && typeof mRecord.id === 'string'
          ? mRecord.id
          : (mRecord.moduleId as string);
      if (mId === moduleId) {
        isInstalled = true;
        break;
      }
    }

    if (!isInstalled) {
      return ok(
        Object.freeze({
          moduleId,
          impacts: Object.freeze([]),
          safe: true,
          notInstalled: true,
        }),
      );
    }

    // 7. Compute impacts
    // Impact 1: dependent_modules (count of installed modules listing moduleId in hard dependencies)
    const dependentModules = new Set<string>();
    for (const m of validManifests) {
      if (m.id !== moduleId && Array.isArray(m.dependencies)) {
        if (m.dependencies.includes(moduleId)) {
          dependentModules.add(m.id);
        }
      }
    }
    const dependentModulesCount = dependentModules.size;

    // Impact 2: permissions_revoked (count of registered permissions belonging to moduleId)
    let permissionsRevokedCount = 0;
    for (const p of registryPermissions) {
      const pRecord = p as Record<string, unknown>;
      if (pRecord.moduleId === moduleId) {
        permissionsRevokedCount++;
      }
    }

    // Impact 3: events_orphaned (count of events emitted by moduleId that have at least one consumer remaining)
    const orphanedEvents = new Set<string>();
    for (const r of eventRoutesRoutes) {
      const rRecord = r as Record<string, unknown>;
      if (rRecord.emittedBy === moduleId) {
        const consumedBy = rRecord.consumedBy as readonly string[];
        const hasConsumers = consumedBy.some((c) => c !== moduleId);
        if (hasConsumers) {
          orphanedEvents.add(rRecord.event as string);
        }
      }
    }
    const eventsOrphanedCount = orphanedEvents.size;

    // Impact 4: routes_removed (routes mounted for moduleId)
    let routesRemovedCount = 0;
    for (const m of tableModules) {
      const mRecord = m as Record<string, unknown>;
      const mId =
        hasOwn(mRecord, 'id') && typeof mRecord.id === 'string'
          ? mRecord.id
          : (mRecord.moduleId as string);
      if (mId === moduleId) {
        if (hasOwn(mRecord, 'routes') && Array.isArray(mRecord.routes) && mRecord.routes.length > 0) {
          routesRemovedCount += mRecord.routes.length;
        } else {
          routesRemovedCount += 1;
        }
      }
    }
    for (const m of validManifests) {
      if (m.id === moduleId && Array.isArray(m.routes) && m.routes.length > 0) {
        routesRemovedCount = Math.max(routesRemovedCount, m.routes.length);
      }
    }

    const impacts: UninstallImpact[] = [];
    if (dependentModulesCount > 0) {
      impacts.push({ kind: 'dependent_modules', count: dependentModulesCount });
    }
    if (permissionsRevokedCount > 0) {
      impacts.push({ kind: 'permissions_revoked', count: permissionsRevokedCount });
    }
    if (eventsOrphanedCount > 0) {
      impacts.push({ kind: 'events_orphaned', count: eventsOrphanedCount });
    }
    if (routesRemovedCount > 0) {
      impacts.push({ kind: 'routes_removed', count: routesRemovedCount });
    }

    // Sort ascending by kind (< / >), localeCompare is forbidden
    impacts.sort((a, b) => {
      if (a.kind < b.kind) return -1;
      if (a.kind > b.kind) return 1;
      return 0;
    });

    const safe = dependentModulesCount === 0;

    return ok(
      Object.freeze({
        moduleId,
        impacts: Object.freeze(
          impacts.map((imp) =>
            Object.freeze({
              kind: imp.kind,
              count: imp.count,
            }),
          ),
        ),
        safe,
        notInstalled: false,
      }),
    );
  } catch {
    if (stage === 'moduleId') {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'moduleId',
            reason: 'invalid_id',
          }),
        ),
      );
    }
    if (stage === 'manifests') {
      return err(
        new ValidationError(
          Object.freeze({
            field: 'manifests',
            reason: 'invalid_type',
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
