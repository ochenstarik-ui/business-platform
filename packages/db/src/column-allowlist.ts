import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface ParsedAllowedSet {
  readonly allowedSet: Set<string>;
  readonly allowedList: readonly string[];
}

export function parseAllowedSet(rawAllowed: unknown): ParsedAllowedSet {
  if (!Array.isArray(rawAllowed)) {
    return { allowedSet: new Set<string>(), allowedList: [] };
  }

  const validStrings: string[] = [];
  for (let i = 0; i < rawAllowed.length; i++) {
    const item = rawAllowed[i];
    if (typeof item === 'string') {
      validStrings.push(item);
    }
  }

  return { allowedSet: new Set(validStrings), allowedList: validStrings };
}

export function validateReturning(
  rawReturning: unknown,
  allowedSet?: Set<string>,
): Result<string[] | undefined, ValidationError> {
  if (rawReturning === undefined) {
    return ok(undefined);
  }

  if (!rawReturning || !Array.isArray(rawReturning) || rawReturning.length === 0) {
    return err(new ValidationError({ field: 'returning', reason: 'field_not_allowed' }));
  }

  const seenReturning = new Set<string>();
  const quotedReturning: string[] = [];

  for (let i = 0; i < rawReturning.length; i++) {
    const col = rawReturning[i];
    if (typeof col !== 'string' || (allowedSet !== undefined && !allowedSet.has(col))) {
      return err(new ValidationError({ field: 'returning', reason: 'field_not_allowed' }));
    }

    if (seenReturning.has(col)) {
      return err(new ValidationError({ field: 'returning', reason: 'duplicate_column' }));
    }
    seenReturning.add(col);

    const quoteResult = quoteIdentifier(col);
    if (!quoteResult.ok) {
      return quoteResult;
    }

    quotedReturning.push(quoteResult.value);
  }

  return ok(quotedReturning);
}

export function resolveAllowedColumns(
  _spec: unknown,
  _defaultSystemColumns: readonly string[],
): Result<readonly string[], ValidationError> {
  throw new Error('не реализовано');
}
