import { ValidationError } from './errors.js';
import { type Result } from './result.js';
import { type EntitySchema as _EntitySchema } from './entity-schema.js';

export interface FieldChange {
  readonly key: string;
  /** 'added' | 'removed' | 'type_changed' | 'required_added' */
  readonly kind: string;
}

export interface EntitySchemaDiff {
  readonly entity: string;
  /** Все изменения, по возрастанию key, затем по kind. */
  readonly changes: readonly FieldChange[];
  /** true, если есть removed или type_changed — значения станут недоступны или нечитаемы. */
  readonly destructive: boolean;
  /** true, если поле стало обязательным: существующие записи без значения перестанут проходить проверку. */
  readonly requiresBackfill: boolean;
}

export function diffEntitySchema(
  _previous: unknown,
  _next: unknown,
): Result<EntitySchemaDiff, ValidationError> {
  throw new Error('не реализовано');
}
