import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildWhereEquals } from './where-equals.js';
import { parseAllowedSet, validateReturning } from './column-allowlist.js';

export interface DeleteQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly whereEquals: readonly string[]; // непустой!
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltDeleteQuery {
  readonly sql: string;
  readonly parameterOrder: readonly string[];
}

function validateWhereEquals(
  rawWhereEquals: unknown,
  allowedSet: Set<string>,
): Result<string[], ValidationError> {
  if (!rawWhereEquals || !Array.isArray(rawWhereEquals) || rawWhereEquals.length === 0) {
    return err(new ValidationError({ field: 'whereEquals', reason: 'empty_where' }));
  }

  const seen = new Set<string>();
  const columns: string[] = [];

  for (let i = 0; i < rawWhereEquals.length; i++) {
    const col = rawWhereEquals[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'field_not_allowed' }));
    }

    if (seen.has(col)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
    }
    seen.add(col);

    columns.push(col);
  }

  return ok(columns);
}

export function buildDeleteQuery(spec: unknown): Result<BuiltDeleteQuery, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tableResult = quoteQualifiedIdentifier(s.table as string);
  if (!tableResult.ok) {
    return tableResult;
  }

  const { allowedSet, allowedList } = parseAllowedSet(s.allowedColumns);

  const whereValidation = validateWhereEquals(s.whereEquals, allowedSet);
  if (!whereValidation.ok) {
    return whereValidation;
  }

  const returningValidation = validateReturning(s.returning, allowedSet);
  if (!returningValidation.ok) {
    return returningValidation;
  }

  const whereResult = buildWhereEquals(whereValidation.value, allowedList, 1);
  if (!whereResult.ok) {
    return whereResult;
  }

  let sql = `DELETE FROM ${tableResult.value} ${whereResult.value}`;

  if (returningValidation.value !== undefined) {
    sql += ` RETURNING ${returningValidation.value.join(', ')}`;
  }

  const parameterOrder = Object.freeze([...whereValidation.value]);

  const builtQuery: BuiltDeleteQuery = Object.freeze({
    sql,
    parameterOrder,
  });

  return ok(builtQuery);
}
