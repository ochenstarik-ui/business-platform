import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const STRICT_INT_REGEX = /^\+?\d+$/;

/**
 * Strictly parses an integer from a raw environment value.
 *
 * Rules:
 * - `undefined`, `null`, or whitespace-only string -> returns `defaultValue`
 * - Non-string -> returns `ValidationError` with reason `'invalid_value'`
 * - String not matching `/^\+?\d+$/` -> returns `ValidationError` with reason `'invalid_value'`
 * - Value not a safe integer or outside `[min, max]` -> returns `ValidationError` with reason `'invalid_value'`
 */
export function parseStrictInt(
  raw: unknown,
  fieldName: string,
  defaultValue: number,
  min: number,
  max: number,
): Result<number, ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok(defaultValue);
  }

  if (!STRICT_INT_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(num);
}
