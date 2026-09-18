import type { DeliveryErrorKind } from '@krona/core';
import type { OutboxDispatchedEvent, OutboxDeliveryResult } from './outbox-dispatcher.js';

export type ModuleAddressResolverFn = (
  moduleId: string,
) => Promise<string | null | undefined> | string | null | undefined;

export interface ModuleAddressResolverObject {
  resolveAddress?: ModuleAddressResolverFn;
  resolveModuleAddress?: ModuleAddressResolverFn;
  get?: (moduleId: string) => string | null | undefined;
  [key: string]: unknown;
}

export type ModuleAddressResolver = ModuleAddressResolverFn | ModuleAddressResolverObject;

export interface DeliveryFailureRecord {
  readonly eventId: string;
  readonly statusCode: number | null;
  readonly errorKind: DeliveryErrorKind;
  readonly reason?: string;
  readonly id?: string;
  readonly status?: number | null;
}

export interface HttpDeliveryLogger {
  readonly error?: (...args: readonly unknown[]) => void;
  readonly warn?: (...args: readonly unknown[]) => void;
  readonly info?: (...args: readonly unknown[]) => void;
  readonly log?: (...args: readonly unknown[]) => void;
}

export type HttpDeliveryLoggerFn = (...args: readonly unknown[]) => void;

export type HttpDeliveryFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface HttpDeliveryOptions {
  readonly resolver?: ModuleAddressResolver;
  readonly resolveAddress?: ModuleAddressResolverFn;
  readonly resolveModuleAddress?: ModuleAddressResolverFn;
  readonly moduleResolver?: ModuleAddressResolver;
  readonly timeoutMs?: number;
  readonly timeout?: number;
  readonly fetch?: HttpDeliveryFetch;
  readonly fetcher?: HttpDeliveryFetch;
  readonly logger?: HttpDeliveryLogger | HttpDeliveryLoggerFn;
  readonly moduleId?: string;
  readonly module_id?: string;
  readonly module?: string;
  readonly path?: string;
  readonly endpoint?: string;
  readonly headers?: Record<string, string>;
  readonly getModuleId?: (event: OutboxDispatchedEvent) => string | undefined;
}

export type HttpDeliveryHandler = (
  event: OutboxDispatchedEvent,
) => Promise<OutboxDeliveryResult>;

function findModuleId(
  event: OutboxDispatchedEvent,
  options?: HttpDeliveryOptions,
): string | undefined {
  if (options) {
    if (typeof options.moduleId === 'string' && options.moduleId.trim().length > 0) {
      return options.moduleId.trim();
    }
    if (typeof options.module_id === 'string' && options.module_id.trim().length > 0) {
      return options.module_id.trim();
    }
    if (typeof options.module === 'string' && options.module.trim().length > 0) {
      return options.module.trim();
    }
    if (typeof options.getModuleId === 'function') {
      const id = options.getModuleId(event);
      if (typeof id === 'string' && id.trim().length > 0) return id.trim();
    }
  }
  const ev = event as unknown as Record<string, unknown>;
  if (typeof ev.moduleId === 'string' && ev.moduleId.trim().length > 0) {
    return ev.moduleId.trim();
  }
  if (typeof ev.module_id === 'string' && ev.module_id.trim().length > 0) {
    return ev.module_id.trim();
  }
  if (typeof ev.module === 'string' && ev.module.trim().length > 0) {
    return ev.module.trim();
  }
  if (typeof ev.targetModule === 'string' && ev.targetModule.trim().length > 0) {
    return ev.targetModule.trim();
  }
  if (typeof ev.target_module === 'string' && ev.target_module.trim().length > 0) {
    return ev.target_module.trim();
  }
  if (ev.payload && typeof ev.payload === 'object' && !Array.isArray(ev.payload)) {
    const p = ev.payload as Record<string, unknown>;
    if (typeof p.moduleId === 'string' && p.moduleId.trim().length > 0) {
      return p.moduleId.trim();
    }
    if (typeof p.module_id === 'string' && p.module_id.trim().length > 0) {
      return p.module_id.trim();
    }
    if (typeof p.module === 'string' && p.module.trim().length > 0) {
      return p.module.trim();
    }
    if (typeof p.targetModule === 'string' && p.targetModule.trim().length > 0) {
      return p.targetModule.trim();
    }
    if (typeof p.target_module === 'string' && p.target_module.trim().length > 0) {
      return p.target_module.trim();
    }
  }
  return undefined;
}

