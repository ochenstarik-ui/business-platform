import { ValidationError } from './errors.js';
import { coerceFieldValue, type CoreFieldType } from './field-coerce.js';
import { KEY_RE } from './field-definition.js';
import { err, ok, type Result } from './result.js';

export interface SettingsField {
  readonly key: string;
  readonly type: CoreFieldType;
  readonly label: string;
  readonly required?: boolean;
  readonly default?: string;
}

export interface SettingsGroup {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly SettingsField[];
}

export interface SettingsSchema {
  readonly groups: readonly SettingsGroup[];
}

export const RESERVED_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  'id',
  'tenant_id',
  'created_at',
  'updated_at',
  'deleted_at',
  'role_id',
  'permission_id',
  'user_id',
  'owner_id',
  'owner',
]);

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function isValidFieldType(fieldType: unknown): fieldType is CoreFieldType {
  if (typeof fieldType !== 'string') {
    return false;
  }
  const probe = coerceFieldValue('', fieldType as CoreFieldType);
  return !(probe.ok === false && probe.error.details?.field === 'type' && probe.error.details?.reason === 'unknown_type');
}

export function validateSettingsSchema(
  schema: unknown,
): Result<SettingsSchema, ValidationError> {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) {
    return fail('schema', 'invalid_type');
  }

  for (const prop of Object.keys(schema)) {
    if (prop !== 'groups') {
      return fail(prop, 'unknown_property');
    }
  }

  const obj = schema as Record<string, unknown>;
  if (!hasOwn(obj, 'groups') || !Array.isArray(obj.groups)) {
    return fail('groups', 'invalid_type');
  }

  const rawGroups = obj.groups;
  const seenGroupKeys = new Set<string>();
  const validatedGroups: SettingsGroup[] = [];

  for (let i = 0; i < rawGroups.length; i++) {
    const rawGroup = rawGroups[i];
    if (rawGroup === null || typeof rawGroup !== 'object' || Array.isArray(rawGroup)) {
      return fail('group', 'invalid_type');
    }

    const groupObj = rawGroup as Record<string, unknown>;

    for (const prop of Object.keys(groupObj)) {
      if (prop !== 'key' && prop !== 'label' && prop !== 'fields') {
        return fail(prop, 'unknown_property');
      }
    }

    if (!hasOwn(groupObj, 'key') || typeof groupObj.key !== 'string' || !KEY_RE.test(groupObj.key)) {
      return fail('key', 'invalid_key');
    }

    if (seenGroupKeys.has(groupObj.key)) {
      return fail('key', 'duplicate_key');
    }
    seenGroupKeys.add(groupObj.key);

    if (!hasOwn(groupObj, 'label') || typeof groupObj.label !== 'string' || groupObj.label.trim().length === 0) {
      return fail('label', 'invalid_label');
    }

    let rawFields: unknown[] = [];
    if (hasOwn(groupObj, 'fields') && groupObj.fields !== undefined) {
      if (!Array.isArray(groupObj.fields)) {
        return fail('fields', 'invalid_type');
      }
      rawFields = groupObj.fields;
    }

    const seenFieldKeys = new Set<string>();
    const validatedFields: SettingsField[] = [];

    for (let j = 0; j < rawFields.length; j++) {
      const rawField = rawFields[j];
      if (rawField === null || typeof rawField !== 'object' || Array.isArray(rawField)) {
        return fail('field', 'invalid_type');
      }

      const fieldObj = rawField as Record<string, unknown>;

      for (const prop of Object.keys(fieldObj)) {
        if (prop !== 'key' && prop !== 'type' && prop !== 'label') {
          return fail(prop, 'unknown_property');
        }
      }

      if (!hasOwn(fieldObj, 'key') || typeof fieldObj.key !== 'string' || !KEY_RE.test(fieldObj.key)) {
        return fail('key', 'invalid_key');
      }

      if (RESERVED_SETTINGS_KEYS.has(fieldObj.key)) {
        return fail('key', 'reserved_key');
      }

      if (seenFieldKeys.has(fieldObj.key)) {
        return fail('key', 'duplicate_key');
      }
      seenFieldKeys.add(fieldObj.key);

      if (!hasOwn(fieldObj, 'type') || typeof fieldObj.type !== 'string' || !isValidFieldType(fieldObj.type)) {
        return fail('type', 'unknown_type');
      }

      if (!hasOwn(fieldObj, 'label') || typeof fieldObj.label !== 'string' || fieldObj.label.trim().length === 0) {
        return fail('label', 'invalid_label');
      }

      validatedFields.push(
        Object.freeze({
          key: fieldObj.key,
          type: fieldObj.type as CoreFieldType,
          label: fieldObj.label.trim(),
        }),
      );
    }

    validatedGroups.push(
      Object.freeze({
        key: groupObj.key,
        label: groupObj.label.trim(),
        fields: Object.freeze(validatedFields),
      }),
    );
  }

  return ok(
    Object.freeze({
      groups: Object.freeze(validatedGroups),
    }),
  );
}

export function validateSettingsValues(
  _schema: unknown,
  _values: unknown,
): Result<Readonly<Record<string, string | bigint | boolean>>, ValidationError> {
  throw new Error('не реализовано');
}

