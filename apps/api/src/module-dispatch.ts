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
  readonly ok: boolean;
  readonly contentType?: string | null | undefined;
  readonly headers: Record<string, string>;
  readonly body: Buffer;
  text(): string;
  json<T = unknown>(): T;
  arrayBuffer(): ArrayBuffer;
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

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'trailer',
  'host',
  'http2-settings',
]);

const AUTH_CREDENTIAL_HEADERS = new Set([
  'authorization',
  'x-access-token',
  'x-auth-token',
  'cookie',
  'set-cookie',
]);

const DEFAULT_TIMEOUT_MS = 10000;

function logFailure(
  logger: ModuleDispatchLogger | ModuleDispatchLoggerFn | undefined,
  record: ModuleDispatchFailureRecord,
): void {
  const safeRecord: ModuleDispatchFailureRecord = Object.freeze({
    module_id: record.module_id ?? record.moduleId,
    moduleId: record.moduleId ?? record.module_id,
    status_code: record.status_code ?? record.statusCode,
    statusCode: record.statusCode ?? record.status_code,
    reason: record.reason,
  });

  if (typeof logger === 'function') {
    logger(safeRecord);
    return;
  }
  if (typeof logger === 'object' && logger !== null) {
    if (typeof logger.warn === 'function') {
      logger.warn(safeRecord);
      return;
    }
    if (typeof logger.log === 'function') {
      logger.log(safeRecord);
      return;
    }
    if (typeof logger.error === 'function') {
      logger.error(safeRecord);
      return;
    }
    if (typeof logger.info === 'function') {
      logger.info(safeRecord);
      return;
    }
  }

  console.warn(
    JSON.stringify({
      level: 'warn',
      module_id: safeRecord.module_id,
      status_code: safeRecord.status_code,
      reason: safeRecord.reason,
    }),
  );
}

