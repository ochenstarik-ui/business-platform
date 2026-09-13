/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema as _NormalizedSettingsSchema } from './settings-schema.js';

export type SettingsValue = string | boolean | readonly string[];

export function extractSettingsDefaults(
  _schema: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  throw new Error('не реализовано');
}

export function applySettingsDefaults(
  _schema: unknown,
  _provided: unknown,
): Result<Record<string, SettingsValue>, ValidationError> {
  throw new Error('не реализовано');
}
