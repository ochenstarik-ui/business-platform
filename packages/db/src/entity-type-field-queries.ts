import { type Result, type ValidationError } from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';
import { type SortSpec } from './order-by.js';

export const ENTITY_TYPES_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'slug',
  'name',
  'is_system',
  'created_at',
  'updated_at',
] as const);

export const FIELD_DEFINITIONS_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'entity_type_id',
  'key',
  'field_type',
  'is_required',
  'validation_rules',
  'label',
  'created_at',
  'updated_at',
] as const);

export interface EntityTypeSelectSpec {
  readonly tenantId: string;
  readonly id?: string;
  readonly slug?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
  readonly [key: string]: unknown;
}

export interface FieldDefinitionSelectSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly key?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
  readonly [key: string]: unknown;
}

export interface FieldDefinitionInsertSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly key: string;
  readonly fieldType: string;
  readonly isRequired?: boolean;
  readonly validationRules?: Readonly<Record<string, unknown>>;
  readonly id?: string;
  readonly label?: string;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly columns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface FieldDefinitionUpdateSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly key?: string;
  readonly fieldType?: string;
  readonly isRequired?: boolean;
  readonly validationRules?: Readonly<Record<string, unknown>>;
  readonly label?: string;
  readonly whereEquals?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export function buildEntityTypeSelect(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildFieldDefinitionSelect(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildFieldDefinitionInsert(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildFieldDefinitionUpdate(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
