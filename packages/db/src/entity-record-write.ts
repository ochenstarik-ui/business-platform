import { type Result, ValidationError } from '@krona/core';

export interface EntityRecordWrite {
  readonly sql: string;
  readonly values: readonly unknown[];
}

export interface EntityRecordInsertSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly customFields?: Readonly<Record<string, unknown>>;
  readonly systemColumns?: Readonly<Record<string, unknown>>;
  readonly columns?: Readonly<Record<string, unknown>>;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface EntityRecordUpdateSpec {
  readonly tenantId: string;
  readonly entityTypeId?: string;
  readonly id: string;
  readonly recordId?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly customFields?: Readonly<Record<string, unknown>>;
  readonly systemColumns?: Readonly<Record<string, unknown>>;
  readonly columns?: Readonly<Record<string, unknown>>;
  readonly whereEquals?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export function buildEntityRecordInsert(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildEntityRecordUpdate(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
