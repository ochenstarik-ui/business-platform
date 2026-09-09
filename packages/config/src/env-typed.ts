export type Ok<T> = {
  readonly ok: true;
  readonly value: T;
};

export type Err<E> = {
  readonly ok: false;
  readonly error: E;
};

export type Result<T, E> = Ok<T> | Err<E>;

export class ValidationError extends Error {
  readonly code = 'VALIDATION_ERROR' as const;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(details?: Readonly<Record<string, unknown>> | string) {
    super(typeof details === 'string' ? details : 'VALIDATION_ERROR');
    this.name = 'ValidationError';
    this.details = typeof details === 'string' ? { message: details } : details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static override [Symbol.hasInstance](instance: unknown): boolean {
    return (
      instance instanceof Error &&
      (instance.name === 'ValidationError' ||
        (instance as { code?: string }).code === 'VALIDATION_ERROR')
    );
  }
}

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function err<E>(error: E): Err<E> {
  return { ok: false, error };
}

export function readEnvInt(
  _name: string,
  _opts?: { default?: number; min?: number; max?: number; source?: Record<string, string | undefined> },
): Result<number, ValidationError> {
  throw new Error('не реализовано');
}

export function readEnvBool(
  _name: string,
  _opts?: { default?: boolean; source?: Record<string, string | undefined> },
): Result<boolean, ValidationError> {
  throw new Error('не реализовано');
}

export function readEnvList(
  _name: string,
  _opts?: { default?: readonly string[]; separator?: string; source?: Record<string, string | undefined> },
): Result<string[], ValidationError> {
  throw new Error('не реализовано');
}
