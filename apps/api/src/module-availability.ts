import { type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';

export type { ModuleState };

export type ModuleAvailability =
  | { readonly kind: 'serve' }
  | { readonly kind: 'unavailable'; readonly statusCode: 503; readonly reason: string }
  | { readonly kind: 'hidden'; readonly statusCode: 404 };

export function resolveModuleAvailability(
  _state: unknown,
): Result<ModuleAvailability, ValidationError> {
  throw new Error('не реализовано');
}
