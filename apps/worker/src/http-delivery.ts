import { ValidationError, type DeliveryErrorKind } from '@krona/core';
import type { OutboxDispatchedEvent, OutboxDeliveryResult } from './outbox-dispatcher.js';

export type ModuleAddress =
  | { readonly state: 'enabled'; readonly address: string }
  | { readonly state: 'disabled' }
  | { readonly state: 'not_installed' };

export type ModuleAddressResolver = (
  moduleId: string,
) => Promise<ModuleAddress> | ModuleAddress;

export interface DeliveryFailureRecord {
  readonly eventId: string;
  readonly statusCode: number | null;
  readonly errorKind: DeliveryErrorKind;
  readonly reason?: string;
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
  readonly timeoutMs?: number;
  readonly fetch?: HttpDeliveryFetch;
  readonly logger?: HttpDeliveryLogger | HttpDeliveryLoggerFn;
  readonly moduleId?: string;
  readonly path?: string;
  readonly endpoint?: string;
  readonly headers?: Record<string, string>;
}

export type HttpDeliveryHandler = (
  event: OutboxDispatchedEvent,
) => Promise<OutboxDeliveryResult>;

function findModuleId(
  event: OutboxDispatchedEvent,
  options?: HttpDeliveryOptions,
): string | undefined {
  if (options && typeof options.moduleId === 'string' && options.moduleId.trim().length > 0) {
    return options.moduleId.trim();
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
  const extra = path ?? endpoint;
  if (!extra || extra.trim().length === 0) {
    return baseUrl;
  }
  const cleanExtra = extra.trim().replace(/^\/+/, '');
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${cleanExtra}`;
}

/**
 * Единственный принимаемый вид ответа решателя — запись `ModuleAddress`.
 * Голая строка, массив, второе имя поля адреса, неизвестное состояние —
 * отказ `ValidationError` с полем `resolver`, без догадок.
 */
export function parseModuleResolution(res: unknown): ModuleAddress {
  if (typeof res === 'object' && res !== null && !Array.isArray(res)) {
    const { state, address } = res as { readonly state?: unknown; readonly address?: unknown };
    if (state === 'disabled') {
      return Object.freeze({ state: 'disabled' });
    }
    if (state === 'not_installed') {
      return Object.freeze({ state: 'not_installed' });
    }
    if (state === 'enabled' && typeof address === 'string' && address.trim().length > 0) {
      return Object.freeze({ state: 'enabled', address: address.trim() });
    }
  }
  throw new ValidationError({ field: 'resolver', reason: 'invalid_resolution' });
}

export async function deliverHttpEvent(
  event: OutboxDispatchedEvent,
  options?: HttpDeliveryOptions,
): Promise<OutboxDeliveryResult> {
  const eventId = typeof event?.id === 'string' ? event.id : '';

  // Без решателя адрес взять неоткуда — считаем модуль неустановленным.
  let resolution: ModuleAddress = { state: 'not_installed' };

  if (typeof options?.resolver === 'function') {
    const targetId = findModuleId(event, options) ?? event?.event_type;
    resolution = parseModuleResolution(await options.resolver(targetId));
  }

  if (resolution.state !== 'enabled') {
    // «Выключен» — временный отказ, событие ждёт следующей попытки;
    // «не установлен» — окончательный, повторов нет.
    const isModuleDisabled = resolution.state === 'disabled';
    const errorKind: DeliveryErrorKind = isModuleDisabled ? 'transient' : 'permanent';
    const reason = isModuleDisabled ? 'module_disabled' : 'unknown_module';
    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId,
      statusCode: null,
      errorKind,
      reason,
    });
    logFailure(options?.logger, failureRecord);
    return Object.freeze({
      success: false,
      ok: false,
      errorKind,
      error: failureRecord,
    });
  }

  const url = assembleUrl(resolution.address, options?.path, options?.endpoint);
  const idempotencyHeader =
    typeof event?.idempotency_key === 'string' ? event.idempotency_key : '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Idempotency-Key': idempotencyHeader,
    ...(options?.headers ?? {}),
  };

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : 10000;

  const fetchFn = options?.fetch ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId,
      statusCode: null,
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
      if (response.body && typeof (response.body as unknown as Record<string, unknown>).cancel === 'function') {
        void ((response.body as unknown as Record<string, unknown>).cancel as () => Promise<void>)().catch(() => {});
      }
      return Object.freeze({
        success: true,
        ok: true,
      });
    }

    if (response.body && typeof (response.body as unknown as Record<string, unknown>).cancel === 'function') {
      void ((response.body as unknown as Record<string, unknown>).cancel as () => Promise<void>)().catch(() => {});
    }

    const failureRecord: DeliveryFailureRecord = Object.freeze({
      eventId,
      statusCode: response.status,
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
      eventId,
      statusCode: null,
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
