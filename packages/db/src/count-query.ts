import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildTenantScope } from './tenant-scope.js';
import { buildWhereEquals } from './where-equals.js';

export interface CountQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
  readonly whereEquals?: readonly string[];
}

/**
 * @deprecated Устарело в пользу buildScopedCountQuery.
 * Builds a safe dynamic SELECT COUNT(*) SQL query from an entity specification.
 * Validates tenantColumn, deletedAtColumn, table identifier, and whereEquals conditions against allowedColumns.
 */
export function buildCountQuery(spec: unknown): Result<string, ValidationError> {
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
    !Array.isArray(s.allowedColumns) ||
    s.allowedColumns.length === 0 ||
    s.allowedColumns.some((col) => typeof col !== 'string')
  ) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }

  if (!s.allowedColumns.includes(s.tenantColumn)) {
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

    const seenWhere = new Set<string>();
    for (const col of s.whereEquals) {
      if (typeof col !== 'string' || !s.allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
      if (seenWhere.has(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
      }
      seenWhere.add(col);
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

  let whereEqualsClause = '';

  if (s.whereEquals !== undefined && s.whereEquals.length > 0) {
    const whereResult = buildWhereEquals(
      s.whereEquals as readonly string[],
      s.allowedColumns as readonly string[],
      2,
    );
    if (!whereResult.ok) {
      const details = whereResult.error.details;
      if (details && details.field === 'where') {
        const mappedReason =
          details.reason === 'field_not_allowed'
            ? 'column_not_allowed'
            : details.reason;
        return err(new ValidationError({ field: 'whereEquals', reason: mappedReason }));
      }
      return whereResult;
    }
    whereEqualsClause = whereResult.value.slice(6);
  }

  const conditions: string[] = [tenantScopeResult.value.clause];

  if (s.includeDeleted !== true) {
    conditions.push(`${deletedAtQuote.value} IS NULL`);
  }

  if (whereEqualsClause.length > 0) {
    conditions.push(whereEqualsClause);
  }

  const parts = [`SELECT COUNT(*) FROM ${tableResult.value}`, `WHERE ${conditions.join(' AND ')}`];
  return ok(parts.join(' '));
}


