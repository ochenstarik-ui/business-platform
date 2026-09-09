/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export interface ReadEnvEnumOptions<T extends string> {
  readonly allowed: readonly T[];
  readonly default?: T;
  readonly source?: Record<string, string | undefined>;
  /** По умолчанию false (точное совпадение). */
  readonly caseInsensitive?: boolean;
}

/**
 * Reads an environment variable and validates that its value is one of the allowed enum values.
 * Server-only; returns a Result instead of throwing.
 */
export function readEnvEnum<T extends string>(
  name: string,
  opts: ReadEnvEnumOptions<T>,
): Result<T, ValidationError> {
  if (!opts || !Array.isArray(opts.allowed) || opts.allowed.length === 0) {
    return err(new ValidationError({ field: name, reason: 'empty_allowed' }));
  }

  const src = opts.source ?? (typeof process !== 'undefined' && process.env ? process.env : {});
  const raw = Object.prototype.hasOwnProperty.call(src, name) ? src[name] : undefined;

  if (raw === undefined) {
    if (opts.default !== undefined) {
      return ok(opts.default);
    }
    return err(new ValidationError({ field: name, reason: 'missing' }));
  }

  const trimmed = String(raw).trim();
  if (trimmed === '') {
    if (opts.default !== undefined) {
      return ok(opts.default);
    }
    return err(new ValidationError({ field: name, reason: 'missing' }));
  }

  if (opts.caseInsensitive === true) {
    const target = trimmed.toLowerCase();
    const matched = opts.allowed.find((candidate) => candidate.toLowerCase() === target);
    if (matched !== undefined) {
      return ok(matched);
    }
    return err(new ValidationError({ field: name, reason: 'invalid_enum' }));
  }

  const matched = opts.allowed.find((candidate) => candidate === trimmed);
  if (matched !== undefined) {
    return ok(matched);
  }

  return err(new ValidationError({ field: name, reason: 'invalid_enum' }));
}
