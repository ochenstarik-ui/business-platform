import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Generates a safe SQL SET clause for UPDATE statements with allowlist validation.
 * e.g. SET "name" = $1, "email" = $2
 *
 * Requirements:
 * 1. buildSetClause(['name','email'], ['name','email','id']) -> ok('SET "name" = $1, "email" = $2').
 * 2. startIndex (default 1) shifts placeholder numbering: buildSetClause(['name'], ['name'], 5) -> ok('SET "name" = $5').
 * 3. Empty columns -> err(ValidationError { field: 'set', reason: 'empty_columns' }) (SET without columns is invalid).
 * 4. Column not in allowed -> err(ValidationError { field: 'set', reason: 'field_not_allowed' }).
 * 5. Duplicate column -> err(ValidationError { field: 'set', reason: 'duplicate_column' }).
 * 6. Each column is quoted via quoteIdentifier; on its error, return that error.
 * 7. Empty allowed -> err(ValidationError { field: 'set', reason: 'empty_allowed' }).
 * 8. startIndex not a positive integer (<= 0, fractional, NaN, Infinity, non-number when provided) ->
 *    err(ValidationError { field: 'startIndex', reason: 'invalid_start' }).
 * 9. SQL injection impossible (quoted identifiers + $n placeholders). No throw - only Result. Error codes without reflected input.
 */
export function buildSetClause(
  columns: readonly string[],
  allowed: readonly string[],
  startIndex?: number,
): Result<string, ValidationError> {
  if (!allowed || !Array.isArray(allowed) || allowed.length === 0) {
    return err(new ValidationError({ field: 'set', reason: 'empty_allowed' }));
  }

  if (!columns || !Array.isArray(columns) || columns.length === 0) {
    return err(new ValidationError({ field: 'set', reason: 'empty_columns' }));
  }

  const start = startIndex === undefined ? 1 : startIndex;

  if (typeof start !== 'number' || !Number.isSafeInteger(start) || start < 1) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }

  if (BigInt(start) + BigInt(columns.length) - 1n > MAX_SAFE_INTEGER_BIGINT) {
    return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
  }

  const allowedSet = new Set(allowed);
  const seen = new Set<string>();
  const assignments: string[] = [];

  for (let i = 0; i < columns.length; i++) {
    const col = columns[i];
    if (typeof col !== 'string' || !allowedSet.has(col)) {
      return err(new ValidationError({ field: 'set', reason: 'field_not_allowed' }));
    }

    if (seen.has(col)) {
      return err(new ValidationError({ field: 'set', reason: 'duplicate_column' }));
    }
    seen.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    assignments.push(`${quoteResult.value} = $${start + i}`);
  }

  return ok(`SET ${assignments.join(', ')}`);
}
