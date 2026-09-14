import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleMountTable } from './module-mount.js';
import { type ModulePermissionRegistry } from './module-permissions.js';
import { type ModuleEventRoutes } from './module-events.js';
import { type ModuleState } from './module-lifecycle.js';
import { type UiExtensionIndex } from './ui-extensions.js';

export interface ModuleSnapshotEntry {
  readonly moduleId: string;
  readonly apiPrefix: string;
  readonly enabled: boolean;
  readonly permissionCount: number;
  readonly emittedEventCount: number;
  readonly uiSlotCount: number;
}

export interface ModuleSnapshot {
  readonly modules: readonly ModuleSnapshotEntry[]; // по возрастанию moduleId
  readonly totalModules: number;
  readonly enabledModules: number;
  readonly danglingConsumedCount: number;           // события без издателя
}

export interface ModuleSnapshotInput {
  readonly table: ModuleMountTable;
  readonly registry: ModulePermissionRegistry;
  readonly eventRoutes: ModuleEventRoutes;
  readonly uiExtensions: UiExtensionIndex;
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isValidModuleState(state: unknown): state is ModuleState {
  return (
    typeof state === 'string' &&
    (state === 'installed' || state === 'enabled' || state === 'disabled' || state === 'failed')
  );
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function buildModuleSnapshot(input: unknown): Result<ModuleSnapshot, ValidationError> {
  try {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) {
      return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
    }

    const inputRecord = input as Record<string, unknown>;

    // 1. table validation
    if (!hasOwn(inputRecord, 'table')) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }
    const table = inputRecord.table;
    if (typeof table !== 'object' || table === null || Array.isArray(table)) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }
    const tableRecord = table as Record<string, unknown>;
    if (!hasOwn(tableRecord, 'modules') || !Array.isArray(tableRecord.modules)) {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }
    const tableModules = tableRecord.modules as unknown[];
    for (let i = 0; i < tableModules.length; i++) {
      const m = tableModules[i];
      if (typeof m !== 'object' || m === null || Array.isArray(m)) {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }
      const mRecord = m as Record<string, unknown>;
      const hasModuleId = hasOwn(mRecord, 'moduleId') && typeof mRecord.moduleId === 'string';
      const hasId = hasOwn(mRecord, 'id') && typeof mRecord.id === 'string';
      if (!hasModuleId && !hasId) {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }
      if (!hasOwn(mRecord, 'apiPrefix') || typeof mRecord.apiPrefix !== 'string') {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }

      const hasState = hasOwn(mRecord, 'state');
      const hasEnabled = hasOwn(mRecord, 'enabled');
      if (!hasState && !hasEnabled) {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }
      if (hasState && !isValidModuleState(mRecord.state)) {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }
      if (hasEnabled && typeof mRecord.enabled !== 'boolean') {
        return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
      }
    }

