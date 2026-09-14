import { err, ok, type Result, ValidationError } from '@krona/core';
import {
  type BlockManifest,
  resolveModuleLoadOrder,
  validateBlockManifest,
} from '@krona/contracts';
import { buildModuleEventRoutes, type ModuleEventRoutes } from './module-events.js';
import { type ModuleHttpOutcome, toModuleHttpResponse } from './module-http.js';
import { buildModuleMountTable } from './module-mount.js';
import { buildModulePermissionRegistry, type ModulePermissionRegistry } from './module-permissions.js';
import { resolveModuleRequest } from './module-request.js';
import { type MountedModule } from './module-route.js';

export interface ModuleHost {
  /** id модулей в корректном порядке загрузки */
  readonly moduleIds: readonly string[];
  /** Реестр прав модулей (опционально) */
  readonly registry?: ModulePermissionRegistry;
  /** решение по входящему запросу, уже в виде HTTP-исхода */
  readonly handle: (
    pathname: string,
    requiredPermission: string | undefined,
    grantedPermissions: readonly string[],
  ) => Result<ModuleHttpOutcome, ValidationError>;
  /** требуемое право для пути по таблице монтирования и реестру прав хоста */
  readonly requiredPermissionFor: (pathname: string) => string | undefined;

  /** НОВОЕ: маршруты событий, посчитанные один раз при создании host'а */
  readonly eventRoutes: ModuleEventRoutes;
  /** НОВОЕ: кто слушает данное событие (пустой массив, если никто или событие неизвестно) */
  readonly subscribersOf: (event: string) => readonly string[];
}

const EMPTY_SUBSCRIBERS: readonly string[] = Object.freeze([]);

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function cleanPathPrefix(raw: string): string {
  if (typeof raw !== 'string') return '';
  let p = raw.trim();
  if (!p.startsWith('/')) p = '/' + p;
  p = p.replace(/\/+$/, '');
  return p === '' ? '/' : p;
}

function pathMatchesPrefix(path: string, prefix: string): boolean {
  if (prefix === '/') return true;
  if (path === prefix) return true;
  if (path.startsWith(prefix + '/')) return true;
  return false;
}

function findMountedModule(
  pathname: string,
  modules: readonly MountedModule[],
): MountedModule | undefined {
  if (typeof pathname !== 'string' || pathname.trim().length === 0) {
    return undefined;
  }
  const clean = pathname.trim();
  const normalized =
    clean === '/api/v1' ? '/' : clean.startsWith('/api/v1/') ? clean.slice(7) : clean;
  const withV1 = normalized === '/' ? '/api/v1' : `/api/v1${normalized}`;

  for (const mod of modules) {
    if (!mod || typeof mod.apiPrefix !== 'string') continue;
    const prefix = cleanPathPrefix(mod.apiPrefix);
    if (
      pathMatchesPrefix(clean, prefix) ||
      pathMatchesPrefix(normalized, prefix) ||
      pathMatchesPrefix(withV1, prefix)
    ) {
      return mod;
    }
  }
  return undefined;
}

