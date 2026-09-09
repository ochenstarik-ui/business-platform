import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function quoteQualifiedIdentifier(qualified: string): Result<string, ValidationError> {
  void qualified;
  void quoteIdentifier;
  throw new Error('не реализовано');
}