    // 2. registry validation
    if (!hasOwn(inputRecord, 'registry')) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }
    const registry = inputRecord.registry;
    if (typeof registry !== 'object' || registry === null || Array.isArray(registry)) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }
    const registryRecord = registry as Record<string, unknown>;
    if (!hasOwn(registryRecord, 'permissions') || !Array.isArray(registryRecord.permissions)) {
      return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
    }
    const registryPermissions = registryRecord.permissions as unknown[];
    for (let i = 0; i < registryPermissions.length; i++) {
      const p = registryPermissions[i];
      if (typeof p !== 'object' || p === null || Array.isArray(p)) {
        return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
      }
      const pRecord = p as Record<string, unknown>;
      if (!hasOwn(pRecord, 'permission') || typeof pRecord.permission !== 'string') {
        return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
      }
      if (!hasOwn(pRecord, 'moduleId') || typeof pRecord.moduleId !== 'string') {
        return err(new ValidationError({ field: 'registry', reason: 'invalid_type' }));
      }
    }

    // 3. eventRoutes validation
    if (!hasOwn(inputRecord, 'eventRoutes')) {
      return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
    }
    const eventRoutes = inputRecord.eventRoutes;
    if (typeof eventRoutes !== 'object' || eventRoutes === null || Array.isArray(eventRoutes)) {
      return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
    }
    const eventRoutesRecord = eventRoutes as Record<string, unknown>;
    if (!hasOwn(eventRoutesRecord, 'routes') || !Array.isArray(eventRoutesRecord.routes)) {
      return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
    }
    if (!hasOwn(eventRoutesRecord, 'danglingConsumed') || !Array.isArray(eventRoutesRecord.danglingConsumed)) {
      return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
    }
    const eventRoutesRoutes = eventRoutesRecord.routes as unknown[];
    for (let i = 0; i < eventRoutesRoutes.length; i++) {
      const r = eventRoutesRoutes[i];
      if (typeof r !== 'object' || r === null || Array.isArray(r)) {
        return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
      }
      const rRecord = r as Record<string, unknown>;
      if (!hasOwn(rRecord, 'event') || typeof rRecord.event !== 'string') {
        return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
      }
      if (!hasOwn(rRecord, 'emittedBy') || typeof rRecord.emittedBy !== 'string') {
        return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
      }
      if (!hasOwn(rRecord, 'consumedBy') || !Array.isArray(rRecord.consumedBy)) {
        return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
      }
      const consumedBy = rRecord.consumedBy as unknown[];
      for (let j = 0; j < consumedBy.length; j++) {
        if (typeof consumedBy[j] !== 'string') {
          return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
        }
      }
    }
    const danglingConsumed = eventRoutesRecord.danglingConsumed as unknown[];
    for (let i = 0; i < danglingConsumed.length; i++) {
      if (typeof danglingConsumed[i] !== 'string') {
        return err(new ValidationError({ field: 'eventRoutes', reason: 'invalid_type' }));
      }
    }

    // 4. uiExtensions validation
    if (!hasOwn(inputRecord, 'uiExtensions')) {
      return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
    }
    const uiExtensions = inputRecord.uiExtensions;
    if (typeof uiExtensions !== 'object' || uiExtensions === null || Array.isArray(uiExtensions)) {
      return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
    }
    const uiExtensionsRecord = uiExtensions as Record<string, unknown>;
    if (!hasOwn(uiExtensionsRecord, 'slots') || !Array.isArray(uiExtensionsRecord.slots)) {
      return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
    }
    const uiSlots = uiExtensionsRecord.slots as unknown[];
    for (let i = 0; i < uiSlots.length; i++) {
      const s = uiSlots[i];
      if (typeof s !== 'object' || s === null || Array.isArray(s)) {
        return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
      }
      const sRecord = s as Record<string, unknown>;
      if (!hasOwn(sRecord, 'slot') || typeof sRecord.slot !== 'string') {
        return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
      }
      if (!hasOwn(sRecord, 'contributions') || !Array.isArray(sRecord.contributions)) {
        return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
      }
      const contributions = sRecord.contributions as unknown[];
      for (let j = 0; j < contributions.length; j++) {
        const c = contributions[j];
        if (typeof c !== 'object' || c === null || Array.isArray(c)) {
          return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
        }
        const cRecord = c as Record<string, unknown>;
        if (!hasOwn(cRecord, 'moduleId') || typeof cRecord.moduleId !== 'string') {
          return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
        }
        if (!hasOwn(cRecord, 'component') || typeof cRecord.component !== 'string') {
          return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
        }
      }
    }

    // Precompute counts
    const permissionCounts = new Map<string, number>();
    for (let i = 0; i < registryPermissions.length; i++) {
      const p = registryPermissions[i] as Record<string, unknown>;
      const mid = p.moduleId as string;
      const count = permissionCounts.get(mid) ?? 0;
      permissionCounts.set(mid, count + 1);
    }

    const emittedCounts = new Map<string, number>();
    for (let i = 0; i < eventRoutesRoutes.length; i++) {
      const r = eventRoutesRoutes[i] as Record<string, unknown>;
      const mid = r.emittedBy as string;
      const count = emittedCounts.get(mid) ?? 0;
      emittedCounts.set(mid, count + 1);
    }

    const uiSlotCounts = new Map<string, number>();
    for (let i = 0; i < uiSlots.length; i++) {
      const s = uiSlots[i] as Record<string, unknown>;
      const contributions = s.contributions as Record<string, unknown>[];
      const slotModuleIds = new Set<string>();
      for (let j = 0; j < contributions.length; j++) {
        const c = contributions[j];
        if (c) {
          slotModuleIds.add(c.moduleId as string);
        }
      }
      for (const mid of slotModuleIds) {
        const count = uiSlotCounts.get(mid) ?? 0;
        uiSlotCounts.set(mid, count + 1);
      }
    }

    // Build entries from table.modules
    const entries: ModuleSnapshotEntry[] = [];
    for (let i = 0; i < tableModules.length; i++) {
      const m = tableModules[i] as Record<string, unknown>;
      const moduleId = (hasOwn(m, 'moduleId') && typeof m.moduleId === 'string'
        ? m.moduleId
        : m.id) as string;
      const apiPrefix = m.apiPrefix as string;
      let enabled = false;
      if (hasOwn(m, 'state') && isValidModuleState(m.state)) {
        enabled = m.state !== 'disabled' && m.state !== 'failed';
      } else if (hasOwn(m, 'enabled') && typeof m.enabled === 'boolean') {
        enabled = m.enabled;
      }

      const permissionCount = permissionCounts.get(moduleId) ?? 0;
      const emittedEventCount = emittedCounts.get(moduleId) ?? 0;
      const uiSlotCount = uiSlotCounts.get(moduleId) ?? 0;

      entries.push(
        Object.freeze({
          moduleId,
          apiPrefix,
          enabled,
          permissionCount,
          emittedEventCount,
          uiSlotCount,
        }),
      );
    }

    // Sort entries ascending by moduleId using safe </>, NOT localeCompare
    entries.sort((a, b) => compareAsc(a.moduleId, b.moduleId));

    let enabledModules = 0;
    for (const entry of entries) {
      if (entry.enabled) {
        enabledModules += 1;
      }
    }

    const totalModules = entries.length;
    const danglingConsumedCount = danglingConsumed.length;

    return ok(
      Object.freeze({
        modules: Object.freeze(entries),
        totalModules,
        enabledModules,
        danglingConsumedCount,
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
  }
}
