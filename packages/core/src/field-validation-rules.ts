import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export function applyFieldValidationRules(
  _value: unknown,
  _type: unknown,
  _rules: unknown,
): Result<true, ValidationError> {
  throw new Error('не реализовано');
}
