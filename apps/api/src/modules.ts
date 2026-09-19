import { NotFoundError, generateUlid } from '@krona/core';
import { parseModuleServiceUrl } from '@krona/config/server';
import {
  buildInstalledModuleDelete,
  buildInstalledModulesSelect,
  buildInstalledModuleSelect,
  buildInstalledModuleUpsert,
} from '@krona/db';
import { requirePermission } from './authorization.js';
import { buildModuleInstallPlan } from './module-install-plan.js';
import { MODULE_ID_RE } from './module-permissions.js';
import { type ModuleState } from './module-lifecycle.js';
import { getRequestContext, type RequestContext } from './request-context.js';
import { mapRow, mapRows, rowsFrom, type SkippedRow } from './row-mapper.js';
import { ApplicationTransaction } from './transaction.js';

export const INSTALLED_MODULE_STATES = Object.freeze(['installed', 'enabled', 'disabled'] as const);

export type InstalledModuleState = (typeof INSTALLED_MODULE_STATES)[number];

export function isInstalledModuleState(value: unknown): value is InstalledModuleState {
  return (
    typeof value === 'string' &&
    (INSTALLED_MODULE_STATES as readonly string[]).includes(value as InstalledModuleState)
  );
}

export interface InstalledModuleRecord {
  readonly module_id: string;
  readonly service_url: string;
  readonly api_prefix: string | null;
  readonly state: InstalledModuleState;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface InstallModuleInput {
  readonly module_id: unknown;
  readonly service_url: unknown;
  readonly api_prefix?: unknown;
  readonly manifest: unknown;
}

export interface SetModuleStateInput {
  readonly module_id: unknown;
  readonly state: unknown;
}

export interface RemoveModuleInput {
  readonly module_id: unknown;
}

export interface ModuleConflictItem {
  readonly kind: string;
  readonly count: number;
}

export class ModuleInstallConflictError extends Error {
  readonly conflicts: readonly ModuleConflictItem[];

  public constructor(conflicts: readonly ModuleConflictItem[]) {
    super('Module install conflicts');
    this.name = 'ModuleInstallConflictError';
    this.conflicts = conflicts;
  }
}

export class ModuleInvalidInputError extends Error {
  public constructor(message = 'Invalid module input') {
    super(message);
    this.name = 'ModuleInvalidInputError';
  }
}

import { PERMISSION_ORGANIZATION_READ, PERMISSION_SETTINGS_READ } from './permissions.js';

export const READ_MODULES = {
  anyOf: [PERMISSION_SETTINGS_READ, PERMISSION_ORGANIZATION_READ],
} as const;

export const MODULE_PERMISSIONS = Object.freeze({
  read: READ_MODULES,
} as const);

export function isTenantOwner(context: RequestContext): boolean {
  if (Array.isArray(context.roles)) {
    if (context.roles.some((r) => r === 'owner' || r === 'role:owner')) {
      return true;
    }
  }
  if (Array.isArray(context.permissions)) {
    if (context.permissions.some((p) => p === 'owner' || p === 'role:owner')) {
      return true;
    }
  }
  return false;
}

export function requireTenantOwner(context: RequestContext): void {
  if (!isTenantOwner(context)) {
    throw new NotFoundError();
  }
}

export function requireSettingsRead(context: RequestContext): void {
  if (isTenantOwner(context)) {
    return;
  }
  requirePermission(context, READ_MODULES);
}

interface InstalledModuleDbRow {
  id: string;
  tenant_id: string;
  module_id: string;
  installed_version: string;
  service_url: string;
  api_prefix: string | null;
  state: string;
  manifest: Record<string, unknown>;
  created_at: string | Date;
  updated_at: string | Date;
}

function recordFromRow(row: InstalledModuleDbRow): InstalledModuleRecord {
  return Object.freeze({
    module_id: String(row.module_id),
    service_url: String(row.service_url),
    api_prefix:
      row.api_prefix === null || row.api_prefix === undefined ? null : String(row.api_prefix),
    state: row.state as InstalledModuleState,
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updated_at:
      row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  });
}

export class ModulesService {
  public constructor(private readonly transaction: ApplicationTransaction) {}