export function createModuleHost(manifests: unknown): Result<ModuleHost, ValidationError> {
  try {
    // 1. manifests не массив → err(field:'manifests', reason:'invalid_type')
    if (!Array.isArray(manifests)) {
      return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
    }

    // 2. Каждый элемент прогнать через validateBlockManifest
    const validatedManifests: BlockManifest[] = [];
    for (const manifest of manifests) {
      const manifestResult = validateBlockManifest(manifest);
      if (!manifestResult.ok) {
        return manifestResult;
      }
      validatedManifests.push(manifestResult.value);
    }

    // 3. Порядок загрузки — через resolveModuleLoadOrder по уже проверенным манифестам
    const orderResult = resolveModuleLoadOrder(validatedManifests);
    if (!orderResult.ok) {
      return orderResult;
    }
    const moduleIds = Object.freeze([...orderResult.value]);

    // 4. Построить таблицу монтирования через buildModuleMountTable
    const mountItems: Array<Record<string, unknown>> = [];
    for (const manifest of validatedManifests) {
      const m = manifest as unknown as Record<string, unknown>;
      const item: Record<string, unknown> = {
        id: manifest.id,
      };
      if (hasOwn(m, 'apiPrefix')) {
        item.apiPrefix = m.apiPrefix;
      }
      if (hasOwn(m, 'state') && m.state !== undefined) {
        item.state = m.state;
      } else {
        item.state = 'installed';
      }
      mountItems.push(item);
    }
    const mountResult = buildModuleMountTable(mountItems);
    if (!mountResult.ok) {
      return mountResult;
    }
    const mountTable = mountResult.value;

    // 5. Построить реестр прав через buildModulePermissionRegistry
    const permissionItems: Array<Record<string, unknown>> = [];
    for (const manifest of validatedManifests) {
      const m = manifest as unknown as Record<string, unknown>;
      permissionItems.push({
        moduleId: manifest.id,
        permissions: hasOwn(m, 'permissions') && Array.isArray(m.permissions) ? m.permissions : [],
      });
    }
    const registryResult = buildModulePermissionRegistry(permissionItems);
    if (!registryResult.ok) {
      return registryResult;
    }
    const registry = registryResult.value;

    // 6. Построить маршруты событий через buildModuleEventRoutes
    const eventItems: Array<Record<string, unknown>> = [];
    for (const manifest of validatedManifests) {
      const m = manifest as unknown as Record<string, unknown>;
      eventItems.push({
        moduleId: manifest.id,
        eventsEmitted: hasOwn(m, 'eventsEmitted') && Array.isArray(m.eventsEmitted) ? m.eventsEmitted : [],
        eventsConsumed: hasOwn(m, 'eventsConsumed') && Array.isArray(m.eventsConsumed) ? m.eventsConsumed : [],
      });
    }
    const eventRoutesResult = buildModuleEventRoutes(eventItems);
    if (!eventRoutesResult.ok) {
      return eventRoutesResult;
    }
    const eventRoutes = eventRoutesResult.value;

    const subscribersMap = new Map<string, readonly string[]>();
    for (const route of eventRoutes.routes) {
      subscribersMap.set(route.event, Object.freeze([...route.consumedBy]));
    }

    // 7. ModuleHost
    const host: ModuleHost = Object.freeze({
      moduleIds,
      requiredPermissionFor(pathname: string): string | undefined {
        if (typeof pathname !== 'string' || pathname.trim().length === 0) {
          return undefined;
        }
        const matchedModule = findMountedModule(pathname, mountTable.modules);
        if (matchedModule === undefined) {
          return undefined;
        }
        const effectiveRegistry =
          this && typeof this === 'object' && 'registry' in this && this.registry
            ? (this.registry as ModulePermissionRegistry)
            : registry;
        const modulePerms = effectiveRegistry.permissions.filter((p) => p.moduleId === matchedModule.id);
        if (modulePerms.length === 0) {
          // Closed decision: module without declared permissions -> access cannot be granted
          return `${matchedModule.id}.:denied`;
        }
        return modulePerms[0]?.permission;
      },
      handle: (
        pathname: string,
        requiredPermission: string | undefined,
        grantedPermissions: readonly string[],
      ): Result<ModuleHttpOutcome, ValidationError> => {
        try {
          let decisionResult = resolveModuleRequest({
            pathname,
            table: mountTable,
            registry,
            requiredPermission,
            grantedPermissions,
          });

          if (decisionResult.ok && decisionResult.value.kind === 'not_found') {
            const altPath = pathname.startsWith('/api/v1/')
              ? pathname.slice(7)
              : pathname === '/api/v1'
                ? '/'
                : `/api/v1${pathname.startsWith('/') ? '' : '/'}${pathname}`;
            const altResult = resolveModuleRequest({
              pathname: altPath,
              table: mountTable,
              registry,
              requiredPermission,
              grantedPermissions,
            });
            if (altResult.ok && altResult.value.kind !== 'not_found') {
              decisionResult = altResult;
            }
          }

          if (!decisionResult.ok) {
            return decisionResult;
          }

          if (decisionResult.value.kind === 'dispatch') {
            const matchedMod = findMountedModule(pathname, mountTable.modules);
            if (matchedMod !== undefined) {
              const modulePerms = registry.permissions.filter((p) => p.moduleId === matchedMod.id);
              if (modulePerms.length === 0) {
                // Closed decision: module without declared permissions -> access cannot be granted (404)
                return toModuleHttpResponse({ kind: 'forbidden' });
              }
            }
          }

          return toModuleHttpResponse(decisionResult.value);
        } catch {
          return err(new ValidationError({ field: 'input', reason: 'invalid_type' }));
        }
      },
      eventRoutes,
      subscribersOf: (event: string): readonly string[] => {
        if (typeof event !== 'string') {
          return EMPTY_SUBSCRIBERS;
        }
        return subscribersMap.get(event) ?? EMPTY_SUBSCRIBERS;
      },
    });

    return ok(host);
  } catch {
    return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
  }
}
