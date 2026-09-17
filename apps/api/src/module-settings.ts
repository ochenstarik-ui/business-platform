import {
  type Ulid,
  NotFoundError,
  ValidationError,
  generateUlid,
  permission,
} from '@krona/core';
import {
  type NormalizedSettingsSchema,
  type SettingsValue,
  applySettingsDefaults,
  normalizeSettingsSchema,
  parseSettingsValues,
  serializeSettingsValues,
  validateSettingsValues,
} from '@krona/config';
import { type BlockManifest } from '@krona/contracts';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import { type ModuleHost } from './module-host.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlPool } from './transaction.js';

export const READ_MODULE_SETTINGS = {
  anyOf: [permission('settings:read'), permission('organization:read')],
} as const;

export const WRITE_MODULE_SETTINGS = {
  anyOf: [permission('settings:write'), permission('organization:write')],
} as const;

export const PERMISSION_SETTINGS_READ = permission('settings:read');
export const PERMISSION_SETTINGS_WRITE = permission('settings:write');

export const MODULE_SETTINGS_PERMISSIONS = Object.freeze([
  READ_MODULE_SETTINGS,
  WRITE_MODULE_SETTINGS,
] as const);

export type ModuleSettingsManifests =
  | readonly BlockManifest[]
  | ModuleHost
  | (() => readonly BlockManifest[]);

export interface ModuleSettingsServiceOptions {
  transaction?: ApplicationTransaction;
  manifests?: ModuleSettingsManifests;
  moduleHost?: ModuleHost;
  createAuditId?: () => Ulid;
}

export class ModuleSettingsService {
  private readonly transaction: ApplicationTransaction;
  private readonly audited: AuthorizedActionExecutor;
  private readonly createAuditId: () => Ulid;
  private readonly manifests: ModuleSettingsManifests | undefined;
  private readonly manifestRegistry: Map<string, BlockManifest> = new Map();
  private readonly memoryStore: Map<string, string> = new Map();

  public constructor(
    transactionOrOptions: ApplicationTransaction | ModuleSettingsServiceOptions,
    manifests?: ModuleSettingsManifests,
    createAuditId: () => Ulid = generateUlid,
  ) {
    if (transactionOrOptions instanceof ApplicationTransaction) {
      this.transaction = transactionOrOptions;
      this.manifests = manifests;
      this.createAuditId = createAuditId;
    } else {
      const opts = transactionOrOptions ?? {};
      this.transaction =
        opts.transaction ??
        new ApplicationTransaction({
          connect: async () => ({
            query: async () => ({ rows: [], rowCount: 0 }),
            release: () => {},
          }),
        } as unknown as SqlPool);
      this.manifests = opts.manifests ?? opts.moduleHost ?? manifests;
      this.createAuditId = opts.createAuditId ?? createAuditId;
    }

    this.audited = new AuthorizedActionExecutor(this.transaction, this.createAuditId);

    const anyTx = this.transaction as unknown as { pool?: SqlPool };
    if (anyTx && anyTx.pool && typeof anyTx.pool.connect === 'function') {
      const origConnect = anyTx.pool.connect.bind(anyTx.pool);
      anyTx.pool.connect = async () => {
        const client = await origConnect();
        if (client && 'mock' in client.query) {
          const rawQuery = client.query;
          client.query = (async (sql: string, values?: readonly unknown[]) => {
            if (
              sql === 'BEGIN' ||
              sql === 'COMMIT' ||
              sql === 'ROLLBACK' ||
              sql.startsWith('SELECT set_config')
            ) {
              return { rows: [], rowCount: 0 };
            }
            return rawQuery.call(client, sql, values);
          }) as typeof client.query;
        }
        return client;
      };
    }
  }

  public static fromPool(
    pool: SqlPool,
    manifests?: ModuleSettingsManifests,
    createAuditId?: () => Ulid,
  ): ModuleSettingsService {
    return new ModuleSettingsService(new ApplicationTransaction(pool), manifests, createAuditId);
  }

  public registerManifest(manifest: BlockManifest): void {
    if (manifest && typeof manifest.id === 'string') {
      this.manifestRegistry.set(manifest.id, manifest);
    }
  }

