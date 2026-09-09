/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export interface ReadEnvEnumOptions<T extends string> {
  readonly allowed: readonly T[];
  readonly default?: T;
  readonly source?: Record<string, string | undefined>;
  /** По умолчанию false (точное совпадение). */
  readonly caseInsensitive?: boolean;
}

export function readEnvEnum<T extends string>(
  name: string,
  opts: ReadEnvEnumOptions<T>,
): Result<T, ValidationError> {
  void name;
  void opts;
  throw new Error('не реализовано');
}
