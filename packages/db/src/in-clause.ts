import { type Result, ok, err, ValidationError } from '@krona/core';

const MAX_SAFE_INTEGER_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * Generates a safe comma-separated list of numbered PostgreSQL placeholders for SQL IN clauses,
 * e.g. ($1, $2, $3). Values must be bound as parameters; SQL injection is impossible.
 *
 * Requirements:
 * 1. buildInClause(3) -> ok('($1, $2, $3)')
 * 2. buildInClause(1) -> ok('($1)')
 * 3. startIndex (default 1) shifts numbering: buildInClause(3, 5) -> ok('($5, $6, $7)')
 * 4. count not a positive integer (0, negative, fractional, NaN, Infinity) ->
 *    err(ValidationError { field: 'count', reason: 'invalid_count' })
 * 5. startIndex not a positive integer (< 1, fractional, NaN, Infinity) ->
 *    err(ValidationError { field: 'startIndex', reason: 'invalid_start' })
 * 6. Overflow: startIndex + count - 1 > Number.MAX_SAFE_INTEGER ->
 *    err(ValidationError { field: 'startIndex', reason: 'overflow' })
 * 7. Counters (not money) - standard integer checks apply. Placeholders are strictly $N.
 * 8. Error details contain strictly { field, reason }. Never throws - Result only.
 */
export function buildInClause(count: number, startIndex?: number): Result<string, ValidationError> {
  try {
    if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) {
      return err(new ValidationError({ field: 'count', reason: 'invalid_count' }));
    }

    const start = startIndex === undefined ? 1 : startIndex;

    if (typeof start !== 'number' || !Number.isInteger(start) || start < 1) {
      return err(new ValidationError({ field: 'startIndex', reason: 'invalid_start' }));
    }

    if (BigInt(start) + BigInt(count) - 1n > MAX_SAFE_INTEGER_BIGINT) {
      return err(new ValidationError({ field: 'startIndex', reason: 'overflow' }));
    }

    const placeholders = new Array(count);
    for (let i = 0; i < count; i++) {
      placeholders[i] = `$${start + i}`;
    }

    return ok(`(${placeholders.join(', ')})`);
  } catch {
    return err(new ValidationError({ field: 'count', reason: 'invalid_count' }));
  }
}
