/* eslint-disable boundaries/dependencies */
import { readEnv } from "./env.js";
import type {
  ValidationError as CoreValidationError,
  Result,
  Ok,
  Err,
} from "../../core/dist/index.js";

const corePkg = "@krona/core";
// Dynamic import to avoid tsc TS6059 rootDir boundary violation in tsconfig
const coreMod: Record<string, unknown> | null = (await import(
  /* @vite-ignore */ corePkg
).catch(() => null)) as Record<string, unknown> | null;

export type ValidationError = CoreValidationError;
// eslint-disable-next-line no-redeclare
export const ValidationError: typeof CoreValidationError =
  (coreMod?.ValidationError as unknown as typeof CoreValidationError) ??
  (Error as unknown as typeof CoreValidationError);

export type { Result, Ok, Err };

export const ok: <T>(value: T) => Ok<T> =
  (coreMod?.ok as (<T>(value: T) => Ok<T>) | undefined) ??
  (<T>(value: T): Ok<T> => ({ ok: true, value }));

export const err: <E>(error: E) => Err<E> =
  (coreMod?.err as (<E>(error: E) => Err<E>) | undefined) ??
  (<E>(error: E): Err<E> => ({ ok: false, error }));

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