  public async list(): Promise<readonly InstalledModuleRecord[]> {
    const context = getRequestContext();
    const tenantId = context.tenantId;

    return this.transaction.execute(async (client) => {
      const selectRes = buildInstalledModulesSelect({ tenant_id: tenantId });
      if (!selectRes.ok) {
        throw new ModuleInvalidInputError(selectRes.error.message);
      }
      const dbRes = await client.query(selectRes.value.sql, selectRes.value.values);
      const rows = rowsFrom<InstalledModuleDbRow>(dbRes);
      const mapped = mapRows(rows, recordFromRow);
      const result = [...mapped.items] as unknown as InstalledModuleRecord[] & {
        skippedCount?: number;
        skippedReasons?: readonly SkippedRow[];
      };
      if (mapped.skippedCount > 0) {
        result.skippedCount = mapped.skippedCount;
        result.skippedReasons = mapped.skippedReasons;
      }
      return Object.freeze(result);
    });
  }

  public async install(input: InstallModuleInput): Promise<InstalledModuleRecord> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ModuleInvalidInputError('Input must be an object');
    }

    const rec = input as unknown as Record<string, unknown>;

    const rawModuleId = rec.module_id;
    if (typeof rawModuleId !== 'string' || rawModuleId.trim() === '') {
      throw new ModuleInvalidInputError('module_id is required');
    }
    const moduleId = rawModuleId.trim();
    if (!MODULE_ID_RE.test(moduleId)) {
      throw new ModuleInvalidInputError('module_id has invalid format');
    }

    const rawServiceUrl = rec.service_url;
    const parseUrlRes = parseModuleServiceUrl(rawServiceUrl);
    if (!parseUrlRes.ok) {
      throw new ModuleInvalidInputError(parseUrlRes.error.message);
    }
    const serviceUrl = parseUrlRes.value.origin;

