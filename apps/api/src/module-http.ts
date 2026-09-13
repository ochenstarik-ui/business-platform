import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleDecision } from './module-request.js';

export type { ModuleDecision };

export type ModuleHttpOutcome =
  | { readonly kind: 'proceed'; readonly moduleId: string; readonly rest: string }
  | {
      readonly kind: 'respond';
      readonly statusCode: number;
      readonly body: { readonly status: string };
    };

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function toModuleHttpResponse(
  decision: unknown,
): Result<ModuleHttpOutcome, ValidationError> {
  try {
    if (typeof decision !== 'object' || decision === null || Array.isArray(decision)) {
      return err(new ValidationError({ field: 'decision', reason: 'invalid_type' }));
    }

    if (!hasOwn(decision, 'kind')) {
      return err(new ValidationError({ field: 'decision', reason: 'invalid_type' }));
    }

    const kind = (decision as Record<string, unknown>).kind;
    if (typeof kind !== 'string') {
      return err(new ValidationError({ field: 'decision', reason: 'invalid_type' }));
    }

    if (
      kind !== 'dispatch' &&
      kind !== 'not_found' &&
      kind !== 'forbidden' &&
      kind !== 'unavailable'
    ) {
      return err(new ValidationError({ field: 'kind', reason: 'invalid_value' }));
    }

    if (kind === 'dispatch') {
      if (!hasOwn(decision, 'moduleId') || !hasOwn(decision, 'rest')) {
        return err(new ValidationError({ reason: 'invalid_type' }));
      }
      const moduleId = (decision as Record<string, unknown>).moduleId;
      const rest = (decision as Record<string, unknown>).rest;
      if (typeof moduleId !== 'string' || typeof rest !== 'string') {
        return err(new ValidationError({ reason: 'invalid_type' }));
      }
      return ok(
        Object.freeze({
          kind: 'proceed',
          moduleId,
          rest,
        }),
      );
    }

    if (kind === 'not_found' || kind === 'forbidden') {
      return ok(
        Object.freeze({
          kind: 'respond',
          statusCode: 404,
          body: Object.freeze({
            status: 'not_found',
          }),
        }),
      );
    }

    if (kind === 'unavailable') {
      return ok(
        Object.freeze({
          kind: 'respond',
          statusCode: 503,
          body: Object.freeze({
            status: 'module_unavailable',
          }),
        }),
      );
    }

    return err(new ValidationError({ field: 'kind', reason: 'invalid_value' }));
  } catch {
    return err(new ValidationError({ field: 'decision', reason: 'invalid_type' }));
  }
}
