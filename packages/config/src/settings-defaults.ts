/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';
export type { NormalizedSettingsSchema } from './settings-schema.js';

export type SettingsValue = string | boolean | readonly string[];

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    Object.prototype.toString.call(val) === '[object Object]'
  );
}

export function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function createSortedFrozenRecord(
  entries: Record<string, SettingsValue>,
): Record<string, SettingsValue> {
  const sortedKeys = Object.keys(entries).sort(compareKeys);
  const result: Record<string, SettingsValue> = {};
  for (const key of sortedKeys) {
    const val = entries[key];
    Object.defineProperty(result, key, {
      value: Array.isArray(val) ? Object.freeze([...val]) : val,
      enumerable: true,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(result);
}

export function extractSettingsDefaults(
  schema: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  try {
    if (!isPlainObject(schema) || !Array.isArray(schema.groups)) {
      return err(new ValidationError({ field: 'schema', reason: 'invalid_type' }));
    }

    const temp: Record<string, SettingsValue> = {};
    const seenKeys = new Set<string>();

    for (const group of schema.groups) {
      if (!isPlainObject(group) || !Array.isArray(group.fields)) {
        continue;
      }
      for (const field of group.fields) {
        if (!isPlainObject(field) || typeof field.key !== 'string' || field.key.length === 0) {
          continue;
        }
        if (isUnsafeKey(field.key)) {
          continue;
        }
        if (seenKeys.has(field.key)) {
          continue;
        }
        seenKeys.add(field.key);

        const isRequired = Boolean(field.required);

        switch (field.type) {
          case 'text': {
            if (!isRequired) {
              temp[field.key] = '';
            }
            break;
          }
          case 'integer': {
            temp[field.key] = '0';
            break;
          }
          case 'money': {
            temp[field.key] = '0';
            break;
          }
          case 'boolean': {
            temp[field.key] = false;
            break;
          }
          case 'date':
          case 'datetime': {
            if (!isRequired) {
              temp[field.key] = '';
            }
            break;
          }
          case 'select': {
            const options = field.options;
            if (
              !Array.isArray(options) ||
              options.length === 0 ||
              !isPlainObject(options[0]) ||
              typeof (options[0] as { value?: unknown }).value !== 'string' ||
              (options[0] as { value: string }).value.length === 0
            ) {
              return err(new ValidationError({ field: field.key, reason: 'missing_options' }));
            }
            temp[field.key] = (options[0] as { value: string }).value;
            break;
          }
          case 'multiselect': {
            temp[field.key] = Object.freeze([]);
            break;
          }
          case 'json': {
            temp[field.key] = '{}';
            break;
          }
          default: {
            break;
          }
        }
      }
    }

    return ok(createSortedFrozenRecord(temp));
  } catch {
    return err(new ValidationError({ field: 'schema', reason: 'invalid_type' }));
  }
}

export function applySettingsDefaults(
  schema: unknown,
  provided: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  try {
    if (!isPlainObject(schema) || !Array.isArray(schema.groups)) {
      return err(new ValidationError({ field: 'schema', reason: 'invalid_type' }));
    }

    if (!isPlainObject(provided)) {
      return err(new ValidationError({ field: 'provided', reason: 'invalid_type' }));
    }

    const fieldMap = new Map<string, Record<string, unknown>>();
    for (const group of schema.groups) {
      if (isPlainObject(group) && Array.isArray(group.fields)) {
        for (const field of group.fields) {
          if (
            isPlainObject(field) &&
            typeof field.key === 'string' &&
            !isUnsafeKey(field.key) &&
            !fieldMap.has(field.key)
          ) {
            fieldMap.set(field.key, field);
          }
        }
      }
    }

    // Check for unknown or unsafe keys in provided
    const ownKeys = Object.keys(provided);
    for (const key of ownKeys) {
      if (isUnsafeKey(key) || !fieldMap.has(key)) {
        return err(new ValidationError({ field: key, reason: 'unknown_key' }));
      }
    }

    if (hasOwn(provided, '__proto__')) {
      return err(new ValidationError({ field: '__proto__', reason: 'unknown_key' }));
    }

    // Extract defaults
    const defaultsResult = extractSettingsDefaults(schema);
    if (!defaultsResult.ok) {
      return defaultsResult;
    }
    const defaults = defaultsResult.value;

    const combined: Record<string, SettingsValue> = {};
    for (const key of fieldMap.keys()) {
      if (hasOwn(provided, key)) {
        const val = (provided as Record<string, unknown>)[key];
        combined[key] = Array.isArray(val) ? Object.freeze([...val]) : (val as SettingsValue);
      } else if (hasOwn(defaults, key)) {
        const defVal = defaults[key];
        if (defVal !== undefined) {
          combined[key] = defVal;
        }
      }
    }

    return ok(createSortedFrozenRecord(combined));
  } catch {
    return err(new ValidationError({ field: 'schema', reason: 'invalid_type' }));
  }
}
