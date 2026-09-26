import { type Result, ValidationError, err, ok } from '@krona/core';
import { isPlainObject } from './plain-object.js';
import { type NormalizedSettingsSchema, type SettingsField } from './settings-schema.js';

export interface ValidatedSettingsValues {
  values: Record<string, string | boolean | string[]>;
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isSettingsRecord(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    Object.prototype.toString.call(val) === '[object Object]'
  );
}

const INTEGER_REGEX = /^-?\d+$/;
const MONEY_REGEX = /^\d+$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

/**
 * Validates settings values against a normalized settings schema descriptor.
 *
 * Requirements:
 * 1. input not object / null -> err(field:'values', reason:'invalid_type'). Prototype-safe.
 * 2. Key not in schema -> err(field:<key>, reason:'unknown_key').
 *    Required missing field -> err(field:<key>, reason:'required').
 * 3. Type validations:
 *    - text: non-empty string (or empty if !required); not string -> invalid_value.
 *    - integer/money: string of integer minor units: ^-?\d+$ (money: ^\d+$). Not match -> invalid_value.
 *    - boolean: strictly true/false. Otherwise -> invalid_value.
 *    - date: ^\d{4}-\d{2}-\d{2}$; datetime: ISO ^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?. Not match -> invalid_value.
 *    - select: string in options[].value; otherwise -> value_not_in_options.
 *    - multiselect: array of strings, all in options[].value, without duplicates; otherwise -> value_not_in_options.
 *    - json: string, valid JSON.parse; otherwise -> invalid_json.
 * 4. Result values contains only schema keys in normalized form (boolean as boolean, multiselect as string[], rest as string). Input not mutated.
 * 5. Returns first error. Result only, never throws. Error details { field, reason } without raw values.
 */
export function validateSettingsValues(
  schema: NormalizedSettingsSchema,
  input: unknown,
): Result<ValidatedSettingsValues, ValidationError> {
  try {
    if (!isSettingsRecord(input)) {
      return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
    }

    if (!schema || !isPlainObject(schema) || !Array.isArray(schema.groups)) {
      return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
    }

    const fieldMap = new Map<string, SettingsField>();
    for (const group of schema.groups) {
      if (isPlainObject(group) && Array.isArray(group.fields)) {
        for (const field of group.fields) {
          if (isPlainObject(field) && typeof field.key === 'string' && !fieldMap.has(field.key)) {
            fieldMap.set(field.key, field);
          }
        }
      }
    }

    // 1. Check for unknown keys in input
    for (const key of Object.keys(input)) {
      if (!fieldMap.has(key)) {
        return err(new ValidationError({ field: key, reason: 'unknown_key' }));
      }
    }

    const values: Record<string, string | boolean | string[]> = {};

    // 2. Validate fields according to schema
    for (const field of fieldMap.values()) {
      if (!hasOwn(input, field.key)) {
        if (field.required) {
          return err(new ValidationError({ field: field.key, reason: 'required' }));
        }
        continue;
      }

      const val = input[field.key];
      if (val === undefined) {
        if (field.type !== 'boolean') {
          if (field.required) {
            return err(new ValidationError({ field: field.key, reason: 'required' }));
          }
          continue;
        }
      }

      switch (field.type) {
        case 'text': {
          if (typeof val !== 'string') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          if (field.required && val === '') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'integer': {
          if (typeof val !== 'string' || !INTEGER_REGEX.test(val)) {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'money': {
          if (typeof val !== 'string' || !MONEY_REGEX.test(val)) {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'boolean': {
          if (typeof val !== 'boolean') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'date': {
          if (typeof val !== 'string') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          if (field.required && val === '') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          if (val !== '' && !DATE_REGEX.test(val)) {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'datetime': {
          if (typeof val !== 'string') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          if (field.required && val === '') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          if (val !== '' && !DATETIME_REGEX.test(val)) {
            return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'select': {
          const allowed = new Set<string>((field.options ?? []).map((opt) => opt.value));
          if (typeof val !== 'string' || !allowed.has(val)) {
            return err(new ValidationError({ field: field.key, reason: 'value_not_in_options' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'multiselect': {
          if (!Array.isArray(val)) {
            return err(new ValidationError({ field: field.key, reason: 'value_not_in_options' }));
          }
          const allowed = new Set<string>((field.options ?? []).map((opt) => opt.value));
          const seen = new Set<string>();
          for (const item of val) {
            if (typeof item !== 'string' || !allowed.has(item) || seen.has(item)) {
              return err(
                new ValidationError({ field: field.key, reason: 'value_not_in_options' }),
              );
            }
            seen.add(item);
          }
          Object.defineProperty(values, field.key, {
            value: [...val],
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        case 'json': {
          if (typeof val !== 'string') {
            return err(new ValidationError({ field: field.key, reason: 'invalid_json' }));
          }
          try {
            JSON.parse(val);
          } catch {
            return err(new ValidationError({ field: field.key, reason: 'invalid_json' }));
          }
          Object.defineProperty(values, field.key, {
            value: val,
            enumerable: true,
            writable: true,
            configurable: true,
          });
          break;
        }

        default: {
          return err(new ValidationError({ field: field.key, reason: 'invalid_value' }));
        }
      }
    }

    return ok({ values });
  } catch {
    return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
  }
}
