import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface SortSpec {
  readonly field: string;
  readonly direction?: 'ASC' | 'DESC'; // по умолчанию 'ASC'
}

export function buildOrderByClause(
  _specs: readonly SortSpec[],
  _allowed: readonly string[],
): Result<string, ValidationError> {
  void quoteIdentifier;
  throw new Error('не реализовано');
}
