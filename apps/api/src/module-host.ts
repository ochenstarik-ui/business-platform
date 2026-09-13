import { err, ok, type Result, ValidationError } from '@krona/core';
import {
  type BlockManifest,
  resolveModuleLoadOrder,
  validateBlockManifest,
} from '@krona/contracts';
import { buildModuleEventRoutes, type ModuleEventRoutes } from './module-events.js';
import { type ModuleHttpOutcome, toModuleHttpResponse } from './module-http.js';
import { buildModuleMountTable } from './module-mount.js';
import { buildModulePermissionRegistry } from './module-permissions.js';
import { resolveModuleRequest } from './module-request.js';

export interface ModuleHost {
  /** id модулей в корректном порядке загрузки */
  readonly moduleIds: readonly string[];
  /** решение по входящему запросу, уже в виде HTTP-исхода */
  readonly handle: (
    pathname: string,
    requiredPermission: string | undefined,
    grantedPermissions: readonly string[],
  ) => Result<ModuleHttpOutcome, ValidationError>;

  /** НОВОЕ: маршруты событий, посчитанные один раз при создании host'а */
  readonly eventRoutes: ModuleEventRoutes;
  /** НОВОЕ: кто слушает данное событие (пустой массив, если никто или событие неизвестно) */
  readonly subscribersOf: (event: string) => readonly string[];
}

const EMPTY_SUBSCRIBERS: readonly string[] = Object.freeze([]);

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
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
      if (hasOwn(m, 'enabled') && m.enabled !== undefined) {
        item.enabled = m.enabled;
      } else {
        item.enabled = true;
      }
      mountItems.push(item);
    }
    const mountResult = buildModuleMountTable(mountItems);
    if (!mountResult.ok) {
      return mountResult;
    }
    const mountTable = mountResult.value;

    // 5. Построить маршруты событий через buildModuleEventRoutes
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

    // 6. Построить реестр прав через buildModulePermissionRegistry
    const permissionItems: Array<Record<string, unknown>> = [];
    for (const manifest of validatedManifests) {
      permissionItems.push({
        moduleId: manifest.id,
        permissions: manifest.permissions,
      });
    }
    const registryResult = buildModulePermissionRegistry(permissionItems);
    if (!registryResult.ok) {
      return registryResult;
    }
    const registry = registryResult.value;

    // 7. ModuleHost
    const host: ModuleHost = Object.freeze({
      moduleIds,
      handle: (
        pathname: string,
        requiredPermission: string | undefined,
        grantedPermissions: readonly string[],
      ): Result<ModuleHttpOutcome, ValidationError> => {
        try {
          const decisionResult = resolveModuleRequest({
            pathname,
            table: mountTable,
            registry,
            requiredPermission,
            grantedPermissions,
          });
          if (!decisionResult.ok) {
            return decisionResult;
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
