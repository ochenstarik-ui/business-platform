import { type Result, ValidationError } from '@krona/core';

export interface ScopedCount {
  readonly sql: string;
  /**
   * Порядок параметров в тексте SQL-запроса:
   * 1. tenantColumn ($1)
   * 2. whereEquals ($2..$k)
   */
  readonly parameterOrder: readonly string[];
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
export function buildScopedCountQuery(_spec: unknown): Result<ScopedCount, ValidationError> {
  throw new Error('не реализовано');
}
