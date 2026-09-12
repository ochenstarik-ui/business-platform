import { err, ok, type Result, ValidationError } from '@krona/core';

export interface MountedModule {
  readonly id: string; // 'ru.krona.staff'
  readonly apiPrefix: string; // '/api/v1/staff'
  readonly enabled: boolean; // из lifecycle (disable → 503)
}

export type ModuleRouteMatch =
  | { readonly kind: 'match'; readonly moduleId: string; readonly rest: string }
  | { readonly kind: 'disabled'; readonly moduleId: string }
  | { readonly kind: 'none' };

function cleanPrefix(raw: string): string {
  if (typeof raw !== 'string') {
    return '';
  }
  let p = raw.trim();
  if (!p.startsWith('/')) {
    p = '/' + p;
  }
  p = p.replace(/\/+$/, '');
  if (p === '') {
    p = '/';
  }
  return p;
}

function matchPrefix(
  path: string,
  prefix: string,
): { readonly matched: boolean; readonly rest: string } {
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
      return err(new ValidationError({ field: 'path', reason: 'invalid_path' }));
    }

    if (!Array.isArray(modules)) {
      return ok({ kind: 'none' });
    }

    // Check for duplicate apiPrefix among modules
    const seenRawPrefixes = new Set<string>();
    const seenCleanPrefixes = new Set<string>();

    for (const mod of modules) {
      if (!mod || typeof mod.apiPrefix !== 'string') {
        continue;
      }
      const clean = cleanPrefix(mod.apiPrefix);
      if (seenRawPrefixes.has(mod.apiPrefix) || seenCleanPrefixes.has(clean)) {
        return err(new ValidationError({ reason: 'duplicate_prefix' }));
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
      return ok({ kind: 'none' });
    }

    if (!bestMatch.module.enabled) {
      return ok({ kind: 'disabled', moduleId: bestMatch.module.id });
    }

    return ok({
      kind: 'match',
      moduleId: bestMatch.module.id,
      rest: bestMatch.rest,
    });
  } catch {
    return err(new ValidationError({ field: 'path', reason: 'invalid_path' }));
  }
}