export async function resolveModuleTargetAddress(
  resolver: ModuleAddressResolver | undefined,
  moduleId: string,
): Promise<string | undefined> {
  if (!resolver || !moduleId) {
    return undefined;
  }
  try {
    if (typeof resolver === 'function') {
      const result = await resolver(moduleId);
      return typeof result === 'string' && result.trim().length > 0 ? result.trim() : undefined;
    }
    if (typeof resolver === 'object' && resolver !== null) {
      if (typeof resolver.resolveAddress === 'function') {
        const result = await resolver.resolveAddress(moduleId);
        return typeof result === 'string' && result.trim().length > 0 ? result.trim() : undefined;
      }
      if (typeof resolver.resolveModuleAddress === 'function') {
        const result = await resolver.resolveModuleAddress(moduleId);
        return typeof result === 'string' && result.trim().length > 0 ? result.trim() : undefined;
      }
      if (typeof resolver.get === 'function') {
        const result = await resolver.get(moduleId);
        return typeof result === 'string' && result.trim().length > 0 ? result.trim() : undefined;
      }
      if (moduleId in resolver) {
        const value = (resolver as Record<string, unknown>)[moduleId];
        return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function buildTargetUrl(baseAddress: string, rest: string, search?: string): string {
  let normalizedBase = baseAddress.trim();
  if (!/^https?:\/\//i.test(normalizedBase)) {
    normalizedBase = `http://${normalizedBase}`;
  }
  const parsed = new URL(normalizedBase);
  const basePath = parsed.pathname.replace(/\/+$/, '');
  let restPath = rest.trim();
  if (restPath.length > 0 && !restPath.startsWith('/')) {
    restPath = `/${restPath}`;
  }
  parsed.pathname = `${basePath}${restPath}` || '/';

  if (search) {
    const rawSearch = search.trim();
    if (rawSearch.length > 0) {
      const cleanSearch = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
      if (cleanSearch.length > 0) {
        if (parsed.search) {
          parsed.search = `${parsed.search}&${cleanSearch}`;
        } else {
          parsed.search = `?${cleanSearch}`;
        }
      }
    }
  }
  return parsed.toString();
}

function filterAndBuildHeaders(
  sourceHeaders: IncomingHttpHeaders | Record<string, string | readonly string[] | undefined> | undefined,
  tenantId: string | undefined,
  userId: string | undefined,
  requestId: string | undefined,
): Record<string, string> {
  const filtered: Record<string, string> = {};

  const connectionHeaderVal = sourceHeaders?.connection;
  const connectionTokens = new Set<string>();
  if (typeof connectionHeaderVal === 'string') {
    connectionHeaderVal.split(',').forEach((token) => {
      const trimmed = token.trim().toLowerCase();
      if (trimmed) connectionTokens.add(trimmed);
    });
  } else if (Array.isArray(connectionHeaderVal)) {
    connectionHeaderVal.forEach((val) => {
      if (typeof val === 'string') {
        val.split(',').forEach((token) => {
          const trimmed = token.trim().toLowerCase();
          if (trimmed) connectionTokens.add(trimmed);
        });
      }
    });
  }

  if (sourceHeaders) {
    for (const [key, val] of Object.entries(sourceHeaders)) {
      if (val === undefined) continue;
      const lowerKey = key.toLowerCase();
      if (
        HOP_BY_HOP_HEADERS.has(lowerKey) ||
        AUTH_CREDENTIAL_HEADERS.has(lowerKey) ||
        connectionTokens.has(lowerKey)
      ) {
        continue;
      }
      if (Array.isArray(val)) {
        filtered[lowerKey] = val.join(', ');
      } else {
        filtered[lowerKey] = String(val);
      }
    }
  }

  if (tenantId !== undefined) {
    filtered['x-tenant-id'] = tenantId;
  }
  if (userId !== undefined) {
    filtered['x-user-id'] = userId;
  }
  if (requestId !== undefined) {
    filtered['x-request-id'] = requestId;
  }

  return filtered;
}

function createDispatchResponse(
  statusCode: number,
  body: Buffer,
  headers: Record<string, string>,
  contentType?: string | null,
): ModuleDispatchResponse {
  return Object.freeze({
    statusCode,
    status: statusCode,
    ok: statusCode >= 200 && statusCode < 300,
    contentType,
    headers,
    body,
    text(): string {
      return body.toString('utf-8');
    },
    json<T = unknown>(): T {
      return JSON.parse(body.toString('utf-8')) as T;
    },
    arrayBuffer(): ArrayBuffer {
      return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength);
    },
  });
}

function createErrorResponse(
  statusCode: number,
  reason: string,
): ModuleDispatchResponse {
  const json = JSON.stringify({ status: reason, reason });
  const body = Buffer.from(json, 'utf-8');
  return createDispatchResponse(
    statusCode,
    body,
    { 'content-type': 'application/json; charset=utf-8' },
    'application/json; charset=utf-8',
  );
}

export async function dispatchToModule(
  request: ModuleDispatchRequest,
  options?: ModuleDispatchOptions,
): Promise<ModuleDispatchResponse> {
  const activeResolver =
    options?.resolver ??
    options?.resolveAddress ??
    options?.resolveModuleAddress ??
    options?.moduleResolver ??
    options?.addressResolver;

  const resolvedAddress = await resolveModuleTargetAddress(activeResolver, request.moduleId);

  if (!resolvedAddress) {
    logFailure(options?.logger, {
      moduleId: request.moduleId,
      statusCode: 503,
      reason: 'module_unavailable',
    });
    return createErrorResponse(503, 'module_unavailable');
  }

  const queryOrSearch = request.queryString ?? request.query ?? request.search;
  const targetUrl = buildTargetUrl(resolvedAddress, request.rest, queryOrSearch);

  const method = (request.method ?? 'GET').toUpperCase();
  const outgoingHeaders = filterAndBuildHeaders(
    request.headers,
    request.tenantId,
    request.userId,
    request.requestId,
  );

  let bodyBuffer: Buffer | undefined;
  if (request.body !== undefined && request.body !== null) {
    if (Buffer.isBuffer(request.body)) {
      bodyBuffer = request.body;
    } else if (typeof request.body === 'string') {
      bodyBuffer = Buffer.from(request.body, 'utf-8');
    } else if (request.body instanceof Uint8Array) {
      bodyBuffer = Buffer.from(request.body);
    }
  }

  const canHaveBody = method !== 'GET' && method !== 'HEAD';
  const fetchBody = canHaveBody && bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined;

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : typeof options?.timeout === 'number' && options.timeout > 0
        ? options.timeout
        : DEFAULT_TIMEOUT_MS;

  const fetchFn = options?.fetch ?? options?.fetcher ?? globalThis.fetch;

  const controller = new AbortController();
  let isTimedOut = false;
  const timer = setTimeout(() => {
    isTimedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  try {
    const requestInit: RequestInit = {
      method,
      headers: outgoingHeaders,
      signal: controller.signal,
      ...(fetchBody !== undefined ? { body: fetchBody } : {}),
    };
    const response = await fetchFn(targetUrl, requestInit);

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    const arrayBuf = await response.arrayBuffer();
    const resBodyBuffer = Buffer.from(arrayBuf);
    const contentType = response.headers.get('content-type');

    if (response.status >= 400) {
      logFailure(options?.logger, {
        moduleId: request.moduleId,
        statusCode: response.status,
        reason: `http_${response.status}`,
      });
    }

    return createDispatchResponse(
      response.status,
      resBodyBuffer,
      responseHeaders,
      contentType,
    );
  } catch (err: unknown) {
    const isAbort =
      isTimedOut ||
      (err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TimeoutError'));

    if (isAbort) {
      logFailure(options?.logger, {
        moduleId: request.moduleId,
        statusCode: 504,
        reason: 'gateway_timeout',
      });
      return createErrorResponse(504, 'gateway_timeout');
    }

    logFailure(options?.logger, {
      moduleId: request.moduleId,
      statusCode: 502,
      reason: 'bad_gateway',
    });
    return createErrorResponse(502, 'bad_gateway');
  } finally {
    clearTimeout(timer);
  }
}

export async function forwardRequestToModule(options: ForwardToModuleOptions): Promise<void> {
  let bodyBuffer = options.bodyBuffer;
  if (bodyBuffer === undefined && options.request.readable && !options.request.readableEnded) {
    const chunks: Buffer[] = [];
    for await (const chunk of options.request) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string | Uint8Array));
    }
    if (chunks.length > 0) {
      bodyBuffer = Buffer.concat(chunks);
    }
  }

  const dispatchResult = await dispatchToModule(
    {
      moduleId: options.moduleId,
      method: options.request.method,
      rest: options.rest,
      search: options.search,
      body: bodyBuffer,
      headers: options.request.headers,
      tenantId: options.tenantId,
      userId: options.userId,
      requestId: options.requestId,
    },
    options,
  );

  if (options.response.headersSent) {
    return;
  }

  options.response.statusCode = dispatchResult.statusCode;
  if (dispatchResult.contentType) {
    options.response.setHeader('content-type', dispatchResult.contentType);
  }
  options.response.end(dispatchResult.body);
}

export function createModuleDispatcher(
  options: ModuleDispatchOptions,
): (request: ModuleDispatchRequest) => Promise<ModuleDispatchResponse> {
  return async function moduleDispatcher(request: ModuleDispatchRequest): Promise<ModuleDispatchResponse> {
    return dispatchToModule(request, options);
  };
}
