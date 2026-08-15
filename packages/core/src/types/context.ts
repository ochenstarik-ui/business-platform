import type { UlidString } from './id.js';

/**
 * Контекст входящего запроса / выполнения команды.
 * Согласно ADR-002, 08-MULTITENANCY, PILOT-1-DEVELOPMENT-PLAN (F-05).
 */
export interface RequestContext {
  readonly requestId: string;
  readonly tenantId: UlidString;
  readonly userId?: UlidString | undefined;
  readonly roles: readonly string[];
  readonly timestamp: number;
}

export function createRequestContext(params: {
  requestId: string;
  tenantId: UlidString;
  userId?: UlidString | undefined;
  roles?: readonly string[] | undefined;
  timestamp?: number | undefined;
}): RequestContext {
  return {
    requestId: params.requestId,
    tenantId: params.tenantId,
    userId: params.userId,
    roles: Object.freeze(params.roles ? [...params.roles] : []),
    timestamp: params.timestamp ?? Date.now(),
  };
}
