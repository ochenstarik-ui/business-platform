/* eslint-disable boundaries/dependencies */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore TS6059: File is not under rootDir
import { KRONA_FIELD_TYPES, type FieldType } from '../../contracts/src/BlockContract.js';
import { type Result, ValidationError, err, ok } from '@krona/core';

const NON_SETTINGS_FIELD_TYPES = new Set<string>([
  'relation',
  'email',
  'phone',
  'url',
]);

export type NonSettingsFieldType = 'relation' | 'email' | 'phone' | 'url';

export type SettingsFieldType = Exclude<FieldType, NonSettingsFieldType>;

export const FIELD_TYPES: readonly SettingsFieldType[] = KRONA_FIELD_TYPES.filter(
  (t): t is SettingsFieldType => !NON_SETTINGS_FIELD_TYPES.has(t),
);

/**
 * Валидация подмножества типов полей настроек относительно полного перечня.
 */
export function validateSettingsFieldTypes(): boolean {
  const types: readonly string[] = FIELD_TYPES;
  if (!Array.isArray(types) || types.length === 0) {
    return false;
  }
  const fullSet = new Set<string>(KRONA_FIELD_TYPES);
  const seen = new Set<string>();
  for (const item of types) {
    if (typeof item !== 'string' || !fullSet.has(item) || seen.has(item)) {
      return false;
    }
    seen.add(item);
  }
  return true;
}

const FIELD_TYPE_SET: ReadonlySet<string> = new Set<string>(FIELD_TYPES);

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

export interface SettingsField {
  key: string;
  type: SettingsFieldType;
  label: string;
  required: boolean;
  description?: string;
  options?: ReadonlyArray<{ value: string; label: string }>;
}

export interface SettingsGroup {
  key: string;
  label: string;
  fields: SettingsField[];
}

