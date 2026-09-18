import type { DeliveryErrorKind } from '@krona/core';
import type { OutboxDispatchedEvent, OutboxDeliveryResult } from './outbox-dispatcher.js';

export interface ModuleAddressResolution {
  readonly address?: string | null | undefined;
  readonly url?: string | null | undefined;
  readonly reason?: string | null | undefined;
  readonly status?: string | null | undefined;
  readonly disabled?: boolean | undefined;
  readonly enabled?: boolean | undefined;
}

export type ModuleAddressResolutionResult =
  | string
  | null
  | undefined
  | ModuleAddressResolution
  | readonly [string | null | undefined, string | null | undefined];

export type ModuleAddressResolver = (
  moduleId: string,
) => Promise<ModuleAddressResolutionResult> | ModuleAddressResolutionResult;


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

interface ParsedResolution {
  readonly address?: string | undefined;
  readonly disabled: boolean;
  readonly reason?: string | undefined;
  readonly resolved: boolean;
}

function parseModuleResolution(res: unknown): ParsedResolution {
  if (res === null || res === undefined) {
    return { disabled: false, resolved: false };
  }
  if (typeof res === 'string') {
    const trimmed = res.trim();
    const lower = trimmed.toLowerCase();
    if (
      lower === 'disabled' ||
      lower === 'module_disabled' ||
      lower === 'выключен' ||
      lower === 'отключен'
    ) {
      return { disabled: true, reason: trimmed, resolved: true };
    }
    if (
      lower === 'not_installed' ||
      lower === 'unknown_module' ||
      lower === 'не установлен' ||
      lower === 'не_установлен'
    ) {
      return { disabled: false, reason: trimmed, resolved: true };
    }
    if (trimmed.length > 0) {
      return { address: trimmed, disabled: false, resolved: true };
    }
    return { disabled: false, resolved: false };
  }
  if (Array.isArray(res)) {
    const addr = typeof res[0] === 'string' && res[0].trim().length > 0 ? res[0].trim() : undefined;
    const reasonStr = typeof res[1] === 'string' ? res[1].trim() : undefined;
    const lower = reasonStr?.toLowerCase() ?? '';
    const disabled =
      lower === 'disabled' ||
      lower === 'module_disabled' ||
      lower === 'выключен' ||
      lower === 'отключен';
    return { address: addr, disabled, reason: reasonStr, resolved: true };
  }
  if (typeof res === 'object') {
    const obj = res as Record<string, unknown>;
    let addr: string | undefined = undefined;
    if (typeof obj.address === 'string' && obj.address.trim().length > 0) {
      addr = obj.address.trim();
    } else if (typeof obj.url === 'string' && obj.url.trim().length > 0) {
      addr = obj.url.trim();
    }

    const rawReason = typeof obj.reason === 'string' ? obj.reason.trim() : undefined;
    const reasonLower = rawReason?.toLowerCase() ?? '';
    const rawStatus = typeof obj.status === 'string' ? obj.status.trim() : undefined;
    const statusLower = rawStatus?.toLowerCase() ?? '';

    const disabled =
      reasonLower === 'disabled' ||
      reasonLower === 'module_disabled' ||
      reasonLower === 'выключен' ||
      reasonLower === 'отключен' ||
      statusLower === 'disabled' ||
      statusLower === 'отключен' ||
      obj.disabled === true ||
      obj.enabled === false;

    return {
      address: addr,
      disabled,
      reason: rawReason ?? (disabled ? 'module_disabled' : undefined),
      resolved: Boolean(addr || disabled || rawReason || rawStatus),
    };
  }
  return { disabled: false, resolved: false };
}

export async function deliverHttpEvent(
  event: OutboxDispatchedEvent,
  options?: HttpDeliveryOptions,
): Promise<OutboxDeliveryResult> {
  const eventId = typeof event?.id === 'string' ? event.id : '';

  let resolvedAddress: string | undefined = undefined;
  let isModuleDisabled = false;
  let failureReason: string | undefined = undefined;
  const explicitModuleId = findModuleId(event, options);

  if (typeof options?.resolver === 'function') {
    const tryResolve = async (id: string): Promise<ParsedResolution> => {
      try {
        const raw = await options!.resolver!(id);
        return parseModuleResolution(raw);
      } catch (err: unknown) {
        const errObj = err !== null && typeof err === 'object' ? (err as Record<string, unknown>) : {};
        const errMsg = typeof errObj['message'] === 'string' ? errObj['message'].toLowerCase() : '';
        const errReason = typeof errObj['reason'] === 'string' ? errObj['reason'].toLowerCase() : '';
        if (
          errReason === 'disabled' ||
          errReason === 'выключен' ||
          errReason === 'module_disabled' ||
          errMsg.includes('disabled') ||
          errMsg.includes('выключен')
        ) {
          return {
            disabled: true,
            reason: typeof errObj['reason'] === 'string' ? errObj['reason'] : 'module_disabled',
            resolved: true,
          };
        }
        return { disabled: false, resolved: false };
      }
    };

    let resolution: ParsedResolution | undefined = undefined;
    if (explicitModuleId) {
      resolution = await tryResolve(explicitModuleId);
    } else if (event?.event_type) {
      resolution = await tryResolve(event.event_type);
      if (!resolution.resolved && event.event_type.includes('.')) {
        const firstPart = event.event_type.split('.')[0]!;
        resolution = await tryResolve(firstPart);
      }
      if (!resolution.resolved && event.event_type.startsWith('ru.krona.')) {
        const parts = event.event_type.split('.');
        if (parts.length >= 3) {
          resolution = await tryResolve(`${parts[0]}.${parts[1]}.${parts[2]}`);
        }
      }
    }

    if (resolution) {
      resolvedAddress = resolution.address;
      isModuleDisabled = resolution.disabled;
      failureReason = resolution.reason;
    }
  }

  if (typeof resolvedAddress !== 'string' || resolvedAddress.trim().length === 0) {
    const errorKind: DeliveryErrorKind = isModuleDisabled ? 'transient' : 'permanent';
    const reason = failureReason ?? (isModuleDisabled ? 'module_disabled' : 'unknown_module');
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

  const url = assembleUrl(resolvedAddress.trim(), options?.path, options?.endpoint);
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
