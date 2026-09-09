import { type Result, ValidationError } from '@krona/core';

export function parseFields(
  raw: string | undefined,
  allowed: readonly string[],
): Result<string[], ValidationError> {
  void raw;
  void allowed;
  throw new Error('не реализовано');
}
