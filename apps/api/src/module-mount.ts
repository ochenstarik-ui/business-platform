import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';
import { type MountedModule } from './module-route.js';

export interface ModuleMountTable {
  readonly modules: readonly MountedModule[]; // нормализованы, отсортированы по длине apiPrefix (специфичные раньше)
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function buildModuleMountTable(input: unknown): Result<ModuleMountTable, ValidationError> {
  try {
    if (!Array.isArray(input)) {
      return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
    }

    if (input.length === 0) {
      return ok(
        Object.freeze({
          modules: Object.freeze([]),
        }),
      );
    }

    const seenIds = new Set<string>();
    const seenPrefixes = new Set<string>();
    const resultModules: MountedModule[] = [];

    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
      }

      // 1. Validate id format
      if (!hasOwn(item, 'id')) {
        return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
      }
      const rawId = (item as Record<string, unknown>).id;
      if (typeof rawId !== 'string' || !MODULE_ID_RE.test(rawId)) {
        return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
      }

      // 2. Duplicate id check
      if (seenIds.has(rawId)) {
        return err(new ValidationError({ reason: 'duplicate_module_id' }));
      }

      // 3. Validate apiPrefix format & normalize
      if (!hasOwn(item, 'apiPrefix')) {
        return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
      }
      const rawPrefix = (item as Record<string, unknown>).apiPrefix;
      if (typeof rawPrefix !== 'string') {
        return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
      }
      const trimmed = rawPrefix.trim();
      if (trimmed.length === 0 || !trimmed.startsWith('/')) {
        return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
      }
      const stripped = trimmed.replace(/\/+$/, '');
      const cleanBody = stripped.replace(/^\/+/, '');
      if (cleanBody.length === 0) {
        return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_prefix' }));
      }
      const normalizedPrefix = '/' + cleanBody;

      // 4. Duplicate normalized apiPrefix check
      if (seenPrefixes.has(normalizedPrefix)) {
        return err(new ValidationError({ reason: 'duplicate_prefix' }));
      }

      // 5. Check state: ModuleState (defaults to 'installed' if omitted)
      let state: ModuleState = 'installed';
      if (hasOwn(item, 'state')) {
        const rawState = (item as Record<string, unknown>).state;
        if (
          rawState !== 'installed' &&
          rawState !== 'enabled' &&
          rawState !== 'disabled' &&
          rawState !== 'failed'
        ) {
          return err(new ValidationError(Object.freeze({ field: 'state', reason: 'invalid_state' })));
        }
        state = rawState as ModuleState;
      }

      seenIds.add(rawId);
      seenPrefixes.add(normalizedPrefix);

      resultModules.push(
        Object.freeze({
          id: rawId,
          apiPrefix: normalizedPrefix,
          state,
        }),
      );
    }

    // Sort: descending by apiPrefix.length (longer/more specific first), then by id ascending (stable, locale-independent)
    resultModules.sort((a, b) => {
      const lenDiff = b.apiPrefix.length - a.apiPrefix.length;
      if (lenDiff !== 0) {
        return lenDiff;
      }
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

    return ok(
      Object.freeze({
        modules: Object.freeze(resultModules),
      }),
    );
  } catch {
    return err(new ValidationError({ field: 'modules', reason: 'invalid_type' }));
  }
}
