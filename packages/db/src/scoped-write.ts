import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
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

function resolveIdentifierField(
  error: ValidationError,
  op: ScopedOperation,
  spec: Record<string, unknown>,
): ScopedWriteField {
  const reason = error.details?.reason;

  // 1. Check table
  try {
    const table = spec.table;
    if (typeof table === 'string') {
      const q = quoteQualifiedIdentifier(table);
      if (!q.ok && (reason === undefined || q.error.details?.reason === reason)) {
        return 'table';
      }
    } else if (table !== undefined) {
      return 'table';
    }
  } catch {
    return 'table';
  }

  // 2. Check tenantColumn
  try {
    const tenant = spec.tenantColumn;
    if (typeof tenant === 'string') {
      const q = quoteIdentifier(tenant);
      if (!q.ok && (reason === undefined || q.error.details?.reason === reason)) {
        return 'tenantColumn';
      }
    }
  } catch {
    // ignore
  }

  // 3. Check operation-specific column lists
  const candidateKeys: { field: ScopedWriteField; key: string }[] =
    op === 'insert'
      ? [
          { field: 'columns', key: 'columns' },
          { field: 'returning', key: 'returning' },
        ]
      : op === 'update'
        ? [
            { field: 'setColumns', key: 'setColumns' },
            { field: 'returning', key: 'returning' },
            { field: 'whereEquals', key: 'whereEquals' },
          ]
        : op === 'delete'
          ? [
              { field: 'whereEquals', key: 'whereEquals' },
              { field: 'returning', key: 'returning' },
            ]
          : [
              // upsert
              { field: 'columns', key: 'columns' },
              { field: 'conflictColumns', key: 'conflictColumns' },
              { field: 'updateColumns', key: 'updateColumns' },
              { field: 'returning', key: 'returning' },
            ];

  for (const { field, key } of candidateKeys) {
    try {
      const val = spec[key];
      if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === 'string') {
            const q = quoteIdentifier(item);
            if (!q.ok && (reason === undefined || q.error.details?.reason === reason)) {
              return field;
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  // Fallback defaults if reason didn't match
  if (op === 'update') return 'setColumns';
  if (op === 'delete') return 'whereEquals';
  return 'columns';
}

function mapScopedError(
  error: ValidationError,
  op: ScopedOperation,
  spec?: Record<string, unknown>,
): ValidationError {
  const details = error.details ?? {};
  const rawField = typeof details.field === 'string' ? details.field : undefined;
  const rawReason = typeof details.reason === 'string' ? details.reason : undefined;

  let field: ScopedWriteField = 'spec';

  if (rawField === 'identifier') {
    if (spec) {
      field = resolveIdentifierField(error, op, spec);
    } else {
      field = 'table';
    }
  } else if (rawField === 'columns') {
    field = op === 'update' ? 'setColumns' : 'columns';
  } else if (rawField === 'where' || rawField === 'whereEquals') {
    field = 'whereEquals';
  } else if (rawField === 'column') {
    field = 'tenantColumn';
  } else if (
    rawField === 'options' ||
    rawField === 'placeholderStart' ||
    rawField === 'startIndex'
  ) {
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

function safeExtract(
  spec: Record<string, unknown>,
  keys: string[],
): Result<Record<string, unknown>, ValidationError> {
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    try {
      result[key] = spec[key];
    } catch {
      return err(new ValidationError({ field: key, reason: 'invalid_type' }));
    }
  }
  return ok(result);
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
  try {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
    }

    const s = spec as Record<string, unknown>;
    const extRes = safeExtract(s, [
      'table',
      'tenantColumn',
      'allowedColumns',
      'setColumns',
      'whereEquals',
      'returning',
    ]);
    if (!extRes.ok) return err(extRes.error);
    const ext = extRes.value;

    if (
      typeof ext.tenantColumn !== 'string' ||
      ext.tenantColumn.length === 0 ||
      ext.tenantColumn !== ext.tenantColumn.trim()
    ) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
    }

    if (!Array.isArray(ext.allowedColumns) || !ext.allowedColumns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
    }

    if (ext.whereEquals !== undefined) {
      if (!Array.isArray(ext.whereEquals)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
      }
      if (ext.whereEquals.includes(ext.tenantColumn)) {
        return err(
          new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }),
        );
      }
    }

    if (!ext.setColumns || !Array.isArray(ext.setColumns) || ext.setColumns.length === 0) {
      return err(new ValidationError({ field: 'setColumns', reason: 'empty_columns' }));
    }

    if (ext.setColumns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'setColumns', reason: 'tenant_column_immutable' }));
    }

    if (ext.returning !== undefined && Array.isArray(ext.returning) && ext.returning.length === 0) {
      return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
    }

    if (typeof ext.table !== 'string') {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }

    const tenantScopeResult = buildTenantScope({
      column: ext.tenantColumn,
      allowedColumns: ext.allowedColumns,
      placeholderStart: ext.setColumns.length + 1,
    });
    if (!tenantScopeResult.ok) {
      return err(mapScopedError(tenantScopeResult.error, 'update', ext));
    }

    const whereEqualsForUpdate: readonly string[] = [
      ext.tenantColumn,
      ...((Array.isArray(ext.whereEquals) ? ext.whereEquals : []) as readonly string[]),
    ];

    const updateResult = buildUpdateQuery({
      table: ext.table,
      columns: ext.setColumns as readonly string[],
      allowedColumns: ext.allowedColumns as readonly string[],
      whereEquals: whereEqualsForUpdate,
      ...(ext.returning !== undefined && { returning: ext.returning as readonly string[] }),
    });

    if (!updateResult.ok) {
      return err(mapScopedError(updateResult.error, 'update', ext));
    }

    const scopedWrite: ScopedWrite = Object.freeze({
      sql: updateResult.value.sql,
      parameterOrder: Object.freeze([...updateResult.value.parameterOrder]),
    });

    return ok(scopedWrite);
  } catch (error) {
    if (error instanceof ValidationError) {
      return err(error);
    }
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }
}

