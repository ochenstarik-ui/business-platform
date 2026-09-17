import { type Result, type ValidationError } from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';
import { type EntityRecordFilter } from './entity-record-select.js';

export interface EntityRecordCountSpec {
  readonly entityTypeId: string;
  readonly tenantId: string;
  readonly customFieldKeys?: readonly string[];
  readonly filters?: readonly EntityRecordFilter[];
  readonly includeDeleted?: boolean;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly [key: string]: unknown;
}

export interface EntityRecordDeleteSpec {
  readonly entityTypeId: string;
  readonly tenantId: string;
  readonly id: string;
  readonly recordId?: string;
  readonly deletedAt?: unknown;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export function buildEntityRecordCount(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildEntityRecordDelete(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
