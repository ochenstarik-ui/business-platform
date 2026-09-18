/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
} from '@krona/core';

export interface ModuleCallLimits {
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly maxAttempts: number;
}

/**
 * Parses module call limits from environment variables.
 *
 * @param _env - Environment variables record or object
 * @returns Result with ModuleCallLimits or ValidationError
 */
export function parseModuleCallLimits(_env: unknown): Result<ModuleCallLimits, ValidationError> {
  throw new Error('не реализовано');
}
