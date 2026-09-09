import type { Result, ValidationError } from '@krona/core';

export function requireJsonAccept(_header: string | undefined): Result<void, ValidationError> {
  throw new Error('не реализовано');
}
