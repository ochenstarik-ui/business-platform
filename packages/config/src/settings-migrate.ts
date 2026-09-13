/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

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

export function migrateSettingsValues(
  previousValues: unknown,
  previousSchema: NormalizedSettingsSchema,
  nextSchema: NormalizedSettingsSchema,
): Result<SettingsMigration, ValidationError> {
  void previousValues;
  void previousSchema;
  void nextSchema;
  throw new Error('не реализовано');
}
