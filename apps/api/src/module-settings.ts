import {
  type Ulid,
  NotFoundError,
  ValidationError,
  generateUlid,
} from '@krona/core';
import {
  type NormalizedSettingsSchema,
  type SettingsValue,
  applySettingsDefaults,
  normalizeSettingsSchema,
  parseSettingsValues,
  validateSettingsValues,
} from '@krona/config/server';
import { type BlockManifest } from '@krona/contracts';
import {
  buildModuleSettingsDelete,
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
} from '@krona/db';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import { type ModuleHost } from './module-host.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlPool } from './transaction.js';

import {
  PERMISSION_ORGANIZATION_READ,
  PERMISSION_ORGANIZATION_WRITE,
  PERMISSION_SETTINGS_READ,
  PERMISSION_SETTINGS_WRITE,
} from './permissions.js';

export const READ_MODULE_SETTINGS = {
  anyOf: [PERMISSION_SETTINGS_READ, PERMISSION_ORGANIZATION_READ],
} as const;

export const WRITE_MODULE_SETTINGS = {
  anyOf: [PERMISSION_SETTINGS_WRITE, PERMISSION_ORGANIZATION_WRITE],
} as const;

export { PERMISSION_SETTINGS_READ, PERMISSION_SETTINGS_WRITE };

export const MODULE_SETTINGS_PERMISSIONS = Object.freeze([
  READ_MODULE_SETTINGS,
  WRITE_MODULE_SETTINGS,
] as const);

export type ModuleSettingsManifests =
  | readonly BlockManifest[]
  | ModuleHost
  | (() => readonly BlockManifest[]);

export interface ModuleSettingsServiceOptions {
  transaction: ApplicationTransaction;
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

  public constructor(
    transactionOrOptions: ApplicationTransaction | ModuleSettingsServiceOptions,
    manifests?: ModuleSettingsManifests,
    createAuditId: () => Ulid = generateUlid,
  ) {
    if (transactionOrOptions instanceof ApplicationTransaction) {
      this.transaction = transactionOrOptions;
      this.manifests = manifests;
      this.createAuditId = createAuditId;
    } else if (
      transactionOrOptions &&
      typeof transactionOrOptions === 'object' &&
      transactionOrOptions.transaction instanceof ApplicationTransaction
    ) {
      this.transaction = transactionOrOptions.transaction;
      this.manifests =
        transactionOrOptions.manifests ?? transactionOrOptions.moduleHost ?? manifests;
      this.createAuditId = transactionOrOptions.createAuditId ?? createAuditId;
    } else {
      throw new Error('ApplicationTransaction is required');
    }

    this.audited = new AuthorizedActionExecutor(this.transaction, this.createAuditId);
  }

  public static fromPool(
    pool: SqlPool,
    manifests?: ModuleSettingsManifests,
    createAuditId?: () => Ulid,
  ): ModuleSettingsService {
    if (!pool) {
      throw new Error('SqlPool is required');
    }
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

  public async getValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    const context = getRequestContext();
    requirePermission(context, READ_MODULE_SETTINGS);

    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const schema = this.resolveSchema(cleanModuleId);

    const selectRes = buildModuleSettingsSelect({
      tenantId: context.tenantId,
      moduleId: cleanModuleId,
      columns: ['values'],
    });
    if (!selectRes.ok) {
      throw selectRes.error;
    }

    let rawVal: unknown = undefined;
    await this.transaction.execute(async (client) => {
      const res = await client.query(selectRes.value.sql, selectRes.value.values as unknown[]);
      const rows = Array.isArray(res)
        ? (res as Record<string, unknown>[])
        : res && typeof res === 'object' && 'rows' in res && Array.isArray((res as { rows: unknown[] }).rows)
          ? (res as { rows: Record<string, unknown>[] }).rows
          : [];
      const row = rows[0];
      if (row) {
        rawVal = row.values ?? row.settings ?? row.settings_values ?? row.setting_val;
      }
    });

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

    const upsertRes = buildModuleSettingsUpsert({
      tenantId: context.tenantId,
      moduleId: cleanModuleId,
      values: validated,
    });
    if (!upsertRes.ok) {
      throw upsertRes.error;
    }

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
        await client.query(upsertRes.value.sql, upsertRes.value.values as unknown[]);
      },
    );

    const defaultsResult = applySettingsDefaults(schema, validated);
    return defaultsResult.ok ? defaultsResult.value : validated;
  }

  public async resetValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    const context = getRequestContext();
    requirePermission(context, WRITE_MODULE_SETTINGS);

    if (typeof moduleId !== 'string' || moduleId.trim().length === 0) {
      throw new ValidationError({ field: 'module_id', reason: 'required' });
    }
    const cleanModuleId = moduleId.trim();

    const schema = this.resolveSchema(cleanModuleId);

    const deleteRes = buildModuleSettingsDelete({
      tenantId: context.tenantId,
      moduleId: cleanModuleId,
    });
    if (!deleteRes.ok) {
      throw deleteRes.error;
    }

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
        await client.query(deleteRes.value.sql, deleteRes.value.values as unknown[]);
      },
    );

    const defaultsResult = applySettingsDefaults(schema, {});
    if (!defaultsResult.ok) {
      throw defaultsResult.error;
    }
    return defaultsResult.value;
  }
}

