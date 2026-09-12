import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildWhereEquals } from './where-equals.js';
import { buildOrderByClause, type SortSpec } from './order-by.js';
import { buildLimitOffsetClause } from './limit-offset.js';

export interface SelectQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly columns: readonly string[]; // выбираемые поля (подмножество allowed)
  readonly allowedColumns: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
}

/**
 * Builds a safe dynamic SELECT SQL query from an entity description.
 * Reuses quoteIdentifier, quoteQualifiedIdentifier, buildWhereEquals,
 * buildOrderByClause, and buildLimitOffsetClause.
 */
export function buildSelectQuery(spec: SelectQuerySpec): Result<string, ValidationError> {
  if (!spec || typeof spec !== 'object') {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const tableResult = quoteQualifiedIdentifier(spec.table);
  if (!tableResult.ok) {
    return tableResult;
  }

  if (!spec.columns || !Array.isArray(spec.columns) || spec.columns.length === 0) {
    return err(new ValidationError({ field: 'columns', reason: 'empty_columns' }));
  }

  const allowedSet = new Set(Array.isArray(spec.allowedColumns) ? spec.allowedColumns : []);
  const seenColumns = new Set<string>();
  const quotedColumns: string[] = [];

  for (let i = 0; i < spec.columns.length; i++) {
    const col = spec.columns[i];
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

  let whereClause = '';
  if (spec.whereEquals !== undefined) {
    const whereResult = buildWhereEquals(spec.whereEquals, spec.allowedColumns, 1);
    if (!whereResult.ok) {
      return whereResult;
    }
    whereClause = whereResult.value;
  }

  let orderByClause = '';
  if (spec.orderBy !== undefined) {
    const orderResult = buildOrderByClause(spec.orderBy, spec.allowedColumns);
    if (!orderResult.ok) {
      return orderResult;
    }
    orderByClause = orderResult.value;
  }

  let limitOffsetClause = '';
  if (spec.limit !== undefined || spec.offset !== undefined) {
    const offset = spec.offset === undefined ? 0 : spec.offset;
    const limitResult = buildLimitOffsetClause(spec.limit as number, offset);
    if (!limitResult.ok) {
      return limitResult;
    }
    limitOffsetClause = limitResult.value;
  }

  const parts = [`SELECT ${quotedColumns.join(', ')} FROM ${tableResult.value}`];
  if (whereClause.length > 0) {
    parts.push(whereClause);
  }
  if (orderByClause.length > 0) {
    parts.push(orderByClause);
  }
  if (limitOffsetClause.length > 0) {
    parts.push(limitOffsetClause);
  }

  return ok(parts.join(' '));
}
