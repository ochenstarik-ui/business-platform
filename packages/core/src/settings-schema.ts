import { ValidationError } from './errors.js';
import type { CoreFieldType } from './field-coerce.js';
import { type Result } from './result.js';

export interface SettingsField {
  readonly key: string;
  readonly type: CoreFieldType;
  readonly label: string;
}

export interface SettingsGroup {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly SettingsField[];
}

export interface SettingsSchema {
  readonly groups: readonly SettingsGroup[];
}

export function validateSettingsSchema(
  _schema: unknown,
): Result<SettingsSchema, ValidationError> {
  throw new Error('не реализовано');
}
