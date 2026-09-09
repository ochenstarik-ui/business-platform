import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

/**
 * Safely quotes a qualified SQL identifier (table, schema.table, or db.schema.table) for PostgreSQL.
 * Reuses quoteIdentifier for each part to avoid duplicating escaping logic.
 *
 * Requirements:
 * 1. 'schema.table' -> ok('"schema"."table"')
 * 2. Single part 'table' -> ok('"table"')
 * 3. Three parts 'db.schema.table' -> ok('"db"."schema"."table"')
 * 4. Each part validated by quoteIdentifier; propagates its error (empty, invalid_char, too_long).
 * 5. Empty part ('schema.', '.table', 'a..b') -> err(ValidationError { field: 'identifier', reason: 'empty_part' })
 * 6. More than 3 parts ('a.b.c.d') -> err(ValidationError { field: 'identifier', reason: 'too_many_parts' })
 * 7. Non-string -> err(ValidationError { field: 'identifier', reason: 'invalid_type' }).
 *    Empty string -> err(ValidationError { field: 'identifier', reason: 'empty_part' })
 * 8. Result is always fully quoted with double quotes separated by dots.
 * 9. Errors contain only { field, reason }. No throws - only Result.
 */
export function quoteQualifiedIdentifier(qualified: string): Result<string, ValidationError> {
  if (typeof qualified !== 'string') {
    return err(new ValidationError({ field: 'identifier', reason: 'invalid_type' }));
  }

  if (qualified.length === 0) {
    return err(new ValidationError({ field: 'identifier', reason: 'empty_part' }));
  }

  const parts = qualified.split('.');

  for (const part of parts) {
    if (part.length === 0) {
      return err(new ValidationError({ field: 'identifier', reason: 'empty_part' }));
    }
  }

  if (parts.length > 3) {
    return err(new ValidationError({ field: 'identifier', reason: 'too_many_parts' }));
  }

  const quotedParts: string[] = [];
  for (const part of parts) {
    const quoted = quoteIdentifier(part);
    if (!quoted.ok) {
      return quoted;
    }
    quotedParts.push(quoted.value);
  }

  return ok(quotedParts.join('.'));
}
