/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export interface ValidatedSettingsValues {
  values: Record<string, string | boolean | string[]>;
}

export function validateSettingsValues(
  _schema: NormalizedSettingsSchema,
  _input: unknown,
): Result<ValidatedSettingsValues, ValidationError> {
  throw new Error('не реализовано');
}
