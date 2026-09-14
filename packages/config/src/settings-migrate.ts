/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';
import { type NormalizedSettingsSchema, type SettingsField } from './settings-schema.js';
import { extractSettingsDefaults, isUnsafeKey } from './settings-defaults.js';
import { freezeDeep } from './freeze-deep.js';

export interface SettingsMigrationConflict {
  /** Ключ поля — плоский `field.key`, как в settings-values/settings-defaults. */
  readonly key: string;
  /** 'type_changed' | 'options_narrowed' | 'now_required' */
  readonly reason: string;
}

export interface SettingsMigration {
  /** Значения под новую схему: перенесённые + умолчания для новых полей. */
  readonly values: Readonly<Record<string, unknown>>;
  /** Ключи, перенесённые как есть. */
  readonly carried: readonly string[];
  /** Ключи, которых нет в новой схеме — значения отброшены. */
  readonly dropped: readonly string[];
  /** Новые поля, получившие значение по умолчанию. */
  readonly defaulted: readonly string[];
  /** Поля, требующие решения человека; значение оставлено умолчанием. */
  readonly conflicts: readonly SettingsMigrationConflict[];
}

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

function getDefaultValue(field: SettingsField, defaults: Record<string, unknown>): unknown {
  if (hasOwn(defaults, field.key)) {
    return defaults[field.key];
  }
  return undefined;
}



function compareStrings(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function extractFields(schema: NormalizedSettingsSchema): Map<string, SettingsField> {
  const fields = new Map<string, SettingsField>();
  if (!schema || !Array.isArray(schema.groups)) {
    return fields;
  }
  for (const group of schema.groups) {
    if (!group || !Array.isArray(group.fields)) {
      continue;
    }
    for (const field of group.fields) {
      if (field && typeof field.key === 'string' && field.key.length > 0) {
        if (isUnsafeKey(field.key)) {
          continue;
        }
        if (!fields.has(field.key)) {
          fields.set(field.key, field);
        }
      }
    }
  }
  return fields;
}

export function migrateSettingsValues(
  previousValues: unknown,
  previousSchema: NormalizedSettingsSchema,
  nextSchema: NormalizedSettingsSchema,
): Result<SettingsMigration, ValidationError> {
  if (!isPlainObject(previousValues)) {
    return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
  }

  try {
    const defaultsResult = extractSettingsDefaults(nextSchema);
    if (!defaultsResult.ok) {
      return defaultsResult;
    }
    const nextDefaults = defaultsResult.value;

    const prevFields = extractFields(previousSchema);
    const nextFields = extractFields(nextSchema);

    const carried: string[] = [];
    const dropped: string[] = [];
    const defaulted: string[] = [];
    const conflicts: SettingsMigrationConflict[] = [];
    const nextValues: Record<string, unknown> = Object.create(null);

    // 1. Fields only in previous schema -> dropped
    for (const key of prevFields.keys()) {
      if (isUnsafeKey(key)) {
        continue;
      }
      if (!nextFields.has(key)) {
        dropped.push(key);
      }
    }

    // 2. Process all fields in next schema
    for (const [key, nextField] of nextFields.entries()) {
      if (isUnsafeKey(key)) {
        continue;
      }
      const prevField = prevFields.get(key);
      const defVal = getDefaultValue(nextField, nextDefaults);

      // New field: only in next schema -> defaulted
      if (!prevField) {
        defaulted.push(key);
        if (defVal !== undefined) {
          nextValues[key] = defVal;
        }
        continue;
      }

      // Field exists in both schemas
      // Check 1: type changed
      if (prevField.type !== nextField.type) {
        conflicts.push({ key, reason: 'type_changed' });
        if (defVal !== undefined) {
          nextValues[key] = defVal;
        }
        continue;
      }

      // Check 2: select / multiselect options narrowed
      if (nextField.type === 'select' || nextField.type === 'multiselect') {
        const newOptions = new Set<string>((nextField.options ?? []).map((o) => o.value));

        if (nextField.type === 'select') {
          if (hasOwn(previousValues, key)) {
            const oldVal = (previousValues as Record<string, unknown>)[key];
            if (oldVal !== undefined && oldVal !== null && oldVal !== '') {
              if (typeof oldVal !== 'string' || !newOptions.has(oldVal)) {
                conflicts.push({ key, reason: 'options_narrowed' });
                if (defVal !== undefined) {
                  nextValues[key] = defVal;
                }
                continue;
              }
            }
          }
        } else {
          // multiselect
          if (hasOwn(previousValues, key)) {
            const oldVal = (previousValues as Record<string, unknown>)[key];
            if (oldVal !== undefined && oldVal !== null) {
              if (!Array.isArray(oldVal)) {
                conflicts.push({ key, reason: 'options_narrowed' });
                if (defVal !== undefined) {
                  nextValues[key] = defVal;
                }
                continue;
              }
              const hasNarrowed = oldVal.some(
                (item) => typeof item !== 'string' || !newOptions.has(item),
              );
              if (hasNarrowed) {
                conflicts.push({ key, reason: 'options_narrowed' });
                if (defVal !== undefined) {
                  nextValues[key] = defVal;
                }
                continue;
              }
            }
          }
        }
      }

      // Check 3: now_required
      // Requirement 8: Field became required: true, and old value is missing or empty string
      if (nextField.required) {
        const hasOldVal = hasOwn(previousValues, key);
        const oldVal = hasOldVal ? (previousValues as Record<string, unknown>)[key] : undefined;
        const isMissingOrEmpty =
          !hasOldVal || oldVal === undefined || oldVal === null || oldVal === '';

        if (isMissingOrEmpty) {
          conflicts.push({ key, reason: 'now_required' });
          if (defVal !== undefined) {
            nextValues[key] = defVal;
          }
          continue;
        }
      }

      // Value resolution: carried or defaulted
      if (hasOwn(previousValues, key)) {
        carried.push(key);
        const val = (previousValues as Record<string, unknown>)[key];
        nextValues[key] = Array.isArray(val) ? [...val] : val;
      } else {
        defaulted.push(key);
        if (defVal !== undefined) {
          nextValues[key] = defVal;
        }
      }
    }

    // Sort all arrays using compareStrings (< / >)
    carried.sort(compareStrings);
    dropped.sort(compareStrings);
    defaulted.sort(compareStrings);
    conflicts.sort((a, b) => compareStrings(a.key, b.key));

    const sortedKeys = Object.keys(nextValues).sort(compareStrings);
    const finalValues: Record<string, unknown> = {};
    for (const k of sortedKeys) {
      if (isUnsafeKey(k)) {
        continue;
      }
      Object.defineProperty(finalValues, k, {
        value: nextValues[k],
        enumerable: true,
        writable: false,
        configurable: false,
      });
    }

    const migration: SettingsMigration = {
      values: finalValues,
      carried,
      dropped,
      defaulted,
      conflicts,
    };

    return ok(freezeDeep(migration));
  } catch {
    return err(new ValidationError({ reason: 'migration_failed' }));
  }
}
