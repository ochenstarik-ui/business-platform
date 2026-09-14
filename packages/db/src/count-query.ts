import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildWhereEquals } from './where-equals.js';

export interface CountQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
  readonly whereEquals?: readonly string[];
}

/**
 * Builds a safe dynamic SELECT COUNT(*) SQL query from an entity specification.
 * Validates table identifier and whereEquals conditions against allowedColumns.
 */
export function buildCountQuery(spec: unknown): Result<string, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  if (!Array.isArray(s.allowedColumns) || s.allowedColumns.length === 0) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }

  for (let i = 0; i < s.allowedColumns.length; i++) {
    if (typeof s.allowedColumns[i] !== 'string') {
      return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
    }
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

  const deletedAtQuote = quoteIdentifier(s.deletedAtColumn);
  if (!deletedAtQuote.ok) {
    return deletedAtQuote;
  }

  if (s.includeDeleted !== undefined && typeof s.includeDeleted !== 'boolean') {
    return err(new ValidationError({ field: 'includeDeleted', reason: 'invalid_type' }));
  }

  let whereEqualsClause = '';

  if (s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }

    if (s.whereEquals.includes(s.deletedAtColumn)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'deleted_at_in_where' }));
    }

    if (s.whereEquals.length > 0) {
      const allowedSet = new Set(s.allowedColumns);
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

      const whereResult = buildWhereEquals(s.whereEquals as readonly string[], s.allowedColumns as readonly string[], 1);
      if (!whereResult.ok) {
        return whereResult;
      }
      whereEqualsClause = whereResult.value.slice(6);
    }
  }

  const conditions: string[] = [];

  if (s.includeDeleted !== true) {
    conditions.push(`${deletedAtQuote.value} IS NULL`);
  }

  if (whereEqualsClause.length > 0) {
    conditions.push(whereEqualsClause);
  }

  const parts = [`SELECT COUNT(*) FROM ${tableResult.value}`];
  if (conditions.length > 0) {
    parts.push(`WHERE ${conditions.join(' AND ')}`);
  }

  return ok(parts.join(' '));
}

