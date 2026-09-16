import { buildEntitySchema, type EntitySchema } from './entity-schema.js';
import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import { KEY_RE, validateFieldDefinition } from './field-definition.js';
import { err, type Result } from './result.js';

export interface FieldDefinitionRow {
  readonly key: string;
  readonly field_type: string;
  readonly is_required: boolean;
  readonly label?: string;
}

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function isValidFieldType(fieldType: unknown): boolean {
  if (typeof fieldType !== 'string') {
    return false;
  }
  const testRes = validateFieldDefinition({
    key: 'dummy',
    type: fieldType,
    label: 'dummy',
  });
  return testRes.ok;
}

export function buildSchemaFromFieldRows(
  entity: unknown,
  systemFields: unknown,
  rows: unknown,
): Result<EntitySchema, ValidationError> {
  if (!Array.isArray(rows)) {
    return fail('rows', 'invalid_type');
  }

  const customFields: Array<{
    key: string;
    type: CoreFieldType;
    label: string;
    required: boolean;
  }> = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    if (!hasOwn(rows, i)) {
      return fail('rows', 'invalid_row');
    }

    const item = rows[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return fail('rows', 'invalid_row');
    }

    const row = item as Record<string, unknown>;

    if (
      !hasOwn(row, 'key') ||
      row.key === undefined ||
      !hasOwn(row, 'field_type') ||
      row.field_type === undefined ||
      !hasOwn(row, 'is_required') ||
      row.is_required === undefined
    ) {
      return fail('rows', 'invalid_row');
    }

    const key = row.key;
    if (typeof key !== 'string' || !KEY_RE.test(key)) {
      return fail('key', 'invalid_key');
    }

    const fieldType = row.field_type;
    if (typeof fieldType !== 'string' || !isValidFieldType(fieldType)) {
      return fail('field_type', 'invalid_field_type');
    }

    const isRequired = row.is_required;
    if (typeof isRequired !== 'boolean') {
      return fail('is_required', 'invalid_type');
    }

    if (seenKeys.has(key)) {
      return fail('rows', 'duplicate_key');
    }
    seenKeys.add(key);

    let label = key;
    const rawLabel = row.label;
    if (typeof rawLabel === 'string') {
      const trimmed = rawLabel.trim();
      if (trimmed.length > 0) {
        label = trimmed;
      }
    }

    customFields.push({
      key,
      type: fieldType as CoreFieldType,
      label,
      required: isRequired,
    });
  }

  return buildEntitySchema(entity, systemFields, customFields);
}
