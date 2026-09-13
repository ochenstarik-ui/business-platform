import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import type { Result } from './result.js';

export function formatFieldValue(
  _value: string | bigint | boolean,
  _type: CoreFieldType,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
