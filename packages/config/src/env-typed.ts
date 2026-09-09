/* eslint-disable boundaries/dependencies */
import { ValidationError, ok, err, type Result } from '@krona/core';
import { readEnv } from './env.js';

function validationError(message: string, extra?: Record<string, unknown>): ValidationError {
  return new ValidationError({ message, ...extra });
}

function getRawEnv(
  name: string,
  source?: Record<string, string | undefined>,
): { isPresent: boolean; value: string | undefined } {
  const src = source ?? (typeof process !== 'undefined' ? process.env : {});
  const res = readEnv(src, [{ key: name, kind: 'string' }]);
  if (res.ok && Object.prototype.hasOwnProperty.call(res.value, name)) {
    return { isPresent: true, value: String(res.value[name]) };
  }
  return { isPresent: false, value: undefined };
}

export interface ReadEnvIntOptions {
  readonly default?: number;
  readonly min?: number;
  readonly max?: number;
  readonly source?: Record<string, string | undefined>;
}

export function readEnvInt(
  name: string,
  opts?: ReadEnvIntOptions,
): Result<number, ValidationError> {
  if (opts?.min !== undefined && !Number.isInteger(opts.min)) {
    return err(validationError(`Option "min" must be an integer: ${opts.min}`));
  }
  if (opts?.max !== undefined && !Number.isInteger(opts.max)) {
    return err(validationError(`Option "max" must be an integer: ${opts.max}`));
  }
  if (opts?.min !== undefined && opts?.max !== undefined && opts.min > opts.max) {
    return err(
      validationError(
        `Option "min" (${opts.min}) cannot be greater than "max" (${opts.max})`,
      ),
    );
  }

  const { isPresent, value: raw } = getRawEnv(name, opts?.source);

  if (!isPresent) {
    if (opts?.default !== undefined) {
      return ok(opts.default);
    }
    return err(validationError(`Missing required environment variable: ${name}`));
  }

  const trimmed = raw!.trim();
  if (trimmed === '' || !/^[+-]?\d+$/.test(trimmed)) {
    return err(validationError(`Environment variable "${name}" is not an integer: "${raw}"`));
  }

  const num = Number(trimmed);
  if (!Number.isInteger(num)) {
    return err(validationError(`Environment variable "${name}" is not an integer: "${raw}"`));
  }

  const normalizedNum = Object.is(num, -0) ? 0 : num;

  if (opts?.min !== undefined && normalizedNum < opts.min) {
    return err(
      validationError(
        `Environment variable "${name}" (${normalizedNum}) is less than min (${opts.min})`,
      ),
    );
  }

  if (opts?.max !== undefined && normalizedNum > opts.max) {
    return err(
      validationError(
        `Environment variable "${name}" (${normalizedNum}) is greater than max (${opts.max})`,
      ),
    );
  }

  return ok(normalizedNum);
}

export interface ReadEnvBoolOptions {
  readonly default?: boolean;
  readonly source?: Record<string, string | undefined>;
}

export function readEnvBool(
  name: string,
  opts?: ReadEnvBoolOptions,
): Result<boolean, ValidationError> {
  const { isPresent, value: raw } = getRawEnv(name, opts?.source);

  if (!isPresent) {
    if (opts?.default !== undefined) {
      return ok(opts.default);
    }
    return err(validationError(`Missing required environment variable: ${name}`));
  }

  const normalized = raw!.trim().toLowerCase();
  switch (normalized) {
    case 'true':
    case '1':
    case 'yes':
    case 'on':
      return ok(true);
    case 'false':
    case '0':
    case 'no':
    case 'off':
      return ok(false);
    default:
      return err(
        validationError(
          `Environment variable "${name}" is not a boolean: "${raw}"`,
        ),
      );
  }
}

export interface ReadEnvListOptions {
  readonly default?: readonly string[];
  readonly separator?: string;
  readonly source?: Record<string, string | undefined>;
}

export function readEnvList(
  name: string,
  opts?: ReadEnvListOptions,
): Result<string[], ValidationError> {
  const { isPresent, value: raw } = getRawEnv(name, opts?.source);

  if (!isPresent) {
    if (opts?.default !== undefined) {
      return ok([...opts.default]);
    }
    return err(validationError(`Missing required environment variable: ${name}`));
  }

  const trimmed = raw!.trim();
  if (trimmed === '') {
    if (opts?.default !== undefined) {
      return ok([...opts.default]);
    }
    return ok([]);
  }

  const separator = opts?.separator ?? ',';
  const items = raw!
    .split(separator)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (items.length === 0 && opts?.default !== undefined) {
    return ok([...opts.default]);
  }

  return ok(items);
}