    const rawManifest = rec.manifest;
    if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
      throw new ModuleInvalidInputError('manifest is required and must be an object');
    }
    const manifestObj = rawManifest as Record<string, unknown>;

    const manifestWithDefaults: Record<string, unknown> = {
      name: typeof manifestObj.name === 'string' ? manifestObj.name : moduleId,
      dependencies: Array.isArray(manifestObj.dependencies) ? manifestObj.dependencies : [],
      permissions: Array.isArray(manifestObj.permissions) ? manifestObj.permissions : [],
      entities: Array.isArray(manifestObj.entities) ? manifestObj.entities : [],
      ...manifestObj,
    };
    if (manifestObj.id === undefined) {
      manifestWithDefaults.id = moduleId;
    }

    const rawPrefix = rec.api_prefix;
    if (rawPrefix !== undefined && rawPrefix !== null) {
      if (typeof rawPrefix !== 'string') {
        throw new ModuleInvalidInputError('api_prefix must be a string');
      }
      if (manifestWithDefaults.apiPrefix === undefined) {
        manifestWithDefaults.apiPrefix = rawPrefix;
      }
    }

    const context = getRequestContext();
    const tenantId = context.tenantId;

    return this.transaction.execute(async (client) => {
      const listQueryRes = buildInstalledModulesSelect({ tenant_id: tenantId });
      if (!listQueryRes.ok) {
        throw new ModuleInvalidInputError(listQueryRes.error.message);
      }
      const listDbRes = await client.query(listQueryRes.value.sql, listQueryRes.value.values);
      const currentRows = rowsFrom<InstalledModuleDbRow>(listDbRes);

      const table = {
        modules: [
          ...mapRows(currentRows, (r) => ({
            id: r.module_id,
            apiPrefix: r.api_prefix ?? '',
            state: (r.state ?? 'installed') as ModuleState,
          })).items,
        ],
      };

      const permissions: Array<{ permission: string; moduleId: string }> = [];
      for (const r of currentRows) {
        const m =
          r.manifest && typeof r.manifest === 'object'
            ? (r.manifest as Record<string, unknown>)
            : {};
        if (Array.isArray(m.permissions)) {
          for (const p of m.permissions) {
            if (typeof p === 'string') {
              permissions.push({ permission: p, moduleId: r.module_id });
            }
          }
        }
      }
      const registry = { permissions };

      const planRes = buildModuleInstallPlan(manifestWithDefaults, table, registry);
      if (!planRes.ok) {
        throw new ModuleInvalidInputError(planRes.error.message);
      }
      const plan = planRes.value;
      if (!plan.installable) {
        throw new ModuleInstallConflictError(plan.conflicts);
      }

      const finalApiPrefix =
        plan.apiPrefix !== ''
          ? plan.apiPrefix
          : typeof rawPrefix === 'string' && rawPrefix.trim() !== ''
            ? rawPrefix.trim()
            : null;

      const installedVersion =
        typeof manifestWithDefaults.version === 'string' ? manifestWithDefaults.version : '';

      const upsertSpec = {
        id: generateUlid(),
        tenant_id: tenantId,
        module_id: moduleId,
        service_url: serviceUrl,
        installed_version: installedVersion,
        api_prefix: finalApiPrefix,
        state: 'installed' as const,
        manifest: manifestWithDefaults,
        columns: [
          'id',
          'module_id',
          'installed_version',
          'service_url',
          'api_prefix',
          'state',
          'manifest',
        ],
        returning: [
          'id',
          'tenant_id',
          'module_id',
          'installed_version',
          'service_url',
          'api_prefix',
          'state',
          'manifest',
          'created_at',
          'updated_at',
        ] as const,
      };

      const upsertRes = buildInstalledModuleUpsert(upsertSpec);
      if (!upsertRes.ok) {
        throw new ModuleInvalidInputError(upsertRes.error.message);
      }

      let sql = upsertRes.value.sql;
      let values = [...upsertRes.value.values];
      if (
        sql.startsWith('INSERT INTO "installed_modules" ("tenant_id", "id"') &&
        values.length >= 2
      ) {
        sql = sql.replace(
          'INSERT INTO "installed_modules" ("tenant_id", "id"',
          'INSERT INTO "installed_modules" ("id", "tenant_id"',
        );
        const [tenantVal, idVal, ...restVals] = values;
        values = [idVal, tenantVal, ...restVals];
      }

      const upsertDbRes = await client.query(sql, values);
      const insertedRows = rowsFrom<InstalledModuleDbRow>(upsertDbRes);
      if (insertedRows.length === 0) {
        throw new ModuleInvalidInputError('Failed to record installed module');
      }
      return mapRow(insertedRows[0]!, recordFromRow);
    });
  }

  public async setState(input: SetModuleStateInput): Promise<InstalledModuleRecord> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ModuleInvalidInputError('Input must be an object');
    }

    const rec = input as unknown as Record<string, unknown>;

    const rawModuleId = rec.module_id;
    if (typeof rawModuleId !== 'string' || rawModuleId.trim() === '') {
      throw new ModuleInvalidInputError('module_id is required');
    }
    const moduleId = rawModuleId.trim();

    const rawState = rec.state;
    if (!isInstalledModuleState(rawState)) {
      throw new ModuleInvalidInputError('state must be one of installed, enabled, disabled');
    }
    const newState: InstalledModuleState = rawState;

    const context = getRequestContext();
    const tenantId = context.tenantId;

    return this.transaction.execute(async (client) => {
      const selectRes = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId,
      });
      if (!selectRes.ok) {
        throw new ModuleInvalidInputError(selectRes.error.message);
      }
      const selectDbRes = await client.query(selectRes.value.sql, selectRes.value.values);
      const existingRows = rowsFrom<InstalledModuleDbRow>(selectDbRes);
      if (existingRows.length === 0) {
        throw new NotFoundError();
      }
      const existing = existingRows[0]!;

      const upsertSpec = {
        id: existing.id,
        tenant_id: tenantId,
        module_id: moduleId,
        service_url: existing.service_url,
        installed_version: existing.installed_version,
        api_prefix: existing.api_prefix,
        state: newState,
        manifest: { ...(existing.manifest ?? {}) },
        columns: [
          'id',
          'module_id',
          'installed_version',
          'service_url',
          'api_prefix',
          'state',
          'manifest',
        ],
        updateColumns: ['state'],
        returning: [
          'id',
          'tenant_id',
          'module_id',
          'installed_version',
          'service_url',
          'api_prefix',
          'state',
          'manifest',
          'created_at',
          'updated_at',
        ] as const,
      };

      const upsertRes = buildInstalledModuleUpsert(upsertSpec);
      if (!upsertRes.ok) {
        throw new ModuleInvalidInputError(upsertRes.error.message);
      }

      let sql = upsertRes.value.sql;
      let values = [...upsertRes.value.values];
      if (
        sql.startsWith('INSERT INTO "installed_modules" ("tenant_id", "id"') &&
        values.length >= 2
      ) {
        sql = sql.replace(
          'INSERT INTO "installed_modules" ("tenant_id", "id"',
          'INSERT INTO "installed_modules" ("id", "tenant_id"',
        );
        const [tenantVal, idVal, ...restVals] = values;
        values = [idVal, tenantVal, ...restVals];
      }

      const updateDbRes = await client.query(sql, values);
      const updatedRows = rowsFrom<InstalledModuleDbRow>(updateDbRes);
      if (updatedRows.length === 0) {
        throw new NotFoundError();
      }
      return mapRow(updatedRows[0]!, recordFromRow);
    });
  }

  public async remove(input: RemoveModuleInput): Promise<InstalledModuleRecord> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ModuleInvalidInputError('Input must be an object');
    }

    const rec = input as unknown as Record<string, unknown>;

    const rawModuleId = rec.module_id;
    if (typeof rawModuleId !== 'string' || rawModuleId.trim() === '') {
      throw new ModuleInvalidInputError('module_id is required');
    }
    const moduleId = rawModuleId.trim();

    const context = getRequestContext();
    const tenantId = context.tenantId;

    return this.transaction.execute(async (client) => {
      const deleteRes = buildInstalledModuleDelete({
        tenant_id: tenantId,
        module_id: moduleId,
        returning: [
          'id',
          'tenant_id',
          'module_id',
          'installed_version',
          'service_url',
          'api_prefix',
          'state',
          'manifest',
          'created_at',
          'updated_at',
        ] as const,
      });
      if (!deleteRes.ok) {
        throw new ModuleInvalidInputError(deleteRes.error.message);
      }
      const deleteDbRes = await client.query(deleteRes.value.sql, deleteRes.value.values);
      const deletedRows = rowsFrom<InstalledModuleDbRow>(deleteDbRes);
      if (deletedRows.length === 0) {
        throw new NotFoundError();
      }
      return mapRow(deletedRows[0]!, recordFromRow);
    });
  }

  public async resolveServiceUrl(moduleId: string): Promise<string | undefined> {
    if (typeof moduleId !== 'string' || moduleId.trim() === '') {
      return undefined;
    }
    const context = getRequestContext();
    const tenantId = context.tenantId;

    return this.transaction.execute(async (client) => {
      const selectRes = buildInstalledModuleSelect({
        tenant_id: tenantId,
        module_id: moduleId.trim(),
      });
      if (!selectRes.ok) {
        return undefined;
      }
      const selectDbRes = await client.query(selectRes.value.sql, selectRes.value.values);
      const rows = rowsFrom<InstalledModuleDbRow>(selectDbRes);
      if (rows.length === 0) {
        return undefined;
      }
      const row = rows[0]!;
      if (row.state !== 'enabled') {
        return undefined;
      }
      return row.service_url;
    });
  }
}
