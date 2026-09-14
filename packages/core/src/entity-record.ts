import { ValidationError } from './errors.js';
import { type Result } from './result.js';
import { type EntitySchema as _EntitySchema } from './entity-schema.js';

export interface ValidatedRecord {
  /** Приведённые значения по ключам полей схемы. */
  readonly values: Readonly<Record<string, string | bigint | boolean>>;
  /** Ключи полей схемы, которых не было во входе и которые не обязательны. */
  readonly missingOptional: readonly string[];
}

export function validateEntityRecord(
  _schema: unknown,
  _input: unknown,
): Result<ValidatedRecord, ValidationError> {
  throw new Error('не реализовано');
}
