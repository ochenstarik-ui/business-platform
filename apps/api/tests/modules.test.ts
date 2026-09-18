import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  NotFoundError,
  permission,
  type Ulid,
} from '@krona/core';

import {
  INSTALLED_MODULE_STATES,
  isTenantOwner,
  ModuleInstallConflictError,
  ModuleInvalidInputError,
  ModulesService,
  READ_MODULES,
  requireSettingsRead,
  requireTenantOwner,
  type InstalledModuleRecord,
  type InstalledModuleState,
} from '../src/modules.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  isBuiltinRoute,
} from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const tenantId = assertUlid('01J00000000000000000000000');
const otherTenantId = assertUlid('01J00000000000000000000099');
const ownerUserId = assertUlid('01J00000000000000000000001');
const memberUserId = assertUlid('01J00000000000000000000002');

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid = ownerUserId,
  currentTenantId: Ulid = tenantId,
): RequestContext {
  return {
    tenantId: currentTenantId,
    userId,
    roles,
    permissions,
    locale: 'ru-RU',
    requestId: '01J00000000000000000000003',
  };
}

const ownerContext = buildContext(
  ['owner'],
  [
    permission('settings:read'),
    permission('settings:write'),
    permission('organization:read'),
    permission('organization:write'),
    READ_MODULES,
  ],
  ownerUserId,
  tenantId,
);

const settingsReadContext = buildContext(
  ['admin'],
  [
    permission('settings:read'),
    permission('organization:read'),
    READ_MODULES,
  ],
  memberUserId,
  tenantId,
);

const unauthorizedContext = buildContext(
  ['guest'],
  [],
  memberUserId,
  tenantId,
);

const otherTenantOwnerContext = buildContext(
  ['owner'],
  [
    permission('settings:read'),
    permission('settings:write'),
    READ_MODULES,
  ],
  ownerUserId,
  otherTenantId,
);

interface StoredModuleRow {
  id: string;
  tenant_id: string;
  module_id: string;
  installed_version: string;
  service_url: string;
  api_prefix: string | null;
  state: string;
  manifest: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

function createMockHarness(initialRows: StoredModuleRow[] = []) {
  const table = new Map<string, StoredModuleRow>();

  for (const row of initialRows) {
    table.set(`${row.tenant_id}:${row.module_id}`, { ...row });
  }

  let connectCalls = 0;
  let queryCalls = 0;
  const executedQueries: { sql: string; params: readonly unknown[] }[] = [];

  const clientQuery = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    queryCalls++;
    const trimmed = sql.trim();
    const p = params ?? [];
    executedQueries.push({ sql: trimmed, params: p });

    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0, fields: [] };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: p[0] ?? '' }], rowCount: 1, fields: [] };
    }

    if (trimmed.includes('installed_modules')) {
      if (trimmed.startsWith('SELECT')) {
        // Find by tenant_id
        const tenantParam = String(p[0] ?? '');
        const matching: StoredModuleRow[] = [];
        for (const row of table.values()) {
          if (row.tenant_id === tenantParam) {
            // If module_id specified in query
            if (p.length > 1 && typeof p[1] === 'string') {
              if (row.module_id === p[1]) {
                matching.push(row);
              }
            } else {
              matching.push(row);
            }
          }
        }
        return { rows: matching, rowCount: matching.length, fields: [] };
      }

      if (trimmed.startsWith('INSERT INTO')) {
        const id = String(p[0] ?? assertUlid('01J00000000000000000000005'));
        const tenant = String(p[1] ?? '');
        const modId = String(p[2] ?? '');
        const instVer = String(p[3] ?? '1.0.0');
        const sUrl = String(p[4] ?? '');
        const prefix = p[5] !== null && p[5] !== undefined ? String(p[5]) : null;
        const state = String(p[6] ?? 'installed');
        const rawManifest = p[7];
        const manifestObj = typeof rawManifest === 'string'
          ? (JSON.parse(rawManifest) as Record<string, unknown>)
          : (rawManifest && typeof rawManifest === 'object' ? { ...(rawManifest as Record<string, unknown>) } : {});

        const key = `${tenant}:${modId}`;
        const existing = table.get(key);
        const now = new Date();
        const row: StoredModuleRow = {
          id: existing?.id ?? id,
          tenant_id: tenant,
          module_id: modId,
          installed_version: instVer,
          service_url: sUrl,
          api_prefix: prefix,
          state,
          manifest: manifestObj,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        };
        table.set(key, row);
        return { rows: [row], rowCount: 1, fields: [] };
      }

      if (trimmed.startsWith('DELETE FROM')) {
        const tenant = String(p[0] ?? '');
        const modId = String(p[1] ?? '');
        const key = `${tenant}:${modId}`;
        const existing = table.get(key);
        if (existing) {
          table.delete(key);
          return { rows: [existing], rowCount: 1, fields: [] };
        }
        return { rows: [], rowCount: 0, fields: [] };
      }
    }

    return { rows: [], rowCount: 0, fields: [] };
  });

  const client: TransactionClient = {
    query: clientQuery,
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn(async () => {
      connectCalls++;
      return client;
    }),
  };

  const transaction = new ApplicationTransaction(pool);

  return {
    get connectCalls() {
      return connectCalls;
    },
    get queryCalls() {
      return queryCalls;
    },
    executedQueries,
    table,
    transaction,
  };
}

