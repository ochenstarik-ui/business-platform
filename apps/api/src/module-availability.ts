import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';

export type { ModuleState };

export type ModuleAvailability =
  | { readonly kind: 'serve' }
  | { readonly kind: 'unavailable'; readonly statusCode: 503; readonly reason: string }
  | { readonly kind: 'hidden'; readonly statusCode: 404 };

const STATE_TO_AVAILABILITY: Readonly<Record<ModuleState, ModuleAvailability>> = Object.freeze({
  enabled: Object.freeze({ kind: 'serve' as const }),
  disabled: Object.freeze({
    kind: 'unavailable' as const,
    statusCode: 503 as const,
    reason: 'module_disabled' as const,
  }),
  failed: Object.freeze({
    kind: 'unavailable' as const,
    statusCode: 503 as const,
    reason: 'module_failed' as const,
  }),
  installed: Object.freeze({
    kind: 'hidden' as const,
    statusCode: 404 as const,
  }),
});

export function resolveModuleAvailability(
  state: unknown,
): Result<ModuleAvailability, ValidationError> {
  if (state !== 'enabled' && state !== 'disabled' && state !== 'failed' && state !== 'installed') {
    return Object.freeze(
      err(new ValidationError(Object.freeze({ field: 'state', reason: 'invalid_state' }))),
    );
  }
  return Object.freeze(ok(STATE_TO_AVAILABILITY[state]));
}
