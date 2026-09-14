import { type Result, ok, err, ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';
import { buildTenantScope } from './tenant-scope.js';
import { buildSelectQuery } from './select-query.js';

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

export function buildScopedSelectQuery(spec: unknown): Result<ScopedSelect, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (typeof s.tenantColumn !== 'string' || s.tenantColumn.trim().length === 0) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    if (s.whereEquals.includes(s.tenantColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
    }
  }

  const tenantScopeResult = buildTenantScope({
    column: s.tenantColumn,
    allowedColumns: s.allowedColumns,
    placeholderStart: 1,
  });
  if (!tenantScopeResult.ok) {
    return tenantScopeResult;
  }

  const whereEqualsForSelect: readonly string[] = [
    s.tenantColumn as string,
    ...((Array.isArray(s.whereEquals) ? s.whereEquals : []) as readonly string[]),
  ];

  const selectResult = buildSelectQuery({
    table: s.table as string,
    columns: s.columns as readonly string[],
    allowedColumns: s.allowedColumns as readonly string[],
    whereEquals: whereEqualsForSelect,
    ...(s.orderBy !== undefined && { orderBy: s.orderBy as readonly SortSpec[] }),
    ...(s.limit !== undefined && { limit: s.limit as number }),
    ...(s.offset !== undefined && { offset: s.offset as number }),
  });

  if (!selectResult.ok) {
    return selectResult;
  }

  const parameterOrder: readonly string[] = Object.freeze([
    s.tenantColumn,
    ...((Array.isArray(s.whereEquals) ? s.whereEquals : []) as readonly string[]),
  ]);

  const scopedSelect: ScopedSelect = Object.freeze({
    sql: selectResult.value,
    parameterOrder,
  });

  return ok(scopedSelect);
}
