import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export function fieldValueToStorage(
  _value: unknown,
  _type: unknown,
): Result<string | number | boolean | null, ValidationError> {
  throw new Error('не реализовано');
}

export function fieldValueFromStorage(
  _raw: unknown,
  _type: unknown,
): Result<string | bigint | boolean, ValidationError> {
  throw new Error('не реализовано');
}
