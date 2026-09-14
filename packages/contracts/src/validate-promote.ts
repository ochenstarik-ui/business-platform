/**
 * Platform Block Contract — validatePromoteRequest.
 * Validates untrusted promote requests between blocks.
 * Returns Result — never throws for expected invalid input.
 */

import { type Result, ValidationError } from '@krona/core';
import { type PromoteRequest } from './BlockContract.js';

export function validatePromoteRequest(
  _input: unknown,
  _allowedTargets: readonly string[],
): Result<PromoteRequest, ValidationError> {
  throw new Error('не реализовано');
}
