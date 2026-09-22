/**
 * Canonical helper for creating a ValidationError result.
 * FND-CORE-83
 */

import { ValidationError } from './errors.js';
import { err, type Result } from './result.js';

export function fail(
  field: string,
  reason: string,
  extra?: Readonly<Record<string, unknown>>,
): Result<never, ValidationError> {
  const error = new ValidationError(
    extra !== undefined ? { field, reason, ...extra } : { field, reason },
  );
  error.message = `VALIDATION_ERROR: ${field}: ${reason}`;
  return err(error);
}
