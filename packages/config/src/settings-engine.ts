/* eslint-disable boundaries/dependencies */
import { type Result, type ValidationError, ok } from '@krona/core';

import { type NormalizedSettingsSchema, normalizeSettingsSchema } from './settings-schema.js';
import { applySettingsDefaults } from './settings-defaults.js';
import { validateSettingsValues } from './settings-values.js';
import { diffSettingsValues } from './settings-diff.js';
import { parseSettingsValues, serializeSettingsValues } from './settings-storage.js';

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
  rawSchema: unknown,
): Result<SettingsEngine, ValidationError> {
  const normResult = normalizeSettingsSchema(rawSchema);
  if (!normResult.ok) {
    return normResult;
  }

  const schema = normResult.value;

  const engine: SettingsEngine = Object.freeze({
    schema,
    defaults: (): Result<Record<string, SettingsValue>, ValidationError> => {
      return applySettingsDefaults(schema, {});
    },
    accept: (incoming: unknown): Result<Record<string, SettingsValue>, ValidationError> => {
      const defaultsResult = applySettingsDefaults(schema, incoming);
      if (!defaultsResult.ok) {
        return defaultsResult;
      }

      const validateResult = validateSettingsValues(schema, defaultsResult.value);
      if (!validateResult.ok) {
        return validateResult;
      }

      return ok(validateResult.value.values);
    },
    changes: (previous: unknown, next: unknown): Result<unknown, ValidationError> => {
      return diffSettingsValues(previous, next);
    },
    store: (values: unknown): Result<string, ValidationError> => {
      return serializeSettingsValues(values);
    },
    load: (raw: unknown): Result<Record<string, SettingsValue>, ValidationError> => {
      return parseSettingsValues(raw);
    },
  });

  return ok(engine);
}