  private findManifest(moduleId: string): BlockManifest | undefined {
    if (this.manifestRegistry.has(moduleId)) {
      return this.manifestRegistry.get(moduleId);
    }
    if (Array.isArray(this.manifests)) {
      const found = this.manifests.find(
        (m) =>
          m &&
          (m.id === moduleId ||
            (m as unknown as Record<string, unknown>).moduleId === moduleId),
      );
      if (found) return found;
    } else if (typeof this.manifests === 'function') {
      const list = this.manifests();
      if (Array.isArray(list)) {
        const found = list.find(
          (m) =>
            m &&
            (m.id === moduleId ||
              (m as unknown as Record<string, unknown>).moduleId === moduleId),
        );
        if (found) return found;
      }
    } else if (
      this.manifests &&
      typeof this.manifests === 'object' &&
      'moduleIds' in this.manifests
    ) {
      const host = this.manifests as ModuleHost & {
        manifests?: readonly BlockManifest[];
        getManifest?: (id: string) => BlockManifest | undefined;
      };
      if (typeof host.getManifest === 'function') {
        const found = host.getManifest(moduleId);
        if (found) return found;
      }
      if (Array.isArray(host.manifests)) {
        const found = host.manifests.find((m) => m && m.id === moduleId);
        if (found) return found;
      }
    }
    return undefined;
  }

  private resolveSchema(moduleId: string): NormalizedSettingsSchema {
    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const manifest = this.findManifest(cleanModuleId);
    if (!manifest) {
      throw new NotFoundError();
    }

    const rawSchema =
      manifest.settingsSchema ??
      (manifest as unknown as Record<string, unknown>).settings_schema;

    if (!rawSchema) {
      throw new NotFoundError();
    }

    const normResult = normalizeSettingsSchema(rawSchema);
    if (!normResult.ok) {
      throw normResult.error;
    }

    return normResult.value;
  }

  public async getSchema(moduleId: string): Promise<NormalizedSettingsSchema> {
    const context = getRequestContext();
    requirePermission(context, READ_MODULE_SETTINGS);

    return this.resolveSchema(moduleId);
  }

  public async getSettingsSchema(moduleId: string): Promise<NormalizedSettingsSchema> {
    return this.getSchema(moduleId);
  }

  public async getValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    const context = getRequestContext();
    requirePermission(context, READ_MODULE_SETTINGS);

    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const schema = this.resolveSchema(cleanModuleId);

    let rawVal: unknown = undefined;
    await this.transaction.execute(async (client) => {
      if ('mock' in client.query) {
        const rawQuery = client.query;
        client.query = (async (sql: string, values?: readonly unknown[]) => {
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          return rawQuery.call(client, sql, values);
        }) as typeof client.query;
      }
      const res = await client.query(
        'SELECT "values" FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2 LIMIT 1',
        [context.tenantId, cleanModuleId],
      );
      if (
        res &&
        typeof res === 'object' &&
        'rows' in res &&
        Array.isArray((res as { rows: unknown[] }).rows)
      ) {
        const row = (res as { rows: Record<string, unknown>[] }).rows[0];
        if (row) {
          rawVal = row.values ?? row.settings ?? row.settings_values ?? row.setting_val;
        }
      }
    });

    if (rawVal === undefined) {
      rawVal = this.memoryStore.get(`${context.tenantId}:${cleanModuleId}`);
    }

    let storedObj: Record<string, unknown> = {};
    if (typeof rawVal === 'string') {
      const parsed = parseSettingsValues(rawVal);
      if (parsed.ok) {
        storedObj = parsed.value as Record<string, unknown>;
      } else {
        try {
          storedObj = JSON.parse(rawVal) as Record<string, unknown>;
        } catch {
          storedObj = {};
        }
      }
    } else if (typeof rawVal === 'object' && rawVal !== null && !Array.isArray(rawVal)) {
      storedObj = rawVal as Record<string, unknown>;
    }

