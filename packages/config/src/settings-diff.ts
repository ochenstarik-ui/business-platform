/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export type SettingsChangeKind = 'added' | 'removed' | 'changed';

export interface SettingsChange {
  readonly key: string;
  readonly change: SettingsChangeKind;
}

export interface SettingsDiff {
  readonly changes: readonly SettingsChange[];
}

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

function areValuesEqual(a: SettingsValue, b: SettingsValue): boolean {
  if (typeof a !== typeof b) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      return false;
    }
    if (a.length !== b.length) {
      return false;
    }
    const sortedA = [...a].sort(compareKeys);
    const sortedB = [...b].sort(compareKeys);
    for (let i = 0; i < sortedA.length; i++) {
      if (sortedA[i] !== sortedB[i]) {
        return false;
      }
    }
    return true;
  }
  return a === b;
}

export function diffSettingsValues(
  previous: unknown,
  next: unknown,
): Result<SettingsDiff, ValidationError> {
  try {
    if (!isPlainObject(previous)) {
      return err(new ValidationError({ field: 'previous', reason: 'invalid_type' }));
    }
    if (!isPlainObject(next)) {
      return err(new ValidationError({ field: 'next', reason: 'invalid_type' }));
    }

    const prevKeys = Object.keys(previous)
      .filter((k) => hasOwn(previous, k))
      .sort(compareKeys);

    for (const key of prevKeys) {
      const val = previous[key];
      if (!isValidSettingsValue(val)) {
        return err(new ValidationError({ field: key, reason: 'invalid_value' }));
      }
    }

    const nextKeys = Object.keys(next)
      .filter((k) => hasOwn(next, k))
      .sort(compareKeys);

    for (const key of nextKeys) {
      const val = next[key];
      if (!isValidSettingsValue(val)) {
        return err(new ValidationError({ field: key, reason: 'invalid_value' }));
      }
    }

    const allKeys = new Set<string>();
    for (const k of prevKeys) {
      allKeys.add(k);
    }
    for (const k of nextKeys) {
      allKeys.add(k);
    }

    const sortedAllKeys = Array.from(allKeys).sort(compareKeys);
    const changes: SettingsChange[] = [];

    for (const key of sortedAllKeys) {
      const inPrev = hasOwn(previous, key);
      const inNext = hasOwn(next, key);

      if (!inPrev && inNext) {
        changes.push(
          Object.freeze({
            key,
            change: 'added' as const,
          }),
        );
      } else if (inPrev && !inNext) {
        changes.push(
          Object.freeze({
            key,
            change: 'removed' as const,
          }),
        );
      } else if (inPrev && inNext) {
        const prevVal = previous[key] as SettingsValue;
        const nextVal = next[key] as SettingsValue;
        if (!areValuesEqual(prevVal, nextVal)) {
          changes.push(
            Object.freeze({
              key,
              change: 'changed' as const,
            }),
          );
        }
      }
    }

    const result: SettingsDiff = Object.freeze({
      changes: Object.freeze(changes),
    });

    return ok(result);
  } catch {
    return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
  }
}