export interface NormalizedSettingsSchema {
  groups: SettingsGroup[];
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

/**
 * Validates and normalizes a module's settings schema descriptor.
 *
 * Requirements:
 * 1. Non-object / no 'groups' array -> err(field:'settings_schema', reason:'invalid_type').
 * 2. Each group: non-empty key, label, fields array -> otherwise err(reason:'invalid_group').
 * 3. Each field: non-empty key, label; type in FIELD_TYPES (otherwise invalid_field_type);
 *    required -> boolean (default: false).
 * 4. select/multiselect must have non-empty options ({value, label}); otherwise err(reason:'missing_options').
 * 5. Duplicate field key within group -> duplicate_field_key; duplicate group key -> duplicate_group_key.
 * 6. Result is normalized (required:false where missing, surplus keys stripped). Input is not mutated.
 * 7. Never throws - returns Result only. Error details contain only { field, reason } without reflected input. Prototype-safe.
 */
export function normalizeSettingsSchema(
  input: unknown,
): Result<NormalizedSettingsSchema, ValidationError> {
  validateSettingsFieldTypes();
  try {
    if (!isPlainObject(input)) {
      return err(new ValidationError({ field: 'settings_schema', reason: 'invalid_type' }));
    }

    if (!hasOwn(input, 'groups') || !Array.isArray(input.groups)) {
      return err(new ValidationError({ field: 'settings_schema', reason: 'invalid_type' }));
    }

    const rawGroups = input.groups as unknown[];
    const normalizedGroups: SettingsGroup[] = [];
    const seenGroupKeys = new Set<string>();

    for (const rawGroup of rawGroups) {
      if (!isPlainObject(rawGroup)) {
        return err(new ValidationError({ field: 'groups', reason: 'invalid_group' }));
      }

      if (
        !hasOwn(rawGroup, 'key') ||
        !isNonEmptyString(rawGroup.key) ||
        !hasOwn(rawGroup, 'label') ||
        !isNonEmptyString(rawGroup.label) ||
        !hasOwn(rawGroup, 'fields') ||
        !Array.isArray(rawGroup.fields)
      ) {
        return err(new ValidationError({ field: 'groups', reason: 'invalid_group' }));
      }

      const groupKey = rawGroup.key;
      const groupLabel = rawGroup.label;

      if (RESERVED_SETTINGS_KEYS.has(groupKey)) {
        return err(new ValidationError({ field: 'groups', reason: 'reserved_group_key' }));
      }

      if (seenGroupKeys.has(groupKey)) {
        return err(new ValidationError({ field: 'groups', reason: 'duplicate_group_key' }));
      }
      seenGroupKeys.add(groupKey);

      const rawFields = rawGroup.fields as unknown[];
      const normalizedFields: SettingsField[] = [];
      const seenFieldKeys = new Set<string>();

      for (const rawField of rawFields) {
        if (!isPlainObject(rawField)) {
          return err(new ValidationError({ field: 'fields', reason: 'invalid_field' }));
        }

        if (!hasOwn(rawField, 'key') || !isNonEmptyString(rawField.key)) {
          return err(new ValidationError({ field: 'fields', reason: 'invalid_field' }));
        }

        const fieldKey = rawField.key;

        if (RESERVED_SETTINGS_KEYS.has(fieldKey)) {
          return err(new ValidationError({ field: 'fields', reason: 'reserved_field_key' }));
        }

        if (!hasOwn(rawField, 'label') || !isNonEmptyString(rawField.label)) {
          return err(new ValidationError({ field: 'fields', reason: 'invalid_field' }));
        }

        if (
          !hasOwn(rawField, 'type') ||
          typeof rawField.type !== 'string' ||
          !FIELD_TYPE_SET.has(rawField.type)
        ) {
          return err(new ValidationError({ field: 'fields', reason: 'invalid_field_type' }));
        }

        const fieldType = rawField.type as SettingsFieldType;
        const fieldLabel = rawField.label;

        if (seenFieldKeys.has(fieldKey)) {
          return err(new ValidationError({ field: 'fields', reason: 'duplicate_field_key' }));
        }
        seenFieldKeys.add(fieldKey);

        let required = false;
        if (hasOwn(rawField, 'required') && rawField.required !== undefined) {
          if (typeof rawField.required !== 'boolean') {
            return err(new ValidationError({ field: 'fields', reason: 'invalid_field' }));
          }
          required = rawField.required;
        }

        let description: string | undefined = undefined;
        if (hasOwn(rawField, 'description') && rawField.description !== undefined) {
          if (typeof rawField.description !== 'string') {
            return err(new ValidationError({ field: 'fields', reason: 'invalid_field' }));
          }
          description = rawField.description;
        }

        let normalizedOptions: Array<{ value: string; label: string }> | undefined = undefined;

        if (fieldType === 'select' || fieldType === 'multiselect') {
          if (
            !hasOwn(rawField, 'options') ||
            !Array.isArray(rawField.options) ||
            rawField.options.length === 0
          ) {
            return err(new ValidationError({ field: 'options', reason: 'missing_options' }));
          }

          normalizedOptions = [];
          for (const rawOpt of rawField.options) {
            if (
              !isPlainObject(rawOpt) ||
              !hasOwn(rawOpt, 'value') ||
              !isNonEmptyString(rawOpt.value) ||
              !hasOwn(rawOpt, 'label') ||
              !isNonEmptyString(rawOpt.label)
            ) {
              return err(new ValidationError({ field: 'options', reason: 'missing_options' }));
            }
            normalizedOptions.push({
              value: rawOpt.value,
              label: rawOpt.label,
            });
          }
        }

        const normalizedField: SettingsField = {
          key: fieldKey,
          type: fieldType,
          label: fieldLabel,
          required,
        };

        if (description !== undefined) {
          normalizedField.description = description;
        }

        if (normalizedOptions !== undefined) {
          normalizedField.options = normalizedOptions;
        }

        normalizedFields.push(normalizedField);
      }

      normalizedGroups.push({
        key: groupKey,
        label: groupLabel,
        fields: normalizedFields,
      });
    }

    return ok({ groups: normalizedGroups });
  } catch {
    return err(new ValidationError({ field: 'settings_schema', reason: 'invalid_type' }));
  }
}
