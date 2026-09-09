import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface SortSpec {
  readonly field: string;
  readonly direction?: 'ASC' | 'DESC'; // по умолчанию 'ASC'
}

/**
 * Generates a safe SQL ORDER BY clause from a list of sort specifications with allowlist validation.
 *
 * Requirements:
 * 1. Empty specs -> ok('') (no sorting clause).
 * 2. [{ field: 'name' }] -> ok('ORDER BY "name" ASC') (default direction is ASC).
 * 3. [{ field: 'created_at', direction: 'DESC' }] -> ok('ORDER BY "created_at" DESC').
 * 4. Multiple: [{ field: 'a' }, { field: 'b', direction: 'DESC' }] -> ok('ORDER BY "a" ASC, "b" DESC').
 * 5. field not in allowed -> err(ValidationError { field: 'sort', reason: 'field_not_allowed' }).
 * 6. Each field is quoted via quoteIdentifier; on its error, return that error.
 * 7. direction provided, but not 'ASC'/'DESC' (case-insensitive; uppercase in output) -> err(... reason: 'invalid_direction').
 * 8. Empty allowed (length 0) -> err(... field: 'sort', reason: 'empty_allowed').
 * 9. SQL injection impossible (quoted identifiers + fixed ASC/DESC). No throw - Result only.
 */
export function buildOrderByClause(
  specs: readonly SortSpec[],
  allowed: readonly string[],
): Result<string, ValidationError> {
  if (!allowed || !Array.isArray(allowed) || allowed.length === 0) {
    return err(new ValidationError({ field: 'sort', reason: 'empty_allowed' }));
  }

  if (!specs || !Array.isArray(specs) || specs.length === 0) {
    return ok('');
  }

  const allowedSet = new Set(allowed);
  const parts: string[] = [];

  for (const spec of specs) {
    if (!spec || typeof spec !== 'object' || typeof spec.field !== 'string' || !allowedSet.has(spec.field)) {
      return err(new ValidationError({ field: 'sort', reason: 'field_not_allowed' }));
    }

    const quoteResult = quoteIdentifier(spec.field);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    let direction: 'ASC' | 'DESC' = 'ASC';
    if (spec.direction !== undefined) {
      if (typeof spec.direction !== 'string') {
        return err(new ValidationError({ field: 'sort', reason: 'invalid_direction' }));
      }
      const upper = spec.direction.toUpperCase();
      if (upper !== 'ASC' && upper !== 'DESC') {
        return err(new ValidationError({ field: 'sort', reason: 'invalid_direction' }));
      }
      direction = upper;
    }

    parts.push(`${quoteResult.value} ${direction}`);
  }

  return ok(`ORDER BY ${parts.join(', ')}`);
}
