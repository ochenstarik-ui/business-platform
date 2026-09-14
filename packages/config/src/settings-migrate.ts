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
  void previousValues;
  void previousSchema;
  void nextSchema;
  void hasOwn;
  void isPlainObject;
  void getDefaultValue;
  void compareStrings;
  void extractFields;
  void isUnsafeKey;
  void extractSettingsDefaults;
  void err;
  void ok;
  void freezeDeep;
  throw new Error('не реализовано');
}
