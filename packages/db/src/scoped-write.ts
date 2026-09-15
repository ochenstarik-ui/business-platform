import { type Result, ValidationError } from '@krona/core';

export type ScopedWriteField =
  | 'table'
  | 'columns'
  | 'conflictColumns'
  | 'updateColumns'
  | 'setColumns'
  | 'whereEquals'
  | 'returning'
  | 'tenantColumn'
  | 'allowedColumns'
  | 'spec';

export interface ScopedInsertSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  readonly returning?: readonly string[];
}

export interface ScopedUpdateSpec {
  readonly table: string;
  readonly setColumns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  readonly whereEquals?: readonly string[];
  readonly returning?: readonly string[];
}

export interface ScopedDeleteSpec {
  readonly table: string;
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО и непусто — см. требование 4. */
  readonly whereEquals: readonly string[];
  readonly returning?: readonly string[];
}

export interface ScopedUpsertSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly conflictColumns: readonly string[];
  readonly updateColumns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  readonly returning?: readonly string[];
}

export interface ScopedWrite {
  readonly sql: string;
  readonly parameterOrder: readonly string[];
}

export function buildScopedUpdateQuery(_spec: unknown): Result<ScopedWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildScopedDeleteQuery(_spec: unknown): Result<ScopedWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildScopedInsertQuery(_spec: unknown): Result<ScopedWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildScopedUpsertQuery(_spec: unknown): Result<ScopedWrite, ValidationError> {
  throw new Error('не реализовано');
}
