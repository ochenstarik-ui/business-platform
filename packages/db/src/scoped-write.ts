import { type Result, ok, err, ValidationError } from '@krona/core';
import { buildTenantScope } from './tenant-scope.js';
import { buildInsertQuery, buildUpdateQuery, buildUpsertQuery } from './write-query.js';
import { buildDeleteQuery } from './delete-query.js';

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

type ScopedOperation = 'insert' | 'update' | 'delete' | 'upsert';

function mapScopedError(error: ValidationError, op: ScopedOperation): ValidationError {
  const details = error.details ?? {};
  const rawField = typeof details.field === 'string' ? details.field : undefined;
  const rawReason = typeof details.reason === 'string' ? details.reason : undefined;

  let field: ScopedWriteField = 'spec';

  if (rawField === 'identifier') {
    field = 'table';
  } else if (rawField === 'columns') {
    field = op === 'update' ? 'setColumns' : 'columns';
  } else if (rawField === 'where' || rawField === 'whereEquals') {
    field = 'whereEquals';
  } else if (rawField === 'column') {
    field = 'tenantColumn';
  } else if (rawField === 'options' || rawField === 'placeholderStart' || rawField === 'startIndex') {
    field = 'spec';
  } else if (rawField === 'set') {
    field = 'setColumns';
  } else if (
    rawField === 'table' ||
    rawField === 'conflictColumns' ||
    rawField === 'updateColumns' ||
    rawField === 'setColumns' ||
    rawField === 'returning' ||
    rawField === 'tenantColumn' ||
    rawField === 'allowedColumns' ||
    rawField === 'spec'
  ) {
    field = rawField;
  }

  let reason = rawReason;
  if (rawReason === 'field_not_allowed' || rawReason === 'unknown_column') {
    reason = 'column_not_allowed';
  }

  return new ValidationError({
    ...details,
    field,
    ...(reason !== undefined && { reason }),
  });
}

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

export function buildScopedUpdateQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (
    typeof s.tenantColumn !== 'string' ||
    s.tenantColumn.length === 0 ||
    s.tenantColumn !== s.tenantColumn.trim()
  ) {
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

  if (!s.setColumns || !Array.isArray(s.setColumns) || s.setColumns.length === 0) {
    return err(new ValidationError({ field: 'setColumns', reason: 'empty_columns' }));
  }

  if (s.setColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'setColumns', reason: 'tenant_column_immutable' }));
  }

  if (s.returning !== undefined && Array.isArray(s.returning) && s.returning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
  }

  const tenantScopeResult = buildTenantScope({
    column: s.tenantColumn,
    allowedColumns: s.allowedColumns,
    placeholderStart: s.setColumns.length + 1,
  });
  if (!tenantScopeResult.ok) {
    return err(mapScopedError(tenantScopeResult.error, 'update'));
  }

  const whereEqualsForUpdate: readonly string[] = [
    s.tenantColumn as string,
    ...((Array.isArray(s.whereEquals) ? s.whereEquals : []) as readonly string[]),
  ];

  const updateResult = buildUpdateQuery({
    table: s.table as string,
    columns: s.setColumns as readonly string[],
    allowedColumns: s.allowedColumns as readonly string[],
    whereEquals: whereEqualsForUpdate,
    ...(s.returning !== undefined && { returning: s.returning as readonly string[] }),
  });

  if (!updateResult.ok) {
    return err(mapScopedError(updateResult.error, 'update'));
  }

  const scopedWrite: ScopedWrite = Object.freeze({
    sql: updateResult.value.sql,
    parameterOrder: Object.freeze([...updateResult.value.parameterOrder]),
  });

  return ok(scopedWrite);
}

