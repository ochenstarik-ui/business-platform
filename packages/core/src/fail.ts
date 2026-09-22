/**
 * Canonical helper for creating a ValidationError result.
 * FND-CORE-83
 */

import type { ValidationError } from './errors.js';
import type { Result } from './result.js';

export function fail(
  field: string,
  reason: string,
  extra?: Readonly<Record<string, unknown>>,
): Result<never, ValidationError> {
  void field;
  void reason;
  void extra;
  throw new Error('не реализовано');
}
