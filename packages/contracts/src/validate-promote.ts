import { type Result, ValidationError } from '@krona/core';
import { type PromoteRequest } from './BlockContract.js';

export function validatePromoteRequest(
  input: unknown,
  allowedTargets: readonly string[],
): Result<PromoteRequest, ValidationError> {
  void input;
  void allowedTargets;
  throw new Error('не реализовано');
}
