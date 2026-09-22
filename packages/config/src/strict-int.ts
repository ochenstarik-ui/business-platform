import {
  type Result,
  type ValidationError,
} from '@krona/core';

export const STRICT_INT_REGEX = /^\+?\d+$/;

export function parseStrictInt(
  raw: unknown,
  fieldName: string,
  defaultValue: number,
  min: number,
  max: number,
): Result<number, ValidationError> {
  throw new Error('не реализовано');
}
