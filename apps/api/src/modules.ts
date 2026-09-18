import { NotFoundError, permission } from '@krona/core';
import { requirePermission } from './authorization.js';
import { type RequestContext } from './request-context.js';
import { ApplicationTransaction } from './transaction.js';

export const INSTALLED_MODULE_STATES = Object.freeze([
  'installed',
  'enabled',
  'disabled',
] as const);

export type InstalledModuleState = (typeof INSTALLED_MODULE_STATES)[number];

export function isInstalledModuleState(value: unknown): value is InstalledModuleState {
  return (
    typeof value === 'string' &&
    (INSTALLED_MODULE_STATES as readonly string[]).includes(value)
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

export const READ_MODULES = {
  anyOf: [permission('settings:read'), permission('organization:read')],
} as const;

export const MODULE_PERMISSIONS = Object.freeze({
  read: READ_MODULES,
} as const);
export const MODULES_PERMISSIONS = MODULE_PERMISSIONS;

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

export class ModulesService {
  public constructor(private readonly transaction: ApplicationTransaction) {}

  public async list(): Promise<readonly InstalledModuleRecord[]> {
    throw new Error('не реализовано');
  }

  public async install(_input: InstallModuleInput): Promise<InstalledModuleRecord> {
    throw new Error('не реализовано');
  }

  public async setState(_input: SetModuleStateInput): Promise<InstalledModuleRecord> {
    throw new Error('не реализовано');
  }

  public async remove(_input: RemoveModuleInput): Promise<InstalledModuleRecord> {
    throw new Error('не реализовано');
  }

  public async resolveServiceUrl(_moduleId: string): Promise<string | undefined> {
    throw new Error('не реализовано');
  }
}
