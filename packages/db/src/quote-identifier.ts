import { type Result, ValidationError } from '@krona/core';

export function quoteIdentifier(name: string): Result<string, ValidationError> {
  void name;
  throw new Error('не реализовано');
}
