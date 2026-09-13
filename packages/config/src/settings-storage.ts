/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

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

function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function isStringArray(val: unknown): val is readonly string[] {
  if (!Array.isArray(val)) {
    return false;
  }
  for (let i = 0; i < val.length; i++) {
    if (typeof val[i] !== 'string') {
      return false;
    }
  }
  return true;
}

function isValidSettingsValue(val: unknown): val is SettingsValue {
  if (typeof val === 'string' || typeof val === 'boolean') {
    return true;
  }
  return isStringArray(val);
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Serializes a tenant settings values map into a canonical, deterministic JSON string.
 *
 * Requirements:
 * 1. Not object / null / array -> err(field:'values', reason:'invalid_type').
 * 2. Value not string | boolean | string[] (array only strings) -> err(field:<key>, reason:'invalid_value').
 * 3. Canonical form: keys sorted ascending via < / > (NOT localeCompare).
 *    Order of elements inside arrays preserved as-is.
 * 4. Determinism: objects with identical content produce identical strings.
 * 5. Input not mutated. Prototype-safe (only own keys).
 * 6. Numbers/money must come as minor unit strings; no numeric types.
 * 7. Never throws; returns first error; values never reflected in error.
 */
export function serializeSettingsValues(
  values: unknown,
): Result<string, ValidationError> {
  try {
    if (!isPlainObject(values)) {
      return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
    }

    const sortedKeys = Object.keys(values)
      .filter((k) => hasOwn(values, k))
      .sort(compareKeys);

    for (const key of sortedKeys) {
      if (isUnsafeKey(key)) {
        return err(new ValidationError({ field: key, reason: 'unsafe_key' }));
      }
      const val = values[key];
      if (!isValidSettingsValue(val)) {
        return err(new ValidationError({ field: key, reason: 'invalid_value' }));
      }
    }

    const pairs: string[] = [];
    for (const key of sortedKeys) {
      const val = values[key];
      pairs.push(`${JSON.stringify(key)}:${JSON.stringify(val)}`);
    }

    return ok(`{${pairs.join(',')}}`);
  } catch {
    return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
  }
}

/**
 * Parses and validates a raw JSON string of tenant settings values.
 *
 * Requirements:
 * 1. Not string -> err(field:'raw', reason:'invalid_type').
 * 2. Invalid JSON -> err(reason:'invalid_json') (never throws).
 * 3. Parsed result not object / array / null -> err(field:'raw', reason:'invalid_type').
 * 4. Dangerous keys (__proto__, constructor, prototype) -> err(field:<key>, reason:'unsafe_key').
 * 5. Prototype-safe: properties defined via Object.defineProperty.
 * 6. Value not string | boolean | string[] -> err(field:<key>, reason:'invalid_value').
 * 7. Roundtrip: parse(serialize(x)) equals x for valid x.
 * 8. Never throws; returns first error; values never reflected in error.
 */
export function parseSettingsValues(
  raw: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  try {
    if (typeof raw !== 'string') {
      return err(new ValidationError({ field: 'raw', reason: 'invalid_type' }));
    }

    let unsafeKey: string | undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw, (key, value) => {
        if (isUnsafeKey(key) && unsafeKey === undefined) {
          unsafeKey = key;
        }
        return value;
      });
    } catch {
      return err(new ValidationError({ reason: 'invalid_json' }));
    }

    if (!isPlainObject(parsed)) {
      return err(new ValidationError({ field: 'raw', reason: 'invalid_type' }));
    }

    if (unsafeKey !== undefined) {
      return err(new ValidationError({ field: unsafeKey, reason: 'unsafe_key' }));
    }

    const rawKeys = Object.getOwnPropertyNames(parsed);
    for (const key of rawKeys) {
      if (isUnsafeKey(key)) {
        return err(new ValidationError({ field: key, reason: 'unsafe_key' }));
      }
      const val = (parsed as Record<string, unknown>)[key];
      if (!isValidSettingsValue(val)) {
        return err(new ValidationError({ field: key, reason: 'invalid_value' }));
      }
    }

    const result: Record<string, SettingsValue> = {};
    for (const key of rawKeys) {
      const val = (parsed as Record<string, unknown>)[key] as SettingsValue;
      Object.defineProperty(result, key, {
        value: Array.isArray(val) ? [...val] : val,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }

    return ok(result);
  } catch {
    return err(new ValidationError({ field: 'raw', reason: 'invalid_type' }));
  }
}
