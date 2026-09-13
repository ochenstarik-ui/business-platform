import { type Result, ValidationError } from '@krona/core';
import { type ModuleHttpOutcome } from './module-http.js';

export interface ModuleHost {
  /** id модулей в корректном порядке загрузки */
  readonly moduleIds: readonly string[];
  /** решение по входящему запросу, уже в виде HTTP-исхода */
  readonly handle: (
    pathname: string,
    requiredPermission: string | undefined,
    grantedPermissions: readonly string[],
  ) => Result<ModuleHttpOutcome, ValidationError>;
}

export function createModuleHost(_manifests: unknown): Result<ModuleHost, ValidationError> {
  throw new Error('не реализовано');
}
