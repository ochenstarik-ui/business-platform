import type { Result, ValidationError } from '@krona/core';

export function requireJsonContentType(_header: string | undefined): Result<void, ValidationError> {
  throw new Error('Not implemented');
}
