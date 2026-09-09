import { type Result, ValidationError } from '@krona/core';

export function parseCookies(
  header: string | undefined,
): Result<Record<string, string>, ValidationError> {
  void header;
  throw new Error('не реализовано');
}
