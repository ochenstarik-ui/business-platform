import { type Result, ok, err, ValidationError } from '@krona/core';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) <= 0x1f) {
      return true;
    }
  }
  return false;
}

/**
 * Safely quotes a SQL identifier (table/column name) for dynamic SQL (PostgreSQL).
 * Enforces PostgreSQL identifier rules and protects against SQL injection.
 *
 * Requirements:
 * 1. Simple name: quoteIdentifier('users') -> ok('"users"')
 * 2. Internal double quotes escaped by doubling: we"ird -> ok('"we""ird"')
 * 3. Empty string / whitespace-only string -> err(ValidationError { field: 'identifier', reason: 'empty' })
 * 4. Null byte (U+0000) or control characters (U+0000..U+001F) -> err(... reason: 'invalid_char')
 * 5. Length > 63 bytes (PostgreSQL identifier limit) -> err(... reason: 'too_long')
 * 6. Result ALWAYS quoted with double quotes; raw input never unquoted.
 * 7. Error contains only codes { field, reason }. No throw - only Result.
 * 8. Non-string input -> err(... reason: 'invalid_type')
 */
export function quoteIdentifier(name: string): Result<string, ValidationError> {
  if (typeof name !== 'string') {
    return err(new ValidationError({ field: 'identifier', reason: 'invalid_type' }));
  }

  if (name.length === 0) {
    return err(new ValidationError({ field: 'identifier', reason: 'empty' }));
  }

  if (hasControlChars(name)) {
    return err(new ValidationError({ field: 'identifier', reason: 'invalid_char' }));
  }

  if (name.trim().length === 0) {
    return err(new ValidationError({ field: 'identifier', reason: 'empty' }));
  }

  const byteLength =
    typeof Buffer !== 'undefined'
      ? Buffer.byteLength(name, 'utf8')
      : new TextEncoder().encode(name).length;

  if (byteLength > 63) {
    return err(new ValidationError({ field: 'identifier', reason: 'too_long' }));
  }

  const escaped = name.replaceAll('"', '""');
  return ok(`"${escaped}"`);
}
