import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import type { Result } from './result.js';

export interface FieldDefinition {
  readonly key: string; // 'contract_number'
  readonly type: CoreFieldType;
  readonly label: string;
  readonly required: boolean;
  readonly defaultValue?: string; // всегда строка: каноническая форма из formatFieldValue
}

export function validateFieldDefinition(
  _input: unknown,
): Result<FieldDefinition, ValidationError> {
  throw new Error('не реализовано');
}
