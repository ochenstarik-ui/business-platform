import { ValidationError } from './errors.js';
import { type FieldDefinition } from './field-definition.js';
import { type Result } from './result.js';

export interface EntitySchemaField {
  readonly key: string;
  readonly definition: FieldDefinition;
  /** true — поле ядра, false — добавлено модулем. */
  readonly system: boolean;
}

export interface EntitySchema {
  readonly entity: string;
  /** Системные поля в исходном порядке, затем кастомные по возрастанию ключа. */
  readonly fields: readonly EntitySchemaField[];
}

export function buildEntitySchema(
  _entity: unknown,
  _systemFields: unknown,
  _customFields: unknown,
): Result<EntitySchema, ValidationError> {
  throw new Error('не реализовано');
}