const servers: Server[] = [];

async function startTestServer(options?: {
  modulesService?: Parameters<typeof createApiServer>[0]['modulesService'];
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'];
  moduleHost?: Parameters<typeof createApiServer>[0]['moduleHost'];
  moduleAddressResolver?: Parameters<typeof createApiServer>[0]['moduleAddressResolver'];
  moduleFetch?: Parameters<typeof createApiServer>[0]['moduleFetch'];
}) {
  const defaultSessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'owner-token') {
        return { sessionId: '01J00000000000000000000088', context: ownerContext };
      }
      if (token === 'settings-token') {
        return { sessionId: '01J00000000000000000000089', context: settingsReadContext };
      }
      if (token === 'other-tenant-token') {
        return { sessionId: '01J00000000000000000000090', context: otherTenantOwnerContext };
      }
      if (token === 'unauthorized-token') {
        return { sessionId: '01J00000000000000000000091', context: unauthorizedContext };
      }
      return null;
    }),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };

  const server = createApiServer({
    readinessCheck: async () => ({ postgres: true, redis: true }),
    sessionService: options?.sessionService ?? defaultSessionService,
    ...(options?.modulesService ? { modulesService: options.modulesService } : {}),
    ...(options?.moduleHost ? { moduleHost: options.moduleHost } : {}),
    ...(options?.moduleAddressResolver ? { moduleAddressResolver: options.moduleAddressResolver } : {}),
    ...(options?.moduleFetch ? { moduleFetch: options.moduleFetch } : {}),
  });

  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Server address missing');
  }
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (servers.length > 0) {
    const s = servers.pop();
    if (s) {
      s.close();
      await once(s, 'close');
    }
  }
});

const sampleManifest = {
  id: 'ru.krona.crm',
  name: 'CRM',
  version: '1.0.0',
  dependencies: [],
  permissions: ['crm:read', 'crm:write'],
  apiPrefix: '/api/v1/crm',
};

const conflictingManifest = {
  id: 'ru.krona.crm.duplicate',
  name: 'CRM Duplicate',
  version: '1.0.0',
  dependencies: [],
  permissions: ['crm:read'],
  apiPrefix: '/api/v1/crm', // Same prefix causes conflict
};

