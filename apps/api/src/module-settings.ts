import {
  type Ulid,
  generateUlid,
  permission,
} from '@krona/core';
import {
  type NormalizedSettingsSchema,
  type SettingsValue,
} from '@krona/config';
import { type BlockManifest } from '@krona/contracts';

import { type ModuleHost } from './module-host.js';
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
  public constructor(
    transactionOrOptions: ApplicationTransaction | ModuleSettingsServiceOptions,
    manifests?: ModuleSettingsManifests,
    createAuditId: () => Ulid = generateUlid,
  ) {
    void transactionOrOptions;
    void manifests;
    void createAuditId;
  }

  public static fromPool(
    pool: SqlPool,
    manifests?: ModuleSettingsManifests,
    createAuditId?: () => Ulid,
  ): ModuleSettingsService {
    return new ModuleSettingsService(new ApplicationTransaction(pool), manifests, createAuditId);
  }

  public async getSchema(_moduleId: string): Promise<NormalizedSettingsSchema> {
    throw new Error('не реализовано');
  }

  public async getSettingsSchema(moduleId: string): Promise<NormalizedSettingsSchema> {
    return this.getSchema(moduleId);
  }

  public async getValues(_moduleId: string): Promise<Record<string, SettingsValue>> {
    throw new Error('не реализовано');
  }

  public async getSettingsValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.getValues(moduleId);
  }

  public async get(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.getValues(moduleId);
  }

  public async saveValues(
    _moduleId: string,
    _values: unknown,
  ): Promise<Record<string, SettingsValue>> {
    throw new Error('не реализовано');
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

  public async resetValues(_moduleId: string): Promise<Record<string, SettingsValue>> {
    throw new Error('не реализовано');
  }

  public async resetSettingsValues(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.resetValues(moduleId);
  }

  public async reset(moduleId: string): Promise<Record<string, SettingsValue>> {
    return this.resetValues(moduleId);
  }
}
