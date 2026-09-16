import type { EntitySchema } from './entity-schema.js';
import type { ValidationError } from './errors.js';
import type { Result } from './result.js';

export interface FieldDefinitionRow {
  readonly key: string;
  readonly field_type: string;
  readonly is_required: boolean;
  readonly label?: string;
}

export function buildSchemaFromFieldRows(
  entity: unknown,
  systemFields: unknown,
  rows: unknown,
): Result<EntitySchema, ValidationError> {
  void entity;
  void systemFields;
  void rows;
  throw new Error('не реализовано');
}
