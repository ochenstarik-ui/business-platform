import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export function buildSetClause(
  _columns: readonly string[],
  _allowed: readonly string[],
  _startIndex?: number,
): Result<string, ValidationError> {
  void quoteIdentifier;
  throw new Error('не реализовано');
}
