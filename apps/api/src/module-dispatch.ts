import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';

export type ModuleAddressResolverFn = (
  moduleId: string,
) => Promise<string | null | undefined> | string | null | undefined;

export interface ModuleAddressResolverObject {
  resolveAddress?: ModuleAddressResolverFn | undefined;
  resolveModuleAddress?: ModuleAddressResolverFn | undefined;
  get?: ((moduleId: string) => Promise<string | null | undefined> | string | null | undefined) | undefined;
  [key: string]: unknown;
}

export type ModuleAddressResolver = ModuleAddressResolverFn | ModuleAddressResolverObject;

export type ModuleDispatchFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface ModuleDispatchFailureRecord {
  readonly module_id?: string | undefined;
  readonly moduleId?: string | undefined;
  readonly status_code?: number | undefined;
  readonly statusCode?: number | undefined;
  readonly reason: string;
}

export interface ModuleDispatchLogger {
  readonly error?: ((...args: readonly unknown[]) => void) | undefined;
  readonly warn?: ((...args: readonly unknown[]) => void) | undefined;
  readonly info?: ((...args: readonly unknown[]) => void) | undefined;
  readonly log?: ((...args: readonly unknown[]) => void) | undefined;
}

export type ModuleDispatchLoggerFn = (
  record: ModuleDispatchFailureRecord | Record<string, unknown>,
) => void;

export interface ModuleDispatchRequest {
  readonly moduleId: string;
  readonly method?: string | undefined;
  readonly rest: string;
  readonly queryString?: string | undefined;
  readonly query?: string | undefined;
  readonly search?: string | undefined;
  readonly body?: Buffer | Uint8Array | string | null | undefined;
  readonly headers?: IncomingHttpHeaders | Record<string, string | readonly string[] | undefined> | undefined;
  readonly tenantId?: string | undefined;
  readonly userId?: string | undefined;
  readonly requestId?: string | undefined;
}

export interface ModuleDispatchResponse {
  readonly statusCode: number;
  readonly status: number;
  readonly contentType?: string | null | undefined;
  readonly headers: Record<string, string>;
  readonly body: Buffer;
}

export interface ModuleDispatchOptions {
  readonly resolver?: ModuleAddressResolver | undefined;
  readonly resolveAddress?: ModuleAddressResolverFn | undefined;
  readonly resolveModuleAddress?: ModuleAddressResolverFn | undefined;
  readonly moduleResolver?: ModuleAddressResolver | undefined;
  readonly addressResolver?: ModuleAddressResolver | undefined;
  readonly timeoutMs?: number | undefined;
  readonly timeout?: number | undefined;
  readonly fetch?: ModuleDispatchFetch | undefined;
  readonly fetcher?: ModuleDispatchFetch | undefined;
  readonly logger?: ModuleDispatchLogger | ModuleDispatchLoggerFn | undefined;
}

export interface ForwardToModuleOptions extends ModuleDispatchOptions {
  readonly request: IncomingMessage;
  readonly response: ServerResponse;
  readonly moduleId: string;
  readonly rest: string;
  readonly search?: string | undefined;
  readonly tenantId: string;
  readonly userId: string;
  readonly requestId: string;
  readonly bodyBuffer?: Buffer | undefined;
}

export async function dispatchToModule(
  _request: ModuleDispatchRequest,
  _options?: ModuleDispatchOptions,
): Promise<ModuleDispatchResponse> {
  throw new Error('не реализовано: FND-API-72 dispatch to module');
}

export async function forwardRequestToModule(
  _options: ForwardToModuleOptions,
): Promise<void> {
  throw new Error('не реализовано: FND-API-72 forward request to module');
}

export function createModuleDispatcher(
  _options: ModuleDispatchOptions,
): (request: ModuleDispatchRequest) => Promise<ModuleDispatchResponse> {
  throw new Error('не реализовано: FND-API-72 create module dispatcher');
}
