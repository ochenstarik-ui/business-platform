import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';
import { resolveModuleAvailability } from './module-availability.js';
import { cleanPrefix } from './module-prefix.js';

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

function matchPrefix(
  path: string,
  prefix: string,
): { readonly matched: boolean; readonly rest: string } {
  if (prefix === '' || !prefix.startsWith('/')) {
    return { matched: false, rest: '' };
  }

  if (prefix === '/') {
    if (path === '/') {
      return { matched: true, rest: '' };
    }
    return { matched: true, rest: path };
  }

  if (path === prefix) {
    return { matched: true, rest: '' };
  }

  if (path.startsWith(prefix + '/')) {
    return { matched: true, rest: path.slice(prefix.length) };
  }

  return { matched: false, rest: '' };
}

export function matchModuleRoute(
  pathname: string,
  modules: readonly MountedModule[],
): Result<ModuleRouteMatch, ValidationError> {
  try {
    if (typeof pathname !== 'string' || pathname.trim().length === 0) {
      return err(new ValidationError(Object.freeze({ field: 'path', reason: 'invalid_path' })));
    }

    if (!Array.isArray(modules)) {
      return ok(Object.freeze({ kind: 'none' }));
    }

    // Check for duplicate apiPrefix among modules
    const seenRawPrefixes = new Set<string>();
    const seenCleanPrefixes = new Set<string>();

    for (const mod of modules) {
      if (!mod || typeof mod.apiPrefix !== 'string') {
        continue;
      }
      const clean = cleanPrefix(mod.apiPrefix);
      if (clean === '') {
        continue;
      }
      if (seenRawPrefixes.has(mod.apiPrefix) || seenCleanPrefixes.has(clean)) {
        return err(new ValidationError(Object.freeze({ reason: 'duplicate_prefix' })));
      }
      seenRawPrefixes.add(mod.apiPrefix);
      seenCleanPrefixes.add(clean);
    }

    const path = pathname.trim();

    let bestMatch:
      | {
          readonly module: MountedModule;
          readonly rest: string;
          readonly prefixLength: number;
        }
      | undefined;

    for (const mod of modules) {
      if (!mod || typeof mod.apiPrefix !== 'string') {
        continue;
      }
      const prefix = cleanPrefix(mod.apiPrefix);
      if (prefix === '') {
        continue;
      }
      const match = matchPrefix(path, prefix);
      if (match.matched) {
        const prefixLength = prefix.length;
        if (bestMatch === undefined || prefixLength > bestMatch.prefixLength) {
          bestMatch = {
            module: mod,
            rest: match.rest,
            prefixLength,
          };
        }
      }
    }

    if (bestMatch === undefined) {
      return ok(Object.freeze({ kind: 'none' }));
    }

    const availabilityResult = resolveModuleAvailability(bestMatch.module.state);
    if (!availabilityResult.ok) {
      return availabilityResult;
    }

    const availability = availabilityResult.value;
    if (availability.kind === 'serve') {
      return ok(
        Object.freeze({
          kind: 'match',
          moduleId: bestMatch.module.id,
          rest: bestMatch.rest,
        }),
      );
    }

    if (availability.kind === 'unavailable') {
      return ok(
        Object.freeze({
          kind: 'unavailable',
          moduleId: bestMatch.module.id,
          statusCode: availability.statusCode,
          reason: availability.reason,
        }),
      );
    }

    // availability.kind === 'hidden' (installed state)
    return ok(Object.freeze({ kind: 'none' }));
  } catch {
    return err(new ValidationError(Object.freeze({ field: 'path', reason: 'invalid_path' })));
  }
}
