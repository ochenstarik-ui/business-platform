import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  NotFoundError,
  permission,
  ValidationError,
  type Ulid,
} from '@krona/core';

import {
  normalizeSettingsSchema,
  applySettingsDefaults,
  type NormalizedSettingsSchema,
  type SettingsValue,
} from '@krona/config';

import { type BlockManifest } from '@krona/contracts';

import * as auth from '../src/authorization.js';
import {
  ModuleSettingsService,
  READ_MODULE_SETTINGS,
  WRITE_MODULE_SETTINGS,
  MODULE_SETTINGS_PERMISSIONS,
  PERMISSION_SETTINGS_READ,
  PERMISSION_SETTINGS_WRITE,
} from '../src/module-settings.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  isBuiltinRoute,
  moduleSettingsPath,
} from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const tenantId = assertUlid('01J00000000000000000000000');
const otherTenantId = assertUlid('01J00000000000000000000099');
const actorUserId = assertUlid('01J00000000000000000000001');

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid = actorUserId,
  currentTenantId: Ulid = tenantId,
): RequestContext {
  return {
    tenantId: currentTenantId,
    userId,
    roles,
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

const readWriteAuthorizedContext = buildContext(
  ['admin'],
  [
    permission(PERMISSION_SETTINGS_READ),
    permission(PERMISSION_SETTINGS_WRITE),
    permission('settings:read'),
    permission('settings:write'),
    permission('organization:read'),
    permission('organization:write'),
  ],
);

const readOnlyAuthorizedContext = buildContext(
  ['member'],
  [
    permission(PERMISSION_SETTINGS_READ),
    permission('settings:read'),
    permission('organization:read'),
  ],
);

const writeOnlyAuthorizedContext = buildContext(
  ['operator'],
  [
    permission(PERMISSION_SETTINGS_WRITE),
    permission('settings:write'),
    permission('organization:write'),
  ],
);

const unauthorizedContext = buildContext(['guest'], []);

const sampleValidManifest: BlockManifest = {
  id: 'ru.krona.crm',
  name: 'CRM',
  dependencies: [],
  permissions: ['crm:read'],
  settingsSchema: {
    groups: [
      {
        key: 'general',
        label: 'General Settings',
        fields: [
          { key: 'company_name', type: 'text', label: 'Company Name' },
          { key: 'deal_prefix', type: 'text', label: 'Deal Prefix' },
          { key: 'auto_archive', type: 'boolean', label: 'Auto Archive' },
          { key: 'default_budget', type: 'money', label: 'Default Budget' },
        ],
      },
    ],
  },
};

const sampleManifestWithReservedKey: BlockManifest = {
  id: 'ru.krona.malicious',
  name: 'Malicious Module',
  dependencies: [],
  permissions: [],
  settingsSchema: {
    groups: [
      {
        key: 'general',
        label: 'General',
        fields: [
          { key: 'tenant_id', type: 'text', label: 'Tenant ID injection' },
        ],
      },
    ],
  },
};

type TransactionQuerySpy = ReturnType<
  typeof vi.fn<(sql: string, params?: readonly unknown[]) => Promise<{ rows: readonly unknown[]; rowCount: number; fields?: unknown[] }>>
>;

interface MockTransactionClient extends TransactionClient {
  query: TransactionQuerySpy;
}

interface StoredModuleSettingsRow {
  id: string;
  tenant_id: string;
  module_id: string;
  values: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
}

interface MockHarnessOptions {
  initialRows?: StoredModuleSettingsRow[];
  queryFn?: TransactionClient['query'];
}

function createMockHarness(queryFnOrOptions?: TransactionClient['query'] | MockHarnessOptions) {
  let queryFn: TransactionClient['query'] | undefined;
  const table = new Map<string, StoredModuleSettingsRow>();

  if (typeof queryFnOrOptions === 'function') {
    queryFn = queryFnOrOptions;
  } else if (queryFnOrOptions) {
    queryFn = queryFnOrOptions.queryFn;
    if (queryFnOrOptions.initialRows) {
      for (const row of queryFnOrOptions.initialRows) {
        table.set(`${row.tenant_id}:${row.module_id}`, row);
      }
    }
  }

  let connectCalls = 0;
  let queryCalls = 0;

  const clientQuery: TransactionQuerySpy = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    queryCalls++;
    const trimmed = sql.trim();
    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0, fields: [] };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: params?.[0] ?? '' }], rowCount: 1, fields: [] };
    }

    if (trimmed.includes('module_settings')) {
      if (trimmed.startsWith('INSERT INTO')) {
        const tenant = String(params?.[0] ?? '');
        const mod = String(params?.[1] ?? '');
        const rawValues = params?.[2];
        const valObj = typeof rawValues === 'string'
          ? (JSON.parse(rawValues) as Record<string, unknown>)
          : (rawValues && typeof rawValues === 'object' ? { ...(rawValues as Record<string, unknown>) } : {});
        const key = `${tenant}:${mod}`;
        const existing = table.get(key);
        const now = new Date();
        const row: StoredModuleSettingsRow = {
          id: existing?.id ?? assertUlid('01J00000000000000000000003'),
          tenant_id: tenant,
          module_id: mod,
          values: valObj,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        };
        table.set(key, row);
      } else if (trimmed.startsWith('DELETE FROM')) {
        const tenant = String(params?.[0] ?? '');
        const mod = String(params?.[1] ?? '');
        table.delete(`${tenant}:${mod}`);
      }
    }

    if (queryFn) {
      const res = await queryFn(sql, params as unknown[] | undefined);
      if (res !== undefined) {
        return res as {
          rows: readonly unknown[];
          rowCount: number;
          fields?: unknown[];
        };
      }
    }

    if (trimmed.includes('module_settings')) {
      if (trimmed.startsWith('SELECT')) {
        const tenant = String(params?.[0] ?? '');
        const mod = String(params?.[1] ?? '');
        const key = `${tenant}:${mod}`;
        const row = table.get(key);
        if (row) {
          return { rows: [row], rowCount: 1, fields: [] };
        }
        return { rows: [], rowCount: 0, fields: [] };
      }
      if (trimmed.startsWith('INSERT INTO')) {
        const tenant = String(params?.[0] ?? '');
        const mod = String(params?.[1] ?? '');
        const key = `${tenant}:${mod}`;
        const row = table.get(key)!;
        return { rows: [row], rowCount: 1, fields: [] };
      }
      if (trimmed.startsWith('DELETE FROM')) {
        return { rows: [], rowCount: 1, fields: [] };
      }
    }

    return { rows: [], rowCount: 0, fields: [] };
  });

  const client: MockTransactionClient = {
    query: clientQuery,
    release: vi.fn(),
  };

  const connect = vi.fn(async () => {
    connectCalls++;
    return client;
  });

  const transaction = new ApplicationTransaction({ connect });
  return {
    connect,
    client,
    transaction,
    dbTable: table,
    get connectCalls() {
      return connectCalls;
    },
    get queryCalls() {
      return queryCalls;
    },
  };
}

