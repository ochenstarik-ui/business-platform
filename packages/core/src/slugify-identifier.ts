/**
 * Identifier slugification from human-readable names and unique identifier resolution.
 * FND-CORE-71
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const IDENTIFIER_MAX_LENGTH = 63;

export function slugifyIdentifier(input: unknown): Result<string, ValidationError> {
  void input;
  throw new Error('не реализовано');
}

export function uniqueIdentifier(base: string, taken: readonly string[]): string {
  void base;
  void taken;
  throw new Error('не реализовано');
}
