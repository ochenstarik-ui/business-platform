/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export interface ReadEnvJsonOptions {
  readonly default?: unknown;
  readonly source?: Record<string, string | undefined>;
}

/**
 * Reads an environment variable, parses its value as JSON, and returns a Result.
 * Server-only; does not throw on invalid JSON or missing variables.
 */
export function readEnvJson(
  name: string,
  opts?: ReadEnvJsonOptions,
): Result<unknown, ValidationError> {
  const src = opts?.source ?? (typeof process !== 'undefined' && process.env ? process.env : {});
  const raw = Object.prototype.hasOwnProperty.call(src, name) ? src[name] : undefined;

  const hasDefault = opts !== undefined && 'default' in opts;

  if (raw === undefined || raw === null) {
    if (hasDefault) {
      return ok(opts!.default);
    }
    return err(new ValidationError({ field: name, reason: 'missing' }));
  }

  const trimmed = String(raw).trim();
  if (trimmed === '') {
    if (hasDefault) {
      return ok(opts!.default);
    }
    return err(new ValidationError({ field: name, reason: 'missing' }));
  }

  try {
    const parsed = JSON.parse(trimmed);
    return ok(parsed);
  } catch {
    return err(new ValidationError({ field: name, reason: 'invalid_json' }));
  }
}
