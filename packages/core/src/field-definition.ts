import { ValidationError } from './errors.js';
import { coerceFieldValue, type CoreFieldType } from './field-coerce.js';
import { err, ok, type Result } from './result.js';

export interface FieldDefinition {
  readonly key: string;
  readonly type: CoreFieldType;
  readonly label: string;
  readonly required: boolean;
  readonly defaultValue?: string;
}

export const KEY_RE = /^[a-z][a-z0-9_]{0,62}$/;

export const RESERVED_KEYS: ReadonlySet<string> = new Set([
  'id',
  'tenant_id',
  'created_at',
  'updated_at',
  'deleted_at',
  'version',
]);

const CORE_FIELD_TYPES: ReadonlySet<string> = new Set([
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'json',
]);

function fail(field: string, reason: string) {
  return err(new ValidationError({ field, reason }));
}

export function validateFieldDefinition(
  input: unknown,
): Result<FieldDefinition, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('definition', 'invalid_type');
  }

  const obj = input as Record<string, unknown>;
  const hasOwn = (prop: string) => Object.prototype.hasOwnProperty.call(obj, prop);

  if (!hasOwn('key')) return fail('key', 'invalid_key');
  const key = obj.key;
  if (typeof key !== 'string' || !KEY_RE.test(key)) {
    return fail('key', 'invalid_key');
  }
  if (RESERVED_KEYS.has(key)) {
    return fail('key', 'reserved_key');
  }

  if (!hasOwn('type')) return fail('type', 'unknown_type');
  const type = obj.type;
  if (typeof type !== 'string' || !CORE_FIELD_TYPES.has(type)) {
    return fail('type', 'unknown_type');
  }

  if (!hasOwn('label')) return fail('label', 'invalid_label');
  const rawLabel = obj.label;
  if (typeof rawLabel !== 'string') {
    return fail('label', 'invalid_label');
  }
  const label = rawLabel.trim();
  if (label.length === 0) {
    return fail('label', 'invalid_label');
  }

  let required = false;
  if (hasOwn('required')) {
    const rawRequired = obj.required;
    if (rawRequired !== undefined) {
      if (typeof rawRequired !== 'boolean') {
        return fail('required', 'invalid_type');
      }
      required = rawRequired;
    }
  }

  let defaultValue: string | undefined;
  if (hasOwn('defaultValue')) {
    const rawDefault = obj.defaultValue;
    if (rawDefault !== undefined) {
      if (typeof rawDefault !== 'string') {
        return fail('defaultValue', 'invalid_type');
      }

      if (required && rawDefault === '') {
        return fail('defaultValue', 'invalid_value');
      }

      const coerced = coerceFieldValue(
        rawDefault,
        type as CoreFieldType,
      );
      if (!coerced.ok) {
        return coerced;
      }

      defaultValue = rawDefault;
    }
  }

  const result: FieldDefinition =
    defaultValue !== undefined
      ? {
          key,
          type: type as CoreFieldType,
          label,
          required,
          defaultValue,
        }
      : {
          key,
          type: type as CoreFieldType,
          label,
          required,
        };

  return ok(Object.freeze(result));
}

