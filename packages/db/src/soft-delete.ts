import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildTenantScope } from './tenant-scope.js';
import { buildWhereEquals } from './where-equals.js';

export interface SoftDeleteSpec {
  readonly table: string;
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  /** Колонка отметки удаления, обычно 'deleted_at'. ОБЯЗАТЕЛЬНО. */
  readonly deletedAtColumn: string;
  /** ОБЯЗАТЕЛЬНО и непусто — как у жёсткого удаления. */
  readonly whereEquals: readonly string[];
  readonly returning?: readonly string[];
}

export interface SoftDelete {
  readonly sql: string;
  /** Порядок: отметка времени, затем арендатор, затем условия. */
  readonly parameterOrder: readonly string[];
}

export function buildSoftDeleteQuery(spec: unknown): Result<SoftDelete, ValidationError> {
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

  if (
    typeof s.deletedAtColumn !== 'string' ||
    s.deletedAtColumn.length === 0 ||
    s.deletedAtColumn !== s.deletedAtColumn.trim()
  ) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  if (!Array.isArray(s.allowedColumns) || !s.allowedColumns.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'tenantColumn', reason: 'column_not_allowed' }));
  }

  if (!s.allowedColumns.includes(s.deletedAtColumn)) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'column_not_allowed' }));
  }

  if (!s.whereEquals || !Array.isArray(s.whereEquals) || s.whereEquals.length === 0) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'required' }));
  }

  if (s.whereEquals.includes(s.deletedAtColumn)) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'deleted_at_in_where' }));
  }

  if (s.whereEquals.includes(s.tenantColumn)) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
  }

  let returningClause = '';
  if (s.returning !== undefined) {
    if (!Array.isArray(s.returning)) {
      return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
    }
    if (s.returning.length === 0) {
      return err(new ValidationError({ field: 'returning', reason: 'empty_returning' }));
    }
    const seenReturning = new Set<string>();
    const quotedReturning: string[] = [];
    for (let i = 0; i < s.returning.length; i++) {
      const col = s.returning[i];
      if (typeof col !== 'string' || !s.allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'returning', reason: 'field_not_allowed' }));
      }
      if (seenReturning.has(col)) {
        return err(new ValidationError({ field: 'returning', reason: 'duplicate_column' }));
      }
      seenReturning.add(col);
      const quoteCol = quoteIdentifier(col);
      if (!quoteCol.ok) {
        return quoteCol;
      }
      quotedReturning.push(quoteCol.value);
    }
    returningClause = ` RETURNING ${quotedReturning.join(', ')}`;
  }

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  const deletedAtQuote = quoteIdentifier(s.deletedAtColumn);
  if (!deletedAtQuote.ok) {
    return deletedAtQuote;
  }

  const tenantScopeResult = buildTenantScope({
    column: s.tenantColumn,
    allowedColumns: s.allowedColumns,
    placeholderStart: 2,
  });
  if (!tenantScopeResult.ok) {
    return tenantScopeResult;
  }

  const whereColumns: readonly string[] = [
    s.tenantColumn,
    ...(s.whereEquals as readonly string[]),
  ];

  const whereResult = buildWhereEquals(whereColumns, s.allowedColumns, 2);
  if (!whereResult.ok) {
    if (whereResult.error.details?.field === 'where') {
      return err(new ValidationError({ field: 'whereEquals', reason: whereResult.error.details.reason }));
    }
    return whereResult;
  }

  const sql = `UPDATE ${tableResult.value} SET ${deletedAtQuote.value} = $1 ${whereResult.value}${returningClause}`;

  const parameterOrder = Object.freeze([
    s.deletedAtColumn,
    s.tenantColumn,
    ...(s.whereEquals as readonly string[]),
  ]);

  return ok(
    Object.freeze({
      sql,
      parameterOrder,
    }),
  );
}
