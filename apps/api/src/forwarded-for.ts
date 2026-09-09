import { type Result, ValidationError } from '@krona/core';

export function parseForwardedFor(
  header: string | string[] | undefined,
): Result<string, ValidationError> {
  void header;
  throw new Error('не реализовано');
}
