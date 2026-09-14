import { type Result, ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';

export interface ScopedSelectSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора; значение подставляется первым параметром. */
  readonly tenantColumn: string;
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
}

export interface ScopedSelect {
  readonly sql: string;
  /** Порядок параметров: сначала арендатор, затем whereEquals. */
  readonly parameterOrder: readonly string[];
}

export function buildScopedSelectQuery(_spec: unknown): Result<ScopedSelect, ValidationError> {
  throw new Error('не реализовано');
}
