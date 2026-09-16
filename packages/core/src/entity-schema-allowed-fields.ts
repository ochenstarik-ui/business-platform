import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export function entitySchemaAllowedFields(
  _schema: unknown,
): Result<readonly string[], ValidationError> {
  throw new Error('не реализовано');
}
