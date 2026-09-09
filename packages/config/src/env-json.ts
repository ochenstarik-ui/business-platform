/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

export interface ReadEnvJsonOptions {
  readonly default?: unknown;
  readonly source?: Record<string, string | undefined>;
}

export function readEnvJson(
  name: string,
  opts?: ReadEnvJsonOptions,
): Result<unknown, ValidationError> {
  void name;
  void opts;
  throw new Error('не реализовано');
}
