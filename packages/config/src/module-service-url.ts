/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
} from '@krona/core';

export interface ModuleServiceUrl {
  readonly origin: string;
  readonly secure: boolean;
}

/**
 * Parses and validates module service URL.
 *
 * @param _raw - Raw value to parse as module service URL
 * @returns Result with ModuleServiceUrl or ValidationError
 */
export function parseModuleServiceUrl(_raw: unknown): Result<ModuleServiceUrl, ValidationError> {
  throw new Error('не реализовано');
}
