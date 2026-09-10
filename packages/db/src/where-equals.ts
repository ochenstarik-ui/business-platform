import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Generates a safe SQL WHERE clause with equality conditions validated against an allowlist.
 * e.g. WHERE "id" = $1 AND "name" = $2
 *
 * Requirements:
 * 1. buildWhereEquals(['id'], ['id','name']) -> ok('WHERE "id" = $1')
 * 2. Multiple: buildWhereEquals(['id','name'], ['id','name']) -> ok('WHERE "id" = $1 AND "name" = $2')
 * 3. startIndex (default 1) shifts placeholder numbering: buildWhereEquals(['id'], ['id'], 5) -> ok('WHERE "id" = $5')
 * 4. Empty columns -> ok('') (no WHERE filter).
 * 5. Column not in allowed -> err(ValidationError { field: 'where', reason: 'field_not_allowed' })
 * 6. Duplicate column -> err(ValidationError { field: 'where', reason: 'duplicate_column' })
 * 7. Each column is quoted via quoteIdentifier; on its error, return that error.
 * 8. Empty allowed -> err(ValidationError { field: 'where', reason: 'empty_allowed' })
 * 9. startIndex not a positive integer -> err(ValidationError { field: 'startIndex', reason: 'invalid_start' })
 * 10. SQL injection impossible (quoted identifiers + $n). No throw - only Result. Error codes without reflected input.
 */
export function buildWhereEquals(
  columns: readonly string[],
  allowed: readonly string[],
  startIndex?: number,
): Result<string, ValidationError> {
  if (!allowed || !Array.isArray(allowed) || allowed.length === 0) {
    return err(new ValidationError({ field: 'where', reason: 'empty_allowed' }));
  }

  const start = startIndex === undefined ? 1 : startIndex;

  if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 1) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }

  if (columns === undefined || columns === null || (Array.isArray(columns) && columns.length === 0)) {
    return ok('');
  }

  if (!Array.isArray(columns)) {
    return err(new ValidationError({ field: 'where', reason: 'field_not_allowed' }));
  }

  if (BigInt(start) + BigInt(columns.length) - 1n > MAX_SAFE_INTEGER_BIGINT) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }

  const allowedSet = new Set(allowed);
  const seen = new Set<string>();
  const clauses: string[] = [];

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'where', reason: 'field_not_allowed' }));
    }

    if (seen.has(col)) {
      return err(new ValidationError({ field: 'where', reason: 'duplicate_column' }));
    }
    seen.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    clauses.push(`${quoteResult.value} = $${start + i}`);
  }

  return ok(`WHERE ${clauses.join(' AND ')}`);
}
