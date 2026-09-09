import { type Result, ValidationError } from '@krona/core';

export interface ParseBooleanParamOptions {
  readonly field?: string;
  readonly default?: boolean;
}

export function parseBooleanParam(
  raw: string | string[] | undefined,
  opts?: ParseBooleanParamOptions,
): Result<boolean, ValidationError> {
  void raw;
  void opts;
  throw new Error('не реализовано');
}
