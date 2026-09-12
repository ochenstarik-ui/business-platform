/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export const FIELD_TYPES = [
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'select',
  'multiselect',
  'json',
] as const;
export type SettingsFieldType = (typeof FIELD_TYPES)[number];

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

export function normalizeSettingsSchema(
  _input: unknown,
): Result<NormalizedSettingsSchema, ValidationError> {
  throw new Error('не реализовано');
}
