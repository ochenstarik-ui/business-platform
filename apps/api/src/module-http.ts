import { type Result, ValidationError } from '@krona/core';
import { type ModuleDecision } from './module-request.js';

export type { ModuleDecision };

export type ModuleHttpOutcome =
  | { readonly kind: 'proceed'; readonly moduleId: string; readonly rest: string }
  | {
      readonly kind: 'respond';
      readonly statusCode: number;
      readonly body: { readonly status: string };
    };

export function toModuleHttpResponse(
  _decision: unknown,
): Result<ModuleHttpOutcome, ValidationError> {
  throw new Error('не реализовано');
}