export function buildScopedDeleteQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  try {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
    }

    const s = spec as Record<string, unknown>;
    const extRes = safeExtract(s, [
      'table',
      'tenantColumn',
      'allowedColumns',
      'whereEquals',
      'returning',
    ]);
    if (!extRes.ok) return err(extRes.error);
    const ext = extRes.value;

    if (
      typeof ext.tenantColumn !== 'string' ||
      ext.tenantColumn.length === 0 ||
      ext.tenantColumn !== ext.tenantColumn.trim()
    ) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
    }

    if (!Array.isArray(ext.allowedColumns) || !ext.allowedColumns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
    }

    if (!ext.whereEquals || !Array.isArray(ext.whereEquals) || ext.whereEquals.length === 0) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'required' }));
    }

    if (ext.whereEquals.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
    }

    if (ext.returning !== undefined && Array.isArray(ext.returning) && ext.returning.length === 0) {
      return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
    }

    if (typeof ext.table !== 'string') {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }

    const tenantScopeResult = buildTenantScope({
      column: ext.tenantColumn,
      allowedColumns: ext.allowedColumns,
      placeholderStart: 1,
    });
    if (!tenantScopeResult.ok) {
      return err(mapScopedError(tenantScopeResult.error, 'delete', ext));
    }

    const whereEqualsForDelete: readonly string[] = [
      ext.tenantColumn,
      ...(ext.whereEquals as readonly string[]),
    ];

    const deleteResult = buildDeleteQuery({
      table: ext.table,
      allowedColumns: ext.allowedColumns as readonly string[],
      whereEquals: whereEqualsForDelete,
      ...(ext.returning !== undefined && { returning: ext.returning as readonly string[] }),
    });

    if (!deleteResult.ok) {
      return err(mapScopedError(deleteResult.error, 'delete', ext));
    }

    const scopedWrite: ScopedWrite = Object.freeze({
      sql: deleteResult.value.sql,
      parameterOrder: Object.freeze([...deleteResult.value.parameterOrder]),
    });

    return ok(scopedWrite);
  } catch (error) {
    if (error instanceof ValidationError) {
      return err(error);
    }
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }
}

