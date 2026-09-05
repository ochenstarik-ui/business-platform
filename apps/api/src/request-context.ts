import { AsyncLocalStorage } from 'node:async_hooks';

import type { ActorContext } from '@krona/core';

export type RequestContext = Readonly<
  ActorContext & {
    roles: readonly string[];
    locale: string;
    requestId: string;
  }
>;

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return requestContextStorage.run(context, callback);
}

export function getRequestContext(): RequestContext {
  const context = requestContextStorage.getStore();
  if (context === undefined) throw new Error('Request context is not available');
  return context;
}
