import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildOrderByClause, type SortSpec } from './order-by.js';
import { buildLimitOffsetClause } from './limit-offset.js';
import { buildWhereEquals } from './where-equals.js';
import { buildTenantScope } from './tenant-scope.js';

export interface ScopedSelectSpec {
  readonly table: string;
  readonly columns: readonly string[];
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора; значение подставляется первым параметром. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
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

  if (
    typeof s.deletedAtColumn !== 'string' ||
    s.deletedAtColumn.length === 0 ||
    s.deletedAtColumn !== s.deletedAtColumn.trim()
  ) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'required' }));
  }

  if (!s.allowedColumns.includes(s.deletedAtColumn)) {
    return err(new ValidationError({ field: 'deletedAtColumn', reason: 'column_not_allowed' }));
  }

  if (s.includeDeleted !== undefined && typeof s.includeDeleted !== 'boolean') {
    return err(new ValidationError({ field: 'includeDeleted', reason: 'invalid_type' }));
  }

  if (s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    if (s.whereEquals.includes(s.tenantColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'tenant_column_duplicated' }));
    }
    if (s.whereEquals.includes(s.deletedAtColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'deleted_at_in_where' }));
    }

    if (s.whereEquals.length > 0) {
      const allowedSet = new Set(s.allowedColumns as readonly string[]);
      const seen = new Set<string>();

      for (let i = 0; i < s.whereEquals.length; i++) {
        const col = s.whereEquals[i];
        if (typeof col !== 'string' || !allowedSet.has(col)) {
          return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
        }
        if (seen.has(col)) {
          return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
        }
        seen.add(col);
      }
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

  const deletedAtQuote = quoteIdentifier(s.deletedAtColumn);
  if (!deletedAtQuote.ok) {
    return deletedAtQuote;
  }

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  if (!s.columns || !Array.isArray(s.columns) || s.columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  const allowedSet = new Set(s.allowedColumns as readonly string[]);
  const seenColumns = new Set<string>();
  const quotedColumns: string[] = [];

  for (let i = 0; i < s.columns.length; i++) {
    const col = s.columns[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'field_not_allowed' }));
    }

    if (seenColumns.has(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'duplicate_column' }));
    }
    seenColumns.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }
    quotedColumns.push(quoteResult.value);
  }

  let whereEqualsClause = '';
  if (s.whereEquals !== undefined && s.whereEquals.length > 0) {
    const whereResult = buildWhereEquals(
      s.whereEquals as readonly string[],
      s.allowedColumns as readonly string[],
      2,
    );
    if (!whereResult.ok) {
      return whereResult;
    }
    whereEqualsClause = whereResult.value.slice(6);
  }

  let orderByClause = '';
  if (s.orderBy !== undefined) {
    const orderResult = buildOrderByClause(
      s.orderBy as readonly SortSpec[],
      s.allowedColumns as readonly string[],
    );
    if (!orderResult.ok) {
      return orderResult;
    }
    orderByClause = orderResult.value;
  }

  let limitOffsetClause = '';
  if (s.limit !== undefined || s.offset !== undefined) {
    const offset = s.offset === undefined ? 0 : (s.offset as number);
    const limitResult = buildLimitOffsetClause(s.limit as number, offset);
    if (!limitResult.ok) {
      return limitResult;
    }
    limitOffsetClause = limitResult.value;
  }

  const conditions: string[] = [tenantScopeResult.value.clause];

  if (s.includeDeleted !== true) {
    conditions.push(`${deletedAtQuote.value} IS NULL`);
  }

  if (whereEqualsClause.length > 0) {
    conditions.push(whereEqualsClause);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const parts = [`SELECT ${quotedColumns.join(', ')} FROM ${tableResult.value}`, whereClause];
  if (orderByClause.length > 0) {
    parts.push(orderByClause);
  }
  if (limitOffsetClause.length > 0) {
    parts.push(limitOffsetClause);
  }

  const sql = parts.join(' ');

  const parameterOrder: readonly string[] = Object.freeze([
    s.tenantColumn as string,
    ...((Array.isArray(s.whereEquals) ? s.whereEquals : []) as readonly string[]),
  ]);

  const scopedSelect: ScopedSelect = Object.freeze({
    sql,
    parameterOrder,
  });

  return ok(scopedSelect);
}