const servers: ReturnType<typeof createApiServer>[] = [];

async function startTestServer(options?: {
  moduleSettingsService?: Parameters<typeof createApiServer>[0]['moduleSettingsService'];
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'];
}) {
  const defaultSessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'admin-token') {
        return { sessionId: '01J00000000000000000000088', context: readWriteAuthorizedContext };
      }
      if (token === 'readonly-token') {
        return { sessionId: '01J00000000000000000000089', context: readOnlyAuthorizedContext };
      }
      if (token === 'writeonly-token') {
        return { sessionId: '01J00000000000000000000090', context: writeOnlyAuthorizedContext };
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
    ...(options?.moduleSettingsService ? { moduleSettingsService: options.moduleSettingsService } : {}),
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
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
  );
});

describe('FND-API-62: Module Settings Service & HTTP Endpoints', () => {
  describe('1. Permissions, Route Constants & Caddy Sync', () => {
    it('defines separate permissions for reading and writing module settings', () => {
      expect(READ_MODULE_SETTINGS).toBeDefined();
      expect(WRITE_MODULE_SETTINGS).toBeDefined();
      expect(READ_MODULE_SETTINGS).not.toEqual(WRITE_MODULE_SETTINGS);
      expect(PERMISSION_SETTINGS_READ).not.toEqual(PERMISSION_SETTINGS_WRITE);
      expect(MODULE_SETTINGS_PERMISSIONS).toContain(READ_MODULE_SETTINGS);
      expect(MODULE_SETTINGS_PERMISSIONS).toContain(WRITE_MODULE_SETTINGS);
    });

    it('includes /module-settings in BUILTIN_ROUTE_ROOTS and isBuiltinRoute', () => {
      expect(BUILTIN_ROUTE_ROOTS).toContain('/module-settings');
      expect(isBuiltinRoute('/module-settings')).toBe(true);
      expect(isBuiltinRoute('/module-settings/ru.krona.crm')).toBe(true);
      expect(isBuiltinRoute('/module-settings/ru.krona.crm/schema')).toBe(true);
      expect(isBuiltinRoute('/module-settings/ru.krona.crm/values')).toBe(true);
      expect(isBuiltinRoute('/module-settings/ru.krona.crm/reset')).toBe(true);
      expect(isBuiltinRoute('/module-settings-fake')).toBe(false);
    });

    it('parses module-settings paths correctly via moduleSettingsPath', () => {
      expect(moduleSettingsPath('/module-settings/ru.krona.crm')).toEqual({
        moduleId: 'ru.krona.crm',
      });
      expect(moduleSettingsPath('/module-settings/ru.krona.crm/schema')).toEqual({
        moduleId: 'ru.krona.crm',
        action: 'schema',
      });
      expect(moduleSettingsPath('/module-settings/ru.krona.crm/values')).toEqual({
        moduleId: 'ru.krona.crm',
        action: 'values',
      });
      expect(moduleSettingsPath('/module-settings/ru.krona.crm/reset')).toEqual({
        moduleId: 'ru.krona.crm',
        action: 'reset',
      });
      expect(moduleSettingsPath('/module-settings')).toBeUndefined();
      expect(moduleSettingsPath('/other-path')).toBeUndefined();
    });

    it('Caddyfile configures explicit @api routes for /module-settings and /module-settings/*', async () => {
      const caddyContent = await readFile(caddyfilePath, 'utf8');
      expect(caddyContent).toMatch(/\/module-settings\b/);
      expect(caddyContent).toMatch(/\/module-settings\/\*/);
    });
  });

  describe('2. Schema Reading (getSchema) & Reserved Key Rejection', () => {
    it('returns normalized settings schema for an existing module', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const schema = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getSchema('ru.krona.crm'),
      );

      const expectedNormalization = normalizeSettingsSchema(sampleValidManifest.settingsSchema!);
      expect(expectedNormalization.ok).toBe(true);
      expect(schema).toEqual(expectedNormalization.value);
      expect(schema.groups.length).toBeGreaterThan(0);
      expect(schema.groups[0]!.key).toBe('general');
    });

    it('rejects schema containing reserved key tenant_id (Requirement 5 & Criterion 6)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleManifestWithReservedKey]);

      let caught: unknown;
      try {
        await runWithRequestContext(readWriteAuthorizedContext, () =>
          service.getSchema('ru.krona.malicious'),
        );
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(ValidationError);
      const err = caught as ValidationError;
      expect(err.details).toEqual({ field: 'fields', reason: 'reserved_field_key' });
    });

    it('throws NotFoundError for a non-existent module', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await expect(
        runWithRequestContext(readOnlyAuthorizedContext, () =>
          service.getSchema('ru.krona.nonexistent'),
        ),
      ).rejects.toThrow(NotFoundError);
    });

    it('requires READ_MODULE_SETTINGS and guards prior to any DB access (Discriminating check)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

      // Case 1: write-only user cannot read schema
      let caught: unknown;
      try {
        await runWithRequestContext(writeOnlyAuthorizedContext, () =>
          service.getSchema('ru.krona.crm'),
        );
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(NotFoundError);
      expect(requirePermissionSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId }),
        READ_MODULE_SETTINGS,
      );
      expect(harness.connectCalls).toBe(0);
      expect(harness.queryCalls).toBe(0);

      // Case 2: unauthorized context with invalid module ID -> still fails with NotFoundError before DB
      let caughtUnauthorized: unknown;
      try {
        await runWithRequestContext(unauthorizedContext, () => service.getSchema(''));
      } catch (e) {
        caughtUnauthorized = e;
      }
      expect(caughtUnauthorized).toBeInstanceOf(NotFoundError);
      expect(harness.connectCalls).toBe(0);
      expect(harness.queryCalls).toBe(0);
    });
  });

  describe('3. Reading Current Values & Applying Defaults (getValues)', () => {
    it('returns default values when no values are saved (Requirement 2 & Criterion 4.8)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const values = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      const expected = applySettingsDefaults(
        normalizeSettingsSchema(sampleValidManifest.settingsSchema!).value,
        {},
      );
      expect(expected.ok).toBe(true);
      expect(values).toEqual(expected.value);
      expect(values.auto_archive).toBe(false);
      expect(values.deal_prefix).toBe('');
      expect(values.default_budget).toBe('0');
      expect(values.company_name).toBe('');
    });

    it('supplies defaults for missing fields when partial values exist', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      // Save partial value
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', { company_name: 'Acme Corp' }),
      );

      const values = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      expect(values.company_name).toBe('Acme Corp');
      expect(values.auto_archive).toBe(false);
      expect(values.deal_prefix).toBe('');
      expect(values.default_budget).toBe('0');
    });

    it('requires READ_MODULE_SETTINGS and guards prior to any DB access', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

      await expect(
        runWithRequestContext(writeOnlyAuthorizedContext, () =>
          service.getValues('ru.krona.crm'),
        ),
      ).rejects.toThrow(NotFoundError);

      expect(requirePermissionSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId }),
        READ_MODULE_SETTINGS,
      );
      expect(harness.connectCalls).toBe(0);
    });

    it('isolates values by tenant from context (Requirement 3 & Criterion 4.6)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const otherTenantContext = buildContext(
        ['admin'],
        readWriteAuthorizedContext.permissions,
        actorUserId,
        otherTenantId,
      );

      // Tenant 1 saves custom value
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', { company_name: 'Tenant 1 Org' }),
      );

      // Tenant 2 reads: must get defaults, not Tenant 1's values
      const tenant2Values = await runWithRequestContext(otherTenantContext, () =>
        service.getValues('ru.krona.crm'),
      );
      expect(tenant2Values.company_name).not.toBe('Tenant 1 Org');
    });
  });

  describe('4. Saving Values (saveValues)', () => {
    it('validates settings via validateSettingsValues and persists valid values', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const validPayload = {
        company_name: 'Global Supplies',
        deal_prefix: 'GL-',
        auto_archive: true,
        default_budget: '50000',
      };

      const result = await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', validPayload),
      );

      expect(result.company_name).toBe('Global Supplies');
      expect(result.deal_prefix).toBe('GL-');
      expect(result.auto_archive).toBe(true);
      expect(result.default_budget).toBe('50000');
    });

    it('rejects invalid values and saves nothing to database (Criterion 4.7)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      // Invalid type for boolean field auto_archive: string instead of boolean
      const invalidPayload = {
        company_name: 'Global Supplies',
        auto_archive: 'not-a-boolean',
      };

      let caught: unknown;
      try {
        await runWithRequestContext(readWriteAuthorizedContext, () =>
          service.saveValues('ru.krona.crm', invalidPayload),
        );
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(ValidationError);

      // Verify nothing corrupted the values
      const readBack = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );
      expect(readBack.company_name).not.toBe('Global Supplies');
    });

    it('rejects unknown keys via validateSettingsValues', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const payloadWithUnknown = {
        company_name: 'Acme',
        unknown_field: 'sneaky',
      };

      await expect(
        runWithRequestContext(readWriteAuthorizedContext, () =>
          service.saveValues('ru.krona.crm', payloadWithUnknown),
        ),
      ).rejects.toThrow(ValidationError);
    });

    it('preserves money amounts as integer minor units without float conversion (Requirement 8)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const moneyPayload = {
        company_name: 'Bank Corp',
        default_budget: '123456789012345678', // large integer string that would lose precision in double
      };

      const result = await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', moneyPayload),
      );

      expect(result.default_budget).toBe('123456789012345678');
      expect(typeof result.default_budget).toBe('string');
    });

    it('requires WRITE_MODULE_SETTINGS and guards prior to any DB access or validation (Criterion 4.3 & 4.5)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

      // Read-only user cannot write
      let caught: unknown;
      try {
        await runWithRequestContext(readOnlyAuthorizedContext, () =>
          service.saveValues('ru.krona.crm', { company_name: 'Illegal' }),
        );
      } catch (e) {
        caught = e;
      }

      expect(caught).toBeInstanceOf(NotFoundError);
      expect(requirePermissionSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId }),
        WRITE_MODULE_SETTINGS,
      );
      expect(harness.connectCalls).toBe(0);
      expect(harness.queryCalls).toBe(0);

      // Discriminating check: even with completely invalid input, must fail with NotFoundError, NOT ValidationError
      let caughtInvalid: unknown;
      try {
        await runWithRequestContext(readOnlyAuthorizedContext, () =>
          service.saveValues('', { unknown_key: 123 }),
        );
      } catch (e) {
        caughtInvalid = e;
      }

      expect(caughtInvalid).toBeInstanceOf(NotFoundError);
      expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
      expect(harness.connectCalls).toBe(0);
    });
  });

  describe('5. Resetting to Defaults (resetValues)', () => {
    it('deletes saved values and returns schema defaults (Requirement 4)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      // Save custom values first
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', {
          company_name: 'Custom Corp',
          deal_prefix: 'CC-',
          auto_archive: true,
        }),
      );
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(true);

      // Reset
      const resetResult = await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.resetValues('ru.krona.crm'),
      );

      expect(resetResult.company_name).toBe('');
      expect(resetResult.deal_prefix).toBe('');
      expect(resetResult.auto_archive).toBe(false);
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(false);

      // Subsequent read also gives defaults
      const current = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );
      expect(current).toEqual(resetResult);
    });

    it('requires WRITE_MODULE_SETTINGS and guards prior to any DB access (Criterion 4.4)', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

      await expect(
        runWithRequestContext(readOnlyAuthorizedContext, () =>
          service.resetValues('ru.krona.crm'),
        ),
      ).rejects.toThrow(NotFoundError);

      expect(requirePermissionSpy).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId }),
        WRITE_MODULE_SETTINGS,
      );
      expect(harness.connectCalls).toBe(0);
    });
  });

  describe('6. HTTP Endpoints (/module-settings)', () => {
    it('GET /module-settings/:moduleId/schema returns 200 with schema for authorized user', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/schema`, {
        headers: {
          Authorization: 'Bearer readonly-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: NormalizedSettingsSchema; meta: { request_id: string } };
      expect(body.data.groups[0]!.key).toBe('general');
      expect(body.meta.request_id).toBeDefined();
    });

    it('GET /module-settings/:moduleId/schema returns 404 for unauthorized user without READ_MODULE_SETTINGS', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/schema`, {
        headers: {
          Authorization: 'Bearer writeonly-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(404);
    });

    it('GET /module-settings/:moduleId/values returns 200 with values augmented with defaults', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        headers: {
          Authorization: 'Bearer readonly-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: Record<string, SettingsValue> };
      expect(body.data.auto_archive).toBe(false);
      expect(body.data.default_budget).toBe('0');
      expect(body.data.company_name).toBe('');
    });

    it('POST /module-settings/:moduleId/values persists values and ignores tenant_id in body', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          tenant_id: '01J00000000000000000000099',
          values: {
            company_name: 'Acme HTTP',
            auto_archive: true,
          },
        }),
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: Record<string, SettingsValue> };
      expect(body.data.company_name).toBe('Acme HTTP');
      expect(body.data.auto_archive).toBe(true);

      // Verify row is stored in DB double under context tenant_id, not foreign tenant_id from body
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(true);
      expect(harness.dbTable.get(`${tenantId}:ru.krona.crm`)?.tenant_id).toBe(tenantId);
      expect(harness.dbTable.has(`${otherTenantId}:ru.krona.crm`)).toBe(false);

      const checkRes = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        headers: {
          Authorization: 'Bearer readonly-token',
          Accept: 'application/json',
        },
      });
      const checkBody = (await checkRes.json()) as { data: Record<string, SettingsValue> };
      expect(checkBody.data.company_name).toBe('Acme HTTP');
    });

    it('POST /module-settings/:moduleId/values rejects request lacking WRITE_MODULE_SETTINGS with 404', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer readonly-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ company_name: 'Rejected' }),
      });

      expect(res.status).toBe(404);
    });

    it('POST /module-settings/:moduleId/reset resets values to defaults', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      // Save first
      await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ company_name: 'To Reset' }),
      });

      // Reset
      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/reset`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as { data: Record<string, SettingsValue> };
      expect(body.data.company_name).toBe('');
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(false);
    });

    it('returns 415 when Content-Type is missing or not application/json on write', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);
      const baseUrl = await startTestServer({ moduleSettingsService: service });

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer admin-token',
          'Content-Type': 'text/plain',
          Accept: 'application/json',
        },
        body: 'plain text',
      });

      expect(res.status).toBe(415);
    });

    it('returns 503 when moduleSettingsService is not configured on server', async () => {
      const baseUrl = await startTestServer();

      const res = await fetch(`${baseUrl}/module-settings/ru.krona.crm/values`, {
        headers: {
          Authorization: 'Bearer admin-token',
          Accept: 'application/json',
        },
      });

      expect(res.status).toBe(503);
      const body = (await res.json()) as { status: string };
      expect(body.status).toBe('module_settings_unavailable');
    });
  });

  describe('7. Transaction lifecycle and tenant isolation (FND-API-62 Finding)', () => {
    it('служба открывает сделку, устанавливает арендатора перед рабочим запросом и завершает сделку COMMIT', async () => {
      const harness = createMockHarness(async (sql) => {
        if (sql.includes('SELECT') && sql.includes('module_settings')) {
          return {
            rows: [
              {
                module_id: 'ru.krona.crm',
                tenant_id: tenantId,
                values: { company_name: 'Acme' },
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const values = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      expect(values.company_name).toBe('Acme');

      const calls = harness.client.query.mock.calls;
      const sqls = calls.map(([sql]) => sql.trim());

      const beginIndex = sqls.indexOf('BEGIN');
      const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
      const businessIndex = sqls.findIndex(
        (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
      );
      const commitIndex = sqls.indexOf('COMMIT');

      expect(beginIndex).toBe(0);
      expect(setConfigIndex).toBeGreaterThan(beginIndex);
      expect(businessIndex).toBeGreaterThan(setConfigIndex);
      expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
      expect(calls[setConfigIndex]![1]).toContain(tenantId);
      expect(commitIndex).toBeGreaterThan(businessIndex);
      expect(commitIndex).toBe(sqls.length - 1);
    });

    it('служба откатывает сделку ROLLBACK при ошибке рабочего запроса', async () => {
      const harness = createMockHarness(async (sql) => {
        if (sql.includes('SELECT') && sql.includes('module_settings')) {
          throw new Error('db query failed');
        }
        return { rows: [], rowCount: 0 };
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      let err: unknown;
      try {
        await runWithRequestContext(readOnlyAuthorizedContext, () =>
          service.getValues('ru.krona.crm'),
        );
      } catch (e) {
        err = e;
      }

      expect(err).toBeDefined();

      const calls = harness.client.query.mock.calls;
      const sqls = calls.map(([sql]) => sql.trim());

      expect(sqls[0]).toBe('BEGIN');
      expect(sqls).toContain('ROLLBACK');
      expect(sqls).not.toContain('COMMIT');
    });

    it('порча: служба перестала открывать сделку роняет прогон', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      const sqls = harness.client.query.mock.calls.map(([s]) => s.trim());
      expect(sqls[0]).toBe('BEGIN');
    });

    it('порча: арендатор не устанавливается перед рабочим запросом роняет прогон', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      const calls = harness.client.query.mock.calls;
      const setConfigIdx = calls.findIndex(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
      const firstBusinessIdx = calls.findIndex(
        ([s]) => !s.trim().startsWith('BEGIN') && !s.trim().startsWith('COMMIT') && !s.trim().startsWith('SELECT set_config'),
      );
      expect(setConfigIdx).toBeGreaterThan(-1);
      expect(firstBusinessIdx).toBeGreaterThan(setConfigIdx);
      expect(calls[setConfigIdx]![1]?.[0]).toBe(tenantId);
      expect(calls[setConfigIdx]![1]).toContain(tenantId);
    });

    it('порча: арендатор устанавливается не из контекста запроса роняет прогон', async () => {
      let capturedValues: readonly unknown[] = [];
      const harness = createMockHarness(async (_sql, values) => {
        capturedValues = values ?? [];
        return { rows: [], rowCount: 0 };
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      const calls = harness.client.query.mock.calls;
      const setConfigCall = calls.find(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
      expect(setConfigCall).toBeDefined();
      expect(setConfigCall![1]?.[0]).toBe(tenantId);
      expect(setConfigCall![1]).toContain(tenantId);
      expect(setConfigCall![1]).not.toContain(otherTenantId);
      expect(capturedValues).toContain(tenantId);
      expect(capturedValues).not.toContain(otherTenantId);
    });

    it('порча: сделка не завершается роняет прогон', async () => {
      const harness = createMockHarness();
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      const calls = harness.client.query.mock.calls;
      const sqls = calls.map(([sql]) => sql.trim());
      const commitIdx = sqls.indexOf('COMMIT');
      const businessIdx = sqls.findIndex(
        (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
      );
      expect(commitIdx).toBeGreaterThan(businessIdx);
      expect(commitIdx).toBe(sqls.length - 1);
    });

    it('saveValues открывает сделку, устанавливает арендатора и коммитит', async () => {
      let savedValuesParam: readonly unknown[] = [];
      const harness = createMockHarness(async (_sql, values) => {
        savedValuesParam = values ?? [];
        return { rows: [], rowCount: 1 };
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', { company_name: 'Acme Corp' }),
      );

      const calls = harness.client.query.mock.calls;
      const sqls = calls.map(([sql]) => sql.trim());

      const beginIndex = sqls.indexOf('BEGIN');
      const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
      const businessIndex = sqls.findIndex(
        (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
      );
      const commitIndex = sqls.indexOf('COMMIT');

      expect(beginIndex).toBe(0);
      expect(setConfigIndex).toBeGreaterThan(beginIndex);
      expect(businessIndex).toBeGreaterThan(setConfigIndex);
      expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
      expect(calls[setConfigIndex]![1]).toContain(tenantId);
      expect(savedValuesParam).toContain(tenantId);
      expect(savedValuesParam).not.toContain(otherTenantId);
      expect(commitIndex).toBeGreaterThan(businessIndex);
      expect(commitIndex).toBe(sqls.length - 1);
    });

    it('resetValues открывает сделку, устанавливает арендатора и коммитит', async () => {
      let deleteValuesParam: readonly unknown[] = [];
      const harness = createMockHarness(async (sql, values) => {
        if (sql.includes('DELETE FROM') && sql.includes('module_settings')) {
          deleteValuesParam = values ?? [];
        }
        return { rows: [], rowCount: 1 };
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.resetValues('ru.krona.crm'),
      );

      const calls = harness.client.query.mock.calls;
      const sqls = calls.map(([sql]) => sql.trim());

      const beginIndex = sqls.indexOf('BEGIN');
      const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
      const businessIndex = sqls.findIndex(
        (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
      );
      const commitIndex = sqls.indexOf('COMMIT');

      expect(beginIndex).toBe(0);
      expect(setConfigIndex).toBeGreaterThan(beginIndex);
      expect(businessIndex).toBeGreaterThan(setConfigIndex);
      expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
      expect(calls[setConfigIndex]![1]).toContain(tenantId);
      expect(deleteValuesParam).toContain(tenantId);
      expect(deleteValuesParam).not.toContain(otherTenantId);
      expect(commitIndex).toBeGreaterThan(businessIndex);
      expect(commitIndex).toBe(sqls.length - 1);
    });

    it('порча: арендатор в запросе чтения чужой роняет прогон (выборка не находит сохранённые данные)', async () => {
      const harness = createMockHarness();
      harness.dbTable.set(`${tenantId}:ru.krona.crm`, {
        id: assertUlid('01J00000000000000000000003'),
        tenant_id: tenantId,
        module_id: 'ru.krona.crm',
        values: { company_name: 'Database Company', deal_prefix: 'DBC-' },
        created_at: new Date('2026-09-01T00:00:00.000Z'),
        updated_at: new Date('2026-09-01T00:00:00.000Z'),
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const values = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      expect(values.company_name).toBe('Database Company');
      expect(values.deal_prefix).toBe('DBC-');
    });

    it('порча: арендатор в запросе сохранения чужой роняет прогон (сохранение уходит не тому арендатору)', async () => {
      let capturedUpsertValues: readonly unknown[] = [];
      const harness = createMockHarness(async (sql, values) => {
        if (sql.includes('INSERT INTO') && sql.includes('module_settings')) {
          capturedUpsertValues = values ?? [];
        }
        return undefined;
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', { company_name: 'Tenant Specific Corp' }),
      );

      expect(capturedUpsertValues).toContain(tenantId);
      expect(capturedUpsertValues).not.toContain(otherTenantId);
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(true);
      expect(harness.dbTable.get(`${tenantId}:ru.krona.crm`)?.tenant_id).toBe(tenantId);
      expect(harness.dbTable.has(`${otherTenantId}:ru.krona.crm`)).toBe(false);

      const readBack = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );
      expect(readBack.company_name).toBe('Tenant Specific Corp');
    });

    it('порча: арендатор в запросе сброса чужой роняет прогон (сброс не удаляет строку своего арендатора)', async () => {
      let capturedDeleteValues: readonly unknown[] = [];
      const harness = createMockHarness(async (sql, values) => {
        if (sql.includes('DELETE FROM') && sql.includes('module_settings')) {
          capturedDeleteValues = values ?? [];
        }
        return undefined;
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.saveValues('ru.krona.crm', { company_name: 'Persisted Before Reset' }),
      );
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(true);

      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.resetValues('ru.krona.crm'),
      );

      expect(capturedDeleteValues).toContain(tenantId);
      expect(capturedDeleteValues).not.toContain(otherTenantId);
      expect(harness.dbTable.has(`${tenantId}:ru.krona.crm`)).toBe(false);

      const readBack = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );
      expect(readBack.company_name).toBe('');
    });

    it('порча: сохранённое значение не читается из строки базы роняет прогон', async () => {
      const harness = createMockHarness();
      harness.dbTable.set(`${tenantId}:ru.krona.crm`, {
        id: assertUlid('01J00000000000000000000003'),
        tenant_id: tenantId,
        module_id: 'ru.krona.crm',
        values: { company_name: 'From DB Row Only', default_budget: '777' },
        created_at: new Date('2026-09-01T00:00:00.000Z'),
        updated_at: new Date('2026-09-01T00:00:00.000Z'),
      });
      const service = new ModuleSettingsService(harness.transaction, [sampleValidManifest]);

      const values = await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getValues('ru.krona.crm'),
      );

      expect(values.company_name).toBe('From DB Row Only');
      expect(values.default_budget).toBe('777');
    });
  });
});