async function callResolver(
  resolver: ModuleAddressResolver | undefined,
  moduleId: string,
): Promise<string | null | undefined> {
  if (!resolver) return undefined;
  if (typeof resolver === 'function') {
    return await resolver(moduleId);
  }
  if (typeof resolver === 'object' && resolver !== null) {
    if (typeof resolver.resolveAddress === 'function') {
      return await resolver.resolveAddress(moduleId);
    }
    if (typeof resolver.resolveModuleAddress === 'function') {
      return await resolver.resolveModuleAddress(moduleId);
    }
    if (typeof resolver.get === 'function') {
      return await resolver.get(moduleId);
    }
    if (moduleId in resolver) {
      const val = (resolver as Record<string, unknown>)[moduleId];
      return typeof val === 'string' ? val : undefined;
    }
  }
  return undefined;
}

function logFailure(
  logger: HttpDeliveryLogger | HttpDeliveryLoggerFn | undefined,
  record: DeliveryFailureRecord,
): void {
  if (!logger) return;
  if (typeof logger === 'function') {
    logger(record);
  } else if (typeof logger === 'object') {
    if (typeof logger.error === 'function') {
      logger.error(record);
    } else if (typeof logger.warn === 'function') {
      logger.warn(record);
    } else if (typeof logger.log === 'function') {
      logger.log(record);
    } else if (typeof logger.info === 'function') {
      logger.info(record);
    }
  }
}

function classifyHttpStatus(status: number): { success: boolean; errorKind: DeliveryErrorKind } {
  if (status >= 200 && status <= 299) {
    return { success: true, errorKind: 'transient' };
  }
  if (status === 408 || status === 429) {
    return { success: false, errorKind: 'transient' };
  }
  if (status >= 400 && status <= 499) {
    return { success: false, errorKind: 'permanent' };
  }
  if (status >= 500 && status <= 599) {
    return { success: false, errorKind: 'transient' };
  }
  return { success: false, errorKind: 'transient' };
}