export function buildScopedInsertQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  try {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
    }

    const s = spec as Record<string, unknown>;
    const extRes = safeExtract(s, [
      'table',
      'tenantColumn',
      'allowedColumns',
      'columns',
      'returning',
    ]);
    if (!extRes.ok) return err(extRes.error);
    const ext = extRes.value;

    if (
      typeof ext.tenantColumn !== 'string' ||
      ext.tenantColumn.length === 0 ||
      ext.tenantColumn !== ext.tenantColumn.trim()
    ) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
    }

    if (!Array.isArray(ext.allowedColumns) || !ext.allowedColumns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
    }

    if (!ext.columns || !Array.isArray(ext.columns) || ext.columns.length === 0) {
      return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
    }

    if (ext.columns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'columns', reason: 'tenant_column_duplicated' }));
    }

    if (ext.returning !== undefined && Array.isArray(ext.returning) && ext.returning.length === 0) {
      return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
    }

    if (typeof ext.table !== 'string') {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }

    const allColumns: readonly string[] = [ext.tenantColumn, ...(ext.columns as readonly string[])];

    const insertResult = buildInsertQuery({
      table: ext.table,
      columns: allColumns,
      allowedColumns: ext.allowedColumns as readonly string[],
      ...(ext.returning !== undefined && { returning: ext.returning as readonly string[] }),
    });

    if (!insertResult.ok) {
      return err(mapScopedError(insertResult.error, 'insert', ext));
    }

    const scopedWrite: ScopedWrite = Object.freeze({
      sql: insertResult.value.sql,
      parameterOrder: Object.freeze([...insertResult.value.parameterOrder]),
    });

    return ok(scopedWrite);
  } catch (error) {
    if (error instanceof ValidationError) {
      return err(error);
    }
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }
}

export function buildScopedUpsertQuery(spec: unknown): Result<ScopedWrite, ValidationError> {
  try {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
      return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
    }

    const s = spec as Record<string, unknown>;
    const extRes = safeExtract(s, [
      'table',
      'tenantColumn',
      'allowedColumns',
      'columns',
      'conflictColumns',
      'updateColumns',
      'returning',
    ]);
    if (!extRes.ok) return err(extRes.error);
    const ext = extRes.value;

    if (
      typeof ext.tenantColumn !== 'string' ||
      ext.tenantColumn.length === 0 ||
      ext.tenantColumn !== ext.tenantColumn.trim()
    ) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'required' }));
    }

    if (!Array.isArray(ext.allowedColumns) || !ext.allowedColumns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
    }

    if (!ext.columns || !Array.isArray(ext.columns) || ext.columns.length === 0) {
      return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
    }

    if (ext.columns.includes(ext.tenantColumn)) {
      return err(new ValidationError({ field: 'columns', reason: 'tenant_column_duplicated' }));
    }

    if (ext.conflictColumns !== undefined && !Array.isArray(ext.conflictColumns)) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
    }

    if (!ext.conflictColumns || ext.conflictColumns.length === 0) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'empty_columns' }));
    }

    if (!ext.conflictColumns.includes(ext.tenantColumn)) {
      return err(
        new ValidationError({ field: 'conflictColumns', reason: 'tenant_column_required' }),
      );
    }

    if (!ext.updateColumns || !Array.isArray(ext.updateColumns)) {
      return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
    }

    if (ext.updateColumns.includes(ext.tenantColumn)) {
      return err(
        new ValidationError({ field: 'updateColumns', reason: 'tenant_column_immutable' }),
      );
    }

    if (ext.returning !== undefined && Array.isArray(ext.returning) && ext.returning.length === 0) {
      return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
    }

    if (typeof ext.table !== 'string') {
      return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
    }

    const allColumns: readonly string[] = [ext.tenantColumn, ...(ext.columns as readonly string[])];

    const upsertResult = buildUpsertQuery({
      table: ext.table,
      columns: allColumns,
      conflictColumns: ext.conflictColumns as readonly string[],
      updateColumns: ext.updateColumns as readonly string[],
      allowedColumns: ext.allowedColumns as readonly string[],
      ...(ext.returning !== undefined && { returning: ext.returning as readonly string[] }),
    });

    if (!upsertResult.ok) {
      return err(mapScopedError(upsertResult.error, 'upsert', ext));
    }

    const scopedWrite: ScopedWrite = Object.freeze({
      sql: upsertResult.value.sql,
      parameterOrder: Object.freeze([...upsertResult.value.parameterOrder]),
    });

    return ok(scopedWrite);
  } catch (error) {
    if (error instanceof ValidationError) {
      return err(error);
    }
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }
}
