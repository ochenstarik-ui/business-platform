/**
 * Runtime validation of an unknown value as BlockManifest.
 * Returns Result — never throws for expected invalid input.
 */

import { type Result, ValidationError } from '@krona/core';
import { type BlockManifest } from './BlockContract.js';

/**
 * Validate an arbitrary value as a BlockManifest.
 * Returns the first validation error found; never throws for invalid input.
 */
export function validateBlockManifest(
  _input: unknown,
): Result<BlockManifest, ValidationError> {
  throw new Error('не реализовано');
}
