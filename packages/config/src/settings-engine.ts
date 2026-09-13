/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';
import { type NormalizedSettingsSchema } from './settings-schema.js';

export type SettingsValue = string | boolean | readonly string[];

export interface SettingsEngine {
  readonly schema: NormalizedSettingsSchema;
  /** стартовые значения для нового тенанта */
  readonly defaults: () => Result<Record<string, SettingsValue>, ValidationError>;
  /** принять значения от тенанта: добрать отсутствующие и провалидировать */
  readonly accept: (incoming: unknown) => Result<Record<string, SettingsValue>, ValidationError>;
  /** что изменилось между двумя наборами (только ключи и вид изменения) */
  readonly changes: (previous: unknown, next: unknown) => Result<unknown, ValidationError>;
  /** строка для БД и обратно */
  readonly store: (values: unknown) => Result<string, ValidationError>;
  readonly load: (raw: unknown) => Result<Record<string, SettingsValue>, ValidationError>;
}

export function createSettingsEngine(
  _rawSchema: unknown,
): Result<SettingsEngine, ValidationError> {
  throw new Error('не реализовано');
}
