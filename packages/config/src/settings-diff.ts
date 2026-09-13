/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export type SettingsChangeKind = 'added' | 'removed' | 'changed';
export interface SettingsChange {
  readonly key: string;
  readonly change: SettingsChangeKind;
}
export interface SettingsDiff {
  readonly changes: readonly SettingsChange[];
}

export type SettingsValue = string | boolean | readonly string[];

export function diffSettingsValues(
  previous: unknown,
  next: unknown,
): Result<SettingsDiff, ValidationError> {
  void previous;
  void next;
  throw new Error('не реализовано');
}
