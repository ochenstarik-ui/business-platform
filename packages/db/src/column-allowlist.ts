import { type Result, type ValidationError } from '@krona/core';

export interface ParsedAllowedSet {
  readonly allowedSet: Set<string>;
  readonly allowedList: readonly string[];
}

export function parseAllowedSet(rawAllowed: unknown): ParsedAllowedSet {
  void rawAllowed;
  throw new Error('не реализовано');
}

export function validateReturning(
  rawReturning: unknown,
  allowedSet?: Set<string>,
): Result<string[] | undefined, ValidationError> {
  void rawReturning;
  void allowedSet;
  throw new Error('не реализовано');
}