export function buildScopedDeleteQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (
    typeof s.tenantColumn !== 'string' ||
    s.tenantColumn.length === 0 ||
    s.tenantColumn !== s.tenantColumn.trim()
  ) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (!s.whereEquals || !Array.isArray(s.whereEquals) || s.whereEquals.length === 0) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'required' }));
  }

  if (s.whereEquals.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
  }

  if (s.returning !== undefined && Array.isArray(s.returning) && s.returning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
  }

  const tenantScopeResult = buildTenantScope({
    column: s.tenantColumn,
    allowedColumns: s.allowedColumns,
    placeholderStart: 1,
  });
  if (!tenantScopeResult.ok) {
    return err(mapScopedError(tenantScopeResult.error, 'delete'));
  }

  const whereEqualsForDelete: readonly string[] = [
    s.tenantColumn as string,
    ...(s.whereEquals as readonly string[]),
  ];

  const deleteResult = buildDeleteQuery({
    table: s.table as string,
    allowedColumns: s.allowedColumns as readonly string[],
    whereEquals: whereEqualsForDelete,
    ...(s.returning !== undefined && { returning: s.returning as readonly string[] }),
  });

  if (!deleteResult.ok) {
    return err(mapScopedError(deleteResult.error, 'delete'));
  }

  const scopedWrite: ScopedWrite = Object.freeze({
    sql: deleteResult.value.sql,
    parameterOrder: Object.freeze([...deleteResult.value.parameterOrder]),
  });

  return ok(scopedWrite);
}

export function buildScopedInsertQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (
    typeof s.tenantColumn !== 'string' ||
    s.tenantColumn.length === 0 ||
    s.tenantColumn !== s.tenantColumn.trim()
  ) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (!s.columns || !Array.isArray(s.columns) || s.columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  if (s.columns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'columns', reason: 'tenant_column_duplicated' }));
  }

  if (s.returning !== undefined && Array.isArray(s.returning) && s.returning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
  }

  const allColumns: readonly string[] = [
    s.tenantColumn as string,
    ...(s.columns as readonly string[]),
  ];

  const insertResult = buildInsertQuery({
    table: s.table as string,
    columns: allColumns,
    allowedColumns: s.allowedColumns as readonly string[],
    ...(s.returning !== undefined && { returning: s.returning as readonly string[] }),
  });

  if (!insertResult.ok) {
    return err(mapScopedError(insertResult.error, 'insert'));
  }

  const scopedWrite: ScopedWrite = Object.freeze({
    sql: insertResult.value.sql,
    parameterOrder: Object.freeze([...insertResult.value.parameterOrder]),
  });

  return ok(scopedWrite);
}

export function buildScopedUpsertQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  if (
    typeof s.tenantColumn !== 'string' ||
    s.tenantColumn.length === 0 ||
    s.tenantColumn !== s.tenantColumn.trim()
  ) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (!s.columns || !Array.isArray(s.columns) || s.columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  if (s.columns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'columns', reason: 'tenant_column_duplicated' }));
  }

  if (s.conflictColumns !== undefined && !Array.isArray(s.conflictColumns)) {
    return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
  }

  if (!s.conflictColumns || s.conflictColumns.length === 0) {
    return err(new ValidationError({ field: 'conflictColumns', reason: 'empty_columns' }));
  }

  if (!s.conflictColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'conflictColumns', reason: 'tenant_column_required' }));
  }

  if (!s.updateColumns || !Array.isArray(s.updateColumns)) {
    return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
  }

  if (s.updateColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'updateColumns', reason: 'tenant_column_immutable' }));
  }

  if (s.returning !== undefined && Array.isArray(s.returning) && s.returning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
  }

  const allColumns: readonly string[] = [
    s.tenantColumn as string,
    ...(s.columns as readonly string[]),
  ];

  const upsertResult = buildUpsertQuery({
    table: s.table as string,
    columns: allColumns,
    conflictColumns: s.conflictColumns as readonly string[],
    updateColumns: s.updateColumns as readonly string[],
    allowedColumns: s.allowedColumns as readonly string[],
    ...(s.returning !== undefined && { returning: s.returning as readonly string[] }),
  });

  if (!upsertResult.ok) {
    return err(mapScopedError(upsertResult.error, 'upsert'));
  }

  const scopedWrite: ScopedWrite = Object.freeze({
    sql: upsertResult.value.sql,
    parameterOrder: Object.freeze([...upsertResult.value.parameterOrder]),
  });

  return ok(scopedWrite);
}
