import {
  type Result,
  ValidationError,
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
  readonly tenant_id: string;
  readonly module_id: string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly [key: string]: unknown;
}

export interface InstalledModulesSelectSpec {
  readonly tenant_id: string;
  readonly state?: InstalledModuleState | string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
  readonly [key: string]: unknown;
}

export interface InstalledModuleUpsertSpec {
  readonly tenant_id: string;
  readonly module_id: string;
  readonly service_url: string;
  readonly installed_version?: string;
  readonly api_prefix?: string | null;
  readonly state?: InstalledModuleState | string;
  readonly manifest?: Readonly<Record<string, unknown>>;
  readonly id?: string;
  readonly created_at?: string | Date | number;
  readonly updated_at?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly conflictColumns?: readonly string[];
  readonly updateColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface InstalledModuleDeleteSpec {
  readonly tenant_id: string;
  readonly module_id: string;
  readonly table?: string;
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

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
