import { AsyncLocalStorage } from 'node:async_hooks';

export type RequestContext = Readonly<{
  tenantId: string;
  userId: string;
  roles: readonly string[];
  permissions: readonly string[];
  locale: string;
  requestId: string;
}>;

const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  return requestContextStorage.run(context, callback);
}

export function getRequestContext(): RequestContext {
  const context = requestContextStorage.getStore();
  if (context === undefined) throw new Error('Request context is not available');
  return context;
}