function assembleUrl(baseUrl: string, path?: string, endpoint?: string): string {
  const extraPath = path ?? endpoint;
  if (!extraPath || extraPath.trim().length === 0) {
    return baseUrl;
  }
  const cleanExtra = extraPath.trim().replace(/^\/+/, '');
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${cleanExtra}`;
}

export async function deliverHttpEvent(
  arg1: OutboxDispatchedEvent | HttpDeliveryOptions,
  arg2?: HttpDeliveryOptions | OutboxDispatchedEvent,
): Promise<OutboxDeliveryResult> {
  let event: OutboxDispatchedEvent;
  let options: HttpDeliveryOptions | undefined;

  if (arg1 && typeof arg1 === 'object' && ('event_type' in arg1 || 'idempotency_key' in arg1 || 'id' in arg1)) {
    event = arg1 as OutboxDispatchedEvent;
    options = arg2 as HttpDeliveryOptions | undefined;
  } else if (arg2 && typeof arg2 === 'object' && ('event_type' in arg2 || 'idempotency_key' in arg2 || 'id' in arg2)) {
    event = arg2 as OutboxDispatchedEvent;
    options = arg1 as HttpDeliveryOptions | undefined;
  } else {
    event = arg1 as OutboxDispatchedEvent;
    options = arg2 as HttpDeliveryOptions | undefined;
  }

  const activeResolver =
    options?.resolver ??
    options?.resolveAddress ??
    options?.resolveModuleAddress ??
    options?.moduleResolver;

  let resolvedAddress: string | null | undefined = undefined;
  const explicitModuleId = findModuleId(event, options);

  if (activeResolver) {
    try {
      if (explicitModuleId) {
        resolvedAddress = await callResolver(activeResolver, explicitModuleId);
      } else if (event.event_type) {
        resolvedAddress = await callResolver(activeResolver, event.event_type);
        if (!resolvedAddress && event.event_type.includes('.')) {
          const firstPart = event.event_type.split('.')[0]!;
          resolvedAddress = await callResolver(activeResolver, firstPart);
        }
        if (!resolvedAddress && event.event_type.startsWith('ru.krona.')) {
          const parts = event.event_type.split('.');
          if (parts.length >= 3) {
            resolvedAddress = await callResolver(activeResolver, `${parts[0]}.${parts[1]}.${parts[2]}`);
          }
        }
      }
    } catch {
      resolvedAddress = undefined;
    }
  }

  if (!resolvedAddress || typeof resolvedAddress !== 'string' || resolvedAddress.trim().length === 0) {
    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId: event.id,
      id: event.id,
      statusCode: null,
      status: null,
      errorKind: 'permanent',
      reason: 'unknown_module',
    });
    logFailure(options?.logger, failureRecord);
    return Object.freeze({
      success: false,
      ok: false,
      errorKind: 'permanent',
      error: failureRecord,
    });
  }

  const url = assembleUrl(resolvedAddress.trim(), options?.path, options?.endpoint);
  const rawIdempotencyKey =
    event.idempotency_key ??
    (event as unknown as { idempotencyKey?: string }).idempotencyKey ??
    '';
  const idempotencyKey = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey : String(rawIdempotencyKey);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Idempotency-Key': idempotencyKey,
    ...(options?.headers ?? {}),
  };

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : typeof options?.timeout === 'number' && options.timeout > 0
        ? options.timeout
        : 10000;

  const fetchFn = options?.fetch ?? options?.fetcher ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId: event.id,
      id: event.id,
      statusCode: null,
      status: null,
      errorKind: 'permanent',
      reason: 'missing_fetch',
    });
    logFailure(options?.logger, failureRecord);
    return Object.freeze({
      success: false,
      ok: false,
      errorKind: 'permanent',
      error: failureRecord,
    });
  }

  const controller = new AbortController();
  let isTimedOut = false;
  const timer = setTimeout(() => {
    isTimedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(event),
      signal: controller.signal,
    });

    const classification = classifyHttpStatus(response.status);

    if (classification.success) {
      if (response.body && typeof response.body.cancel === 'function') {
        void response.body.cancel().catch(() => {});
      }
      return Object.freeze({
        success: true,
        ok: true,
      });
    }

    if (response.body && typeof response.body.cancel === 'function') {
      void response.body.cancel().catch(() => {});
    }

    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId: event.id,
      id: event.id,
      statusCode: response.status,
      status: response.status,
      errorKind: classification.errorKind,
    });
    logFailure(options?.logger, failureRecord);

    return Object.freeze({
      success: false,
      ok: false,
      errorKind: classification.errorKind,
      error: failureRecord,
    });
  } catch (err: unknown) {
    const isAbort =
      isTimedOut ||
      (err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TimeoutError'));

    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId: event.id,
      id: event.id,
      statusCode: null,
      status: null,
      errorKind: 'transient',
      reason: isAbort ? 'timeout' : 'network_error',
    });
    logFailure(options?.logger, failureRecord);

    return Object.freeze({
      success: false,
      ok: false,
      errorKind: 'transient',
      error: failureRecord,
    });
  } finally {
    clearTimeout(timer);
  }
}

export function createHttpDeliveryHandler(
  options: HttpDeliveryOptions,
): HttpDeliveryHandler {
  return async function httpDeliveryHandler(
    event: OutboxDispatchedEvent,
  ): Promise<OutboxDeliveryResult> {
    return deliverHttpEvent(event, options);
  };
}

export const deliverEventToModule = deliverHttpEvent;
export const deliverToModule = deliverHttpEvent;
export const httpDeliveryHandler = deliverHttpEvent;
export const createModuleDeliveryHandler = createHttpDeliveryHandler;
