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

export async function deliverHttpEvent(
  event: OutboxDispatchedEvent,
  options?: HttpDeliveryOptions,
): Promise<OutboxDeliveryResult> {
  void event;
  void options;
  throw new Error('не реализовано');
}

export function createHttpDeliveryHandler(
  options: HttpDeliveryOptions,
): HttpDeliveryHandler {
  void options;
  throw new Error('не реализовано');
}

export const deliverEventToModule = deliverHttpEvent;
export const deliverToModule = deliverHttpEvent;
export const httpDeliveryHandler = deliverHttpEvent;
export const createModuleDeliveryHandler = createHttpDeliveryHandler;
