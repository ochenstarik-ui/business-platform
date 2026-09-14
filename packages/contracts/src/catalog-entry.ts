/**
 * Platform Block Contract — Module catalog entry projection for control-center.
 */

import { err, ok, type Result, ValidationError } from '@krona/core';
import { validateBlockManifest } from './validate-manifest.js';

export interface ModuleCatalogEntry {
  readonly moduleId: string;
  readonly name: string;
  /** Версия как объявлена; пустая строка, если не объявлена. */
  readonly version: string;
  /** Права, которые модуль запрашивает — по возрастанию. Имена видны намеренно. */
  readonly requestedPermissions: readonly string[];
  readonly entityCount: number;
  readonly emittedEventCount: number;
  readonly consumedEventCount: number;
  readonly uiSlotCount: number;
  /** true, если у модуля есть настройки (схема или путь к ней). */
  readonly configurable: boolean;
  /** Идентификаторы модулей, без которых он не работает — по возрастанию. */
  readonly requiredModuleIds: readonly string[];
}

/** Own-property only (prototype-safe). */
function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

/**
 * Deep freezes an object and all nested non-primitive properties.
 */
function deepFreeze<T extends object>(obj: T): Readonly<T> {
  const propNames = Object.getOwnPropertyNames(obj);
  for (const name of propNames) {
    const value = (obj as Record<string, unknown>)[name];
    if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
      deepFreeze(value);
    }
  }
  return Object.freeze(obj);
}

/**
 * Ascending string comparator using strict < and > (no localeCompare).
 */
function compareAscending(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Builds a ModuleCatalogEntry projection from an unknown manifest.
 *
 * Requirements:
 * 1. manifest is validated through existing validateBlockManifest. Failure -> err({field: 'manifest', reason: 'invalid_manifest'}).
 * 2. requestedPermissions: sorted ascending via </>, deduplicated, no localeCompare.
 * 3. requiredModuleIds: dependencies only (optionalDependencies excluded), sorted ascending </>, deduplicated.
 * 4. entityCount, emittedEventCount, consumedEventCount from their respective arrays (missing = 0).
 *    uiSlotCount: count of distinct slots in uiExtensions (missing = 0).
 * 5. configurable: true when settingsSchema is present (object or path string), false otherwise.
 * 6. No entity names, event names, apiPrefix or paths leak into the result.
 * 7. name and version as declared; missing version is empty string "".
 * 8. Error contains only {field, reason} without echoing manifest.
 * 9. Result is deep frozen, input is not mutated, never throws.
 */
export function buildModuleCatalogEntry(
  manifest: unknown,
): Result<ModuleCatalogEntry, ValidationError> {
  try {
    const validRes = validateBlockManifest(manifest);
    if (!validRes.ok) {
      return err(new ValidationError({ field: 'manifest', reason: 'invalid_manifest' }));
    }

    const raw = validRes.value as unknown as Record<string, unknown>;

    const moduleId = hasOwn(raw, 'id') && typeof raw.id === 'string' ? raw.id : '';
    const name = hasOwn(raw, 'name') && typeof raw.name === 'string' ? raw.name : '';
    const version = hasOwn(raw, 'version') && typeof raw.version === 'string' ? raw.version : '';

    const requestedPermissions: string[] = [];
    if (hasOwn(raw, 'permissions') && Array.isArray(raw.permissions)) {
      const seen = new Set<string>();
      for (const perm of raw.permissions) {
        if (typeof perm === 'string' && !seen.has(perm)) {
          seen.add(perm);
          requestedPermissions.push(perm);
        }
      }
      requestedPermissions.sort(compareAscending);
    }

    const requiredModuleIds: string[] = [];
    if (hasOwn(raw, 'dependencies') && Array.isArray(raw.dependencies)) {
      const seen = new Set<string>();
      for (const dep of raw.dependencies) {
        if (typeof dep === 'string' && !seen.has(dep)) {
          seen.add(dep);
          requiredModuleIds.push(dep);
        }
      }
      requiredModuleIds.sort(compareAscending);
    }

    const entityCount =
      hasOwn(raw, 'entities') && Array.isArray(raw.entities) ? raw.entities.length : 0;
    const emittedEventCount =
      hasOwn(raw, 'eventsEmitted') && Array.isArray(raw.eventsEmitted)
        ? raw.eventsEmitted.length
        : 0;
    const consumedEventCount =
      hasOwn(raw, 'eventsConsumed') && Array.isArray(raw.eventsConsumed)
        ? raw.eventsConsumed.length
        : 0;

    let uiSlotCount = 0;
    if (hasOwn(raw, 'uiExtensions') && Array.isArray(raw.uiExtensions)) {
      const distinctSlots = new Set<string>();
      for (const item of raw.uiExtensions) {
        if (
          item !== null &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          hasOwn(item, 'slot') &&
          typeof (item as Record<string, unknown>).slot === 'string'
        ) {
          distinctSlots.add((item as Record<string, unknown>).slot as string);
        }
      }
      uiSlotCount = distinctSlots.size;
    }

    const configurable =
      hasOwn(raw, 'settingsSchema') &&
      raw.settingsSchema !== undefined &&
      raw.settingsSchema !== null;

    const entry: ModuleCatalogEntry = {
      moduleId,
      name,
      version,
      requestedPermissions: Object.freeze(requestedPermissions),
      entityCount,
      emittedEventCount,
      consumedEventCount,
      uiSlotCount,
      configurable,
      requiredModuleIds: Object.freeze(requiredModuleIds),
    };

    return ok(deepFreeze(entry));
  } catch {
    return err(new ValidationError({ field: 'manifest', reason: 'invalid_manifest' }));
  }
}
