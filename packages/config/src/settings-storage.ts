/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export type SettingsValue = string | boolean | readonly string[];

export function serializeSettingsValues(
  _values: unknown,
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function parseSettingsValues(
  _raw: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  throw new Error('не реализовано');
}
