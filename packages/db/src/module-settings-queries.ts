import {
  type Result,
  type ValidationError,
} from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';

export const MODULE_SETTINGS_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'module_id',
  'values',
  'created_at',
  'updated_at',
] as const);

export interface ModuleSettingsSelectSpec {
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

export interface ModuleSettingsUpsertSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly values: Readonly<Record<string, unknown>>;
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

export interface ModuleSettingsDeleteSpec {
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

export function buildModuleSettingsSelect(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildModuleSettingsUpsert(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildModuleSettingsDelete(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
