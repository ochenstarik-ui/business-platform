import { type Result, ok, err, ValidationError } from '@krona/core';
import { buildScopedWhere, buildScopedTable } from './scoped-select.js';

export interface ScopedCount {
  readonly sql: string;
  /**
   * Порядок параметров в тексте SQL-запроса:
   * 1. tenantColumn ($1)
   * 2. whereEquals ($2..$k)
   */
  readonly parameterOrder: readonly string[];
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

/**
 * Builds a safe dynamic SELECT COUNT(*) query using the same ScopedSelectSpec as buildScopedSelectQuery.
 *
 * Presentation-only fields (columns, orderBy, limit, offset) are silently ignored.
 *
 * Validation / Errors:
 * - spec is not an object or is an array -> { field: 'spec', reason: 'invalid_type' }
 * - spec properties on prototype (e.g. Object.create) -> rejected via hasOwnProperty checks
 * - tenantColumn missing, empty, or not in allowedColumns -> { field: 'tenantColumn', reason: 'required' | 'column_not_allowed' }
 * - deletedAtColumn missing, empty, or not in allowedColumns -> { field: 'deletedAtColumn', reason: 'required' | 'column_not_allowed' }
 * - includeDeleted not boolean -> { field: 'includeDeleted', reason: 'invalid_type' }
 * - whereEquals invalid or references tenant/deletedAt -> { field: 'whereEquals', ... }
 * - table missing or invalid -> { field: 'table', reason: 'required' | 'invalid_type' }
 * - after is not a boolean -> { field: 'after', reason: 'invalid_type' }
 * - after === true (cursor count is not supported) -> { field: 'after', reason: 'not_supported' }
 */
export function buildScopedCountQuery(spec: unknown): Result<ScopedCount, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const after = hasOwn(s, 'after') ? s.after : undefined;
  if (after !== undefined) {
    if (typeof after !== 'boolean') {
      return err(new ValidationError({ field: 'after', reason: 'invalid_type' }));
    }
    if (after === true) {
      return err(new ValidationError({ field: 'after', reason: 'not_supported' }));
    }
  }

  const tableResult = buildScopedTable(spec);
  if (!tableResult.ok) {
    return tableResult;
  }

  const scopedWhereResult = buildScopedWhere(spec);
  if (!scopedWhereResult.ok) {
    return scopedWhereResult;
  }
  const scopedWhere = scopedWhereResult.value;

  const scopedCount: ScopedCount = Object.freeze({
    sql: `SELECT COUNT(*) FROM ${tableResult.value} ${scopedWhere.whereClause}`,
    parameterOrder: scopedWhere.parameterOrder,
  });

  return ok(scopedCount);
}