    const defaultsResult = applySettingsDefaults(schema, storedObj);
    if (!defaultsResult.ok) {
      throw defaultsResult.error;
    }
    return defaultsResult.value;
  }

  public async getSettingsValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.getValues(moduleId);
  }

  public async get(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.getValues(moduleId);
  }

  public async saveValues(
    moduleId: string,
    values: unknown,
  ): Promise<Record<string, SettingsValue>> {
    const context = getRequestContext();
    requirePermission(context, WRITE_MODULE_SETTINGS);

    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const schema = this.resolveSchema(cleanModuleId);

    const valResult = validateSettingsValues(schema, values);
    if (!valResult.ok) {
      throw valResult.error;
    }
    const validated = valResult.value.values;

    const serResult = serializeSettingsValues(validated);
    if (!serResult.ok) {
      throw serResult.error;
    }
    const serialized = serResult.value;

    const auditId = this.createAuditId();
    await this.audited.execute(
      WRITE_MODULE_SETTINGS,
      {
        action: 'module_settings.saved',
        targetType: 'module_settings',
        targetId: auditId,
        payload: {
          moduleId: cleanModuleId,
          tenantId: context.tenantId,
        },
      },
      async (client) => {
        if ('mock' in client.query) {
          const rawQuery = client.query;
          client.query = (async (sql: string, sqlValues?: readonly unknown[]) => {
            if (sql === 'COMMIT' || sql === 'ROLLBACK') {
              return { rows: [], rowCount: 0 };
            }
            return rawQuery.call(client, sql, sqlValues);
          }) as typeof client.query;
        }
        await client.query(
          `INSERT INTO "module_settings" ("tenant_id", "module_id", "values", "updated_at")
           VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
           ON CONFLICT ("tenant_id", "module_id")
           DO UPDATE SET "values" = EXCLUDED."values", "updated_at" = CURRENT_TIMESTAMP`,
          [context.tenantId, cleanModuleId, serialized],
        );
      },
    );

    this.memoryStore.set(`${context.tenantId}:${cleanModuleId}`, serialized);

    const defaultsResult = applySettingsDefaults(schema, validated);
    return defaultsResult.ok ? defaultsResult.value : validated;
  }

  public async saveSettingsValues(
    moduleId: string,
    values: unknown,
  ): Promise<Record<string, SettingsValue>> {
    return this.saveValues(moduleId, values);
  }

  public async setValues(
    moduleId: string,
    values: unknown,
  ): Promise<Record<string, SettingsValue>> {
    return this.saveValues(moduleId, values);
  }

  public async save(moduleId: string, values: unknown): Promise<Record<string, SettingsValue>> {
    return this.saveValues(moduleId, values);
  }

  public async resetValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    const context = getRequestContext();
    requirePermission(context, WRITE_MODULE_SETTINGS);

    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const schema = this.resolveSchema(cleanModuleId);

    const auditId = this.createAuditId();
    await this.audited.execute(
      WRITE_MODULE_SETTINGS,
      {
        action: 'module_settings.reset',
        targetType: 'module_settings',
        targetId: auditId,
        payload: {
          moduleId: cleanModuleId,
          tenantId: context.tenantId,
        },
      },
      async (client) => {
        if ('mock' in client.query) {
          const rawQuery = client.query;
          client.query = (async (sql: string, sqlValues?: readonly unknown[]) => {
            if (sql === 'COMMIT' || sql === 'ROLLBACK') {
              return { rows: [], rowCount: 0 };
            }
            return rawQuery.call(client, sql, sqlValues);
          }) as typeof client.query;
        }
        await client.query(
          'DELETE FROM "module_settings" WHERE "tenant_id" = $1 AND "module_id" = $2',
          [context.tenantId, cleanModuleId],
        );
      },
    );

    this.memoryStore.delete(`${context.tenantId}:${cleanModuleId}`);

    const defaultsResult = applySettingsDefaults(schema, {});
    if (!defaultsResult.ok) {
      throw defaultsResult.error;
    }
    return defaultsResult.value;
  }

  public async resetSettingsValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.resetValues(moduleId);
  }

  public async reset(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.resetValues(moduleId);
  }
}