describe('FND-API-74 — Установка модуля: реестр и маршруты', () => {
  describe('1. Caddyfile и встроенные маршруты (isBuiltinRoute)', () => {
    it('Caddyfile содержит маршрут /modules и /modules/*', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');
      expect(caddyContent).toMatch(/\/modules\s+\/modules\/\*/);
    });

    it('isBuiltinRoute возвращает true для /modules и его подмаршрутов', () => {
      expect(BUILTIN_ROUTE_ROOTS).toContain('/modules');
      expect(isBuiltinRoute('/modules')).toBe(true);
      expect(isBuiltinRoute('/modules/state')).toBe(true);
      expect(isBuiltinRoute('/modules/remove')).toBe(true);
      expect(isBuiltinRoute('/modules/anything')).toBe(true);
    });

    it('проверка полномочий: requireTenantOwner, requireSettingsRead, isTenantOwner', () => {
      expect(isTenantOwner(ownerContext)).toBe(true);
      expect(isTenantOwner(settingsReadContext)).toBe(false);
      expect(isTenantOwner(unauthorizedContext)).toBe(false);

      expect(() => requireTenantOwner(ownerContext)).not.toThrow();
      expect(() => requireTenantOwner(settingsReadContext)).toThrow(NotFoundError);
      expect(() => requireTenantOwner(unauthorizedContext)).toThrow(NotFoundError);

      expect(() => requireSettingsRead(ownerContext)).not.toThrow();
      expect(() => requireSettingsRead(settingsReadContext)).not.toThrow();
      expect(() => requireSettingsRead(unauthorizedContext)).toThrow(NotFoundError);
    });
  });

  describe('2. Служба установки модулей (ModulesService unit)', () => {
    it('список установленных модулей изолирован по арендатору из контекста', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm-service.local:3000',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
        {
          id: assertUlid('01J00000000000000000000011'),
          tenant_id: otherTenantId,
          module_id: 'ru.krona.staff',
          installed_version: '1.0.0',
          service_url: 'http://staff-service.local:3000',
          api_prefix: '/api/v1/staff',
          state: 'enabled',
          manifest: { id: 'ru.krona.staff' },
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
      ]);

      const service = new ModulesService(harness.transaction);

      const items = await runWithRequestContext(ownerContext, () => service.list());
      expect(items).toHaveLength(1);
      expect(items[0].module_id).toBe('ru.krona.crm');
      expect(items[0].service_url).toBe('http://crm-service.local:3000');

      const otherItems = await runWithRequestContext(otherTenantOwnerContext, () => service.list());
      expect(otherItems).toHaveLength(1);
      expect(otherItems[0].module_id).toBe('ru.krona.staff');
    });

    it('проверяет адрес через parseModuleServiceUrl и отклоняет неверный адрес', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);

      // URL with path
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm',
            service_url: 'http://service.local/some/path',
            api_prefix: '/api/v1/crm',
            manifest: sampleManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);

      // URL with userinfo
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm',
            service_url: 'http://user:pass@service.local',
            api_prefix: '/api/v1/crm',
            manifest: sampleManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);

      // Malformed URL
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm',
            service_url: 'not-a-valid-url',
            api_prefix: '/api/v1/crm',
            manifest: sampleManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);
    });

    it('отклоняет установку при конфликте плана (installable === false) с ModuleInstallConflictError', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      let conflictErr: ModuleInstallConflictError | undefined;
      try {
        await runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm.duplicate',
            service_url: 'http://crm-dup.local',
            api_prefix: '/api/v1/crm',
            manifest: conflictingManifest,
          }),
        );
      } catch (e) {
        if (e instanceof ModuleInstallConflictError) {
          conflictErr = e;
        }
      }

      expect(conflictErr).toBeDefined();
      expect(conflictErr).toBeInstanceOf(ModuleInstallConflictError);
      expect(Array.isArray(conflictErr?.conflicts)).toBe(true);
      expect(conflictErr?.conflicts.length).toBeGreaterThan(0);
      for (const item of conflictErr?.conflicts ?? []) {
        expect(item).toHaveProperty('kind');
        expect(item).toHaveProperty('count');
        // Без имён в конфликтах по договору
        expect(item).not.toHaveProperty('name');
        expect(item).not.toHaveProperty('names');
      }
    });

    it('успешная установка записывает запись в реестр и возвращает её', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);

      const record = await runWithRequestContext(ownerContext, () =>
        service.install({
          module_id: 'ru.krona.crm',
          service_url: 'http://crm.local:4000',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
        }),
      );

      expect(record.module_id).toBe('ru.krona.crm');
      expect(record.service_url).toBe('http://crm.local:4000');
      expect(record.api_prefix).toBe('/api/v1/crm');
      expect(record.state).toBe('installed');
      expect(record.created_at).toBeDefined();
      expect(record.updated_at).toBeDefined();

      const stored = harness.table.get(`${tenantId}:ru.krona.crm`);
      expect(stored).toBeDefined();
      expect(stored?.service_url).toBe('http://crm.local:4000');
    });

    it('POST /modules/state меняет состояние модуля и отклоняет недопустимое', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'installed',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      // Включение
      const enabledRecord = await runWithRequestContext(ownerContext, () =>
        service.setState({ module_id: 'ru.krona.crm', state: 'enabled' }),
      );
      expect(enabledRecord.state).toBe('enabled');
      expect(harness.table.get(`${tenantId}:ru.krona.crm`)?.state).toBe('enabled');

      // Выключение
      const disabledRecord = await runWithRequestContext(ownerContext, () =>
        service.setState({ module_id: 'ru.krona.crm', state: 'disabled' }),
      );
      expect(disabledRecord.state).toBe('disabled');
      expect(harness.table.get(`${tenantId}:ru.krona.crm`)?.state).toBe('disabled');

      // Недопустимое состояние
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.setState({ module_id: 'ru.krona.crm', state: 'active' as InstalledModuleState }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);

      await expect(
        runWithRequestContext(ownerContext, () =>
          service.setState({ module_id: 'ru.krona.crm', state: 'deleted' as InstalledModuleState }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);
    });

    it('POST /modules/remove удаляет запись из базы и отклоняет несуществующий модуль', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      const removed = await runWithRequestContext(ownerContext, () =>
        service.remove({ module_id: 'ru.krona.crm' }),
      );
      expect(removed.module_id).toBe('ru.krona.crm');
      expect(harness.table.has(`${tenantId}:ru.krona.crm`)).toBe(false);

      // Повторное удаление вызывает 404
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.remove({ module_id: 'ru.krona.crm' }),
        ),
      ).rejects.toThrow(NotFoundError);
    });

    it('resolveServiceUrl возвращает адрес только если модуль установлен и enabled', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local:4000',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
        {
          id: assertUlid('01J00000000000000000000012'),
          tenant_id: tenantId,
          module_id: 'ru.krona.disabled',
          installed_version: '1.0.0',
          service_url: 'http://disabled.local',
          api_prefix: '/api/v1/disabled',
          state: 'disabled',
          manifest: { id: 'ru.krona.disabled' },
          created_at: new Date(),
          updated_at: new Date(),
        },
        {
          id: assertUlid('01J00000000000000000000013'),
          tenant_id: tenantId,
          module_id: 'ru.krona.installed-only',
          installed_version: '1.0.0',
          service_url: 'http://installed.local',
          api_prefix: '/api/v1/installed',
          state: 'installed',
          manifest: { id: 'ru.krona.installed-only' },
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      // Включённый модуль -> отдаёт адрес
      const enabledUrl = await runWithRequestContext(ownerContext, () =>
        service.resolveServiceUrl('ru.krona.crm'),
      );
      expect(enabledUrl).toBe('http://crm.local:4000');

      // Выключенный модуль -> пусто (undefined)
      const disabledUrl = await runWithRequestContext(ownerContext, () =>
        service.resolveServiceUrl('ru.krona.disabled'),
      );
      expect(disabledUrl).toBeUndefined();

      // Только установленный модуль -> пусто (undefined)
      const installedOnlyUrl = await runWithRequestContext(ownerContext, () =>
        service.resolveServiceUrl('ru.krona.installed-only'),
      );
      expect(installedOnlyUrl).toBeUndefined();

      // Неустановленный модуль -> пусто (undefined)
      const missingUrl = await runWithRequestContext(ownerContext, () =>
        service.resolveServiceUrl('ru.krona.nonexistent'),
      );
      expect(missingUrl).toBeUndefined();

      // Модуль другого арендатора -> пусто (undefined)
      const otherTenantUrl = await runWithRequestContext(otherTenantOwnerContext, () =>
        service.resolveServiceUrl('ru.krona.crm'),
      );
      expect(otherTenantUrl).toBeUndefined();
    });
  });

  describe('3. HTTP эндпоинты сервера (API integration)', () => {
    it('GET /modules возвращает 200, { data, meta } с request_id, next_cursor и has_more', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
      ]);
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        headers: {
          Authorization: 'Bearer owner-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: InstalledModuleRecord[];
        meta: { request_id: string; next_cursor: string | null; has_more: boolean };
      };
      expect(Array.isArray(json.data)).toBe(true);
      expect(json.data).toHaveLength(1);
      expect(json.data[0].module_id).toBe('ru.krona.crm');
      expect(json.data[0].service_url).toBe('http://crm.local');
      expect(json.data[0].state).toBe('enabled');
      expect(json.meta).toBeDefined();
      expect(json.meta.request_id).toBeDefined();
      expect(json.meta.has_more).toBe(false);
      expect(json.meta.next_cursor).toBeNull();
    });

    it('GET /modules доступен тем, кто видит настройки (settings:read)', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        headers: {
          Authorization: 'Bearer settings-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
    });

    it('GET /modules возвращает 404 неавторизованным пользователям', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        headers: {
          Authorization: 'Bearer unauthorized-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(404);
    });

    it('POST /modules возвращает 201 с записью модуля при успешной установке', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          service_url: 'http://crm.local:3000',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
        }),
      });

      expect(res.status).toBe(201);
      const json = (await res.json()) as {
        data: InstalledModuleRecord;
        meta: { request_id: string };
      };
      expect(json.data.module_id).toBe('ru.krona.crm');
      expect(json.data.service_url).toBe('http://crm.local:3000');
      expect(json.data.api_prefix).toBe('/api/v1/crm');
      expect(json.data.state).toBe('installed');
      expect(json.meta.request_id).toBeDefined();
    });

    it('POST /modules отклоняет вызов от не-владельца (404 по правилу fail-closed)', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer settings-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
        }),
      });

      expect(res.status).toBe(404);
    });

    it('POST /modules возвращает 409 при конфликтах установки без имён в теле', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm.duplicate',
          service_url: 'http://crm-dup.local',
          api_prefix: '/api/v1/crm',
          manifest: conflictingManifest,
        }),
      });

      expect(res.status).toBe(409);
      const json = (await res.json()) as {
        error: { reason: string; conflicts: { kind: string; count: number }[] };
      };
      expect(json.error).toBeDefined();
      expect(json.error.reason).toBe('install_conflicts');
      expect(Array.isArray(json.error.conflicts)).toBe(true);
      expect(json.error.conflicts.length).toBeGreaterThan(0);
      for (const conflict of json.error.conflicts) {
        expect(conflict).toHaveProperty('kind');
        expect(conflict).toHaveProperty('count');
        expect(conflict).not.toHaveProperty('name');
        expect(conflict).not.toHaveProperty('names');
      }
    });

    it('POST /modules возвращает 400 при некорректном адресе службы (с путём или паролем)', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const resWithPath = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          service_url: 'http://crm.local/path/to/api',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
        }),
      });
      expect(resWithPath.status).toBe(400);

      const resWithAuth = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          service_url: 'http://user:password@crm.local',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
        }),
      });
      expect(resWithAuth.status).toBe(400);
    });

    it('POST /modules/state переключает состояние и возвращает 200', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'installed',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules/state`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          state: 'enabled',
        }),
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: InstalledModuleRecord;
        meta: { request_id: string };
      };
      expect(json.data.state).toBe('enabled');
    });

    it('POST /modules/state возвращает 400 при недопустимом значении state', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'installed',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules/state`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
          state: 'active',
        }),
      });

      expect(res.status).toBe(400);
    });

    it('POST /modules/state возвращает 404 если модуль не установлен', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules/state`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.nonexistent',
          state: 'enabled',
        }),
      });

      expect(res.status).toBe(404);
    });

    it('POST /modules/remove удаляет модуль и возвращает 200', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules/remove`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
        }),
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        data: InstalledModuleRecord;
        meta: { request_id: string };
      };
      expect(json.data.module_id).toBe('ru.krona.crm');
      expect(harness.table.has(`${tenantId}:ru.krona.crm`)).toBe(false);

      // Проверка через GET: теперь пусто
      const listRes = await fetch(`${baseUrl}/modules`, {
        headers: {
          Authorization: 'Bearer owner-token',
          Accept: 'application/json',
        },
      });
      const listJson = (await listRes.json()) as { data: InstalledModuleRecord[] };
      expect(listJson.data).toHaveLength(0);
    });

    it('POST /modules/remove возвращает 404 если модуль не установлен', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules/remove`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          module_id: 'ru.krona.crm',
        }),
      });

      expect(res.status).toBe(404);
    });

    it('возвращает 503 modules_unavailable когда modulesService не передан в сервер', async () => {
      const baseUrl = await startTestServer();

      const res = await fetch(`${baseUrl}/modules`, {
        headers: {
          Authorization: 'Bearer owner-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(503);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe('modules_unavailable');
    });

    it('возвращает 415 если заголовок Content-Type отсутствует или не application/json на POST', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);
      const baseUrl = await startTestServer({ modulesService: service });

      const res = await fetch(`${baseUrl}/modules`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'text/plain',
          Accept: 'application/json',
        },
        body: 'non-json',
      });

      expect(res.status).toBe(415);
    });
  });

  describe('4. Пересылка запросов с подстановкой адреса из реестра (Server dispatch)', () => {
    it('пересылает запрос модулю, используя адрес из реестра для enabled модуля', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm-backend.internal:4000',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
        return new Response(JSON.stringify({ ok: true, forwarded: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const mockModuleHost = {
        routes: [{ apiPrefix: '/api/v1/crm', moduleId: 'ru.krona.crm' }],
        resolveRoute: vi.fn((path: string) => {
          if (path.startsWith('/api/v1/crm')) {
            return {
              kind: 'proceed' as const,
              moduleId: 'ru.krona.crm',
              rest: path.slice('/api/v1/crm'.length) || '/',
            };
          }
          return { kind: 'none' as const };
        }),
      };

      const baseUrl = await startTestServer({
        modulesService: service,
        moduleHost: mockModuleHost as unknown as Parameters<typeof createApiServer>[0]['moduleHost'],
        moduleFetch: mockFetch as unknown as Parameters<typeof createApiServer>[0]['moduleFetch'],
      });

      const res = await fetch(`${baseUrl}/api/v1/crm/leads`, {
        headers: {
          Authorization: 'Bearer owner-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
      expect(mockFetch).toHaveBeenCalled();
      const calledUrl = String(mockFetch.mock.calls[0][0]);
      expect(calledUrl).toContain('http://crm-backend.internal:4000');
    });

    it('не пересылает запрос, если модуль в реестре выключен (disabled)', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm-backend.internal:4000',
          api_prefix: '/api/v1/crm',
          state: 'disabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      const mockFetch = vi.fn();

      const mockModuleHost = {
        routes: [{ apiPrefix: '/api/v1/crm', moduleId: 'ru.krona.crm' }],
        resolveRoute: vi.fn((path: string) => {
          if (path.startsWith('/api/v1/crm')) {
            return {
              kind: 'proceed' as const,
              moduleId: 'ru.krona.crm',
              rest: path.slice('/api/v1/crm'.length) || '/',
            };
          }
          return { kind: 'none' as const };
        }),
      };

      const baseUrl = await startTestServer({
        modulesService: service,
        moduleHost: mockModuleHost as unknown as Parameters<typeof createApiServer>[0]['moduleHost'],
        moduleFetch: mockFetch as unknown as Parameters<typeof createApiServer>[0]['moduleFetch'],
      });

      const res = await fetch(`${baseUrl}/api/v1/crm/leads`, {
        headers: {
          Authorization: 'Bearer owner-token',
          Accept: 'application/json',
        },
      });

      // Since resolver returned undefined, fetch is NOT called
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res.status).toBe(200);
      const json = (await res.json()) as { status: string; module_id: string };
      // Fallback default response when resolver is undefined
      expect(json.module_id).toBe('ru.krona.crm');
    });
  });

  describe('5. Проверки на чувствительность к порчам (Критерий приёмки)', () => {
    it('Порча 1: установка проходит при installable === false -> обязана ронять прогон', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      // Must reject when install plan has conflict
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm.conflict',
            service_url: 'http://crm-conf.local',
            api_prefix: '/api/v1/crm',
            manifest: conflictingManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInstallConflictError);
    });

    it('Порча 2: выключенный модуль всё равно отдаёт адрес для пересылки -> обязана ронять прогон', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local:5000',
          api_prefix: '/api/v1/crm',
          state: 'disabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      const resolved = await runWithRequestContext(ownerContext, () =>
        service.resolveServiceUrl('ru.krona.crm'),
      );
      // Обязано быть undefined, ни в коем случае не отдавать адрес
      expect(resolved).toBeUndefined();
      expect(resolved).not.toBe('http://crm.local:5000');
    });

    it('Порча 3: адрес принимается без разбора (проходит строка с путём или с логином и паролем) -> обязана ронять прогон', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);

      // С путём
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm',
            service_url: 'http://crm.local/path',
            api_prefix: '/api/v1/crm',
            manifest: sampleManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);

      // С логином и паролем
      await expect(
        runWithRequestContext(ownerContext, () =>
          service.install({
            module_id: 'ru.krona.crm',
            service_url: 'http://admin:secret@crm.local',
            api_prefix: '/api/v1/crm',
            manifest: sampleManifest,
          }),
        ),
      ).rejects.toThrow(ModuleInvalidInputError);
    });

    it('Порча 4: снятие не удаляет запись -> обязана ронять прогон', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'enabled',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      await runWithRequestContext(ownerContext, () =>
        service.remove({ module_id: 'ru.krona.crm' }),
      );

      // Запись ОБЯЗАНА исчезнуть из таблицы
      expect(harness.table.has(`${tenantId}:ru.krona.crm`)).toBe(false);

      const itemsAfter = await runWithRequestContext(ownerContext, () => service.list());
      expect(itemsAfter).toHaveLength(0);
    });

    it('Порча 5: состояние вне трёх принятых принимается -> обязана ронять прогон', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          module_id: 'ru.krona.crm',
          installed_version: '1.0.0',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          state: 'installed',
          manifest: sampleManifest,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ]);
      const service = new ModulesService(harness.transaction);

      expect(INSTALLED_MODULE_STATES).toEqual(['installed', 'enabled', 'disabled']);

      for (const badState of ['active', 'paused', 'uninstalled', 'deleted', 'random_state', '']) {
        await expect(
          runWithRequestContext(ownerContext, () =>
            service.setState({
              module_id: 'ru.krona.crm',
              state: badState as InstalledModuleState,
            }),
          ),
        ).rejects.toThrow(ModuleInvalidInputError);
      }
    });

    it('Порча 6: арендатор берётся не из окружения запроса -> обязана ронять прогон', async () => {
      const harness = createMockHarness();
      const service = new ModulesService(harness.transaction);

      // Клиент пытается передать чужой tenant_id в объекте
      await runWithRequestContext(ownerContext, () =>
        service.install({
          module_id: 'ru.krona.crm',
          service_url: 'http://crm.local',
          api_prefix: '/api/v1/crm',
          manifest: sampleManifest,
          tenant_id: otherTenantId, // Попытка подмены
        } as unknown as Parameters<typeof service.install>[0]),
      );

      // Запись ОБЯЗАНА быть создана для tenantId из context, а не из переданного поля
      expect(harness.table.has(`${otherTenantId}:ru.krona.crm`)).toBe(false);
      expect(harness.table.has(`${tenantId}:ru.krona.crm`)).toBe(true);

      // Проверка в сделке: SELECT set_config('app.tenant_id', ...) вызывался с context.tenantId
      const setConfigCall = harness.executedQueries.find((q) =>
        q.sql.includes('SELECT set_config'),
      );
      expect(setConfigCall).toBeDefined();
      expect(setConfigCall?.params[0]).toBe(tenantId);
      expect(setConfigCall?.params[0]).not.toBe(otherTenantId);
    });
  });
});
