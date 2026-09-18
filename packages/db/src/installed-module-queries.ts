import {
  type Result,
  type ValidationError,
} from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';

export const INSTALLED_MODULES_SYSTEM_COLUMNS = Object.freeze([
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
] as const);

export type InstalledModuleSystemColumn = typeof INSTALLED_MODULES_SYSTEM_COLUMNS[number];

export const INSTALLED_MODULE_STATES = Object.freeze([
  'installed',
  'enabled',
  'disabled',
] as const);

export type InstalledModuleState = typeof INSTALLED_MODULE_STATES[number];

export interface InstalledModuleSelectSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly [key: string]: unknown;
}

export interface InstalledModulesSelectSpec {
  readonly tenantId: string;
  readonly state?: InstalledModuleState | string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
  readonly [key: string]: unknown;
}

export interface InstalledModuleUpsertSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly serviceUrl: string;
  readonly installedVersion?: string;
  readonly version?: string;
  readonly serviceAddress?: string;
  readonly apiPrefix?: string | null;
  readonly pathPrefix?: string | null;
  readonly state?: InstalledModuleState | string;
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly id?: string;
  readonly createdAt?: string | Date | number;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly conflictColumns?: readonly string[];
  readonly updateColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface InstalledModuleDeleteSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly table?: string;
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export type ModuleRegistrySelectSpec = InstalledModuleSelectSpec;
export type ModuleRegistrySelectAllSpec = InstalledModulesSelectSpec;
export type ModuleRegistryUpsertSpec = InstalledModuleUpsertSpec;
export type ModuleRegistryDeleteSpec = InstalledModuleDeleteSpec;

export function buildInstalledModuleSelect(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildInstalledModulesSelect(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildInstalledModuleUpsert(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildInstalledModuleDelete(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export const buildInstalledModuleSelectAll = buildInstalledModulesSelect;
export const buildModuleRegistrySelect = buildInstalledModuleSelect;
export const buildModuleRegistrySelectAll = buildInstalledModulesSelect;
export const buildModuleRegistryUpsert = buildInstalledModuleUpsert;
export const buildModuleRegistryDelete = buildInstalledModuleDelete;
