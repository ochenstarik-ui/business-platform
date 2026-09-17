import {
  type Result,
  type ValidationError,
  type DeliveryState,
} from '@krona/core';
import { type EntityRecordWrite } from './entity-record-write.js';
import { type SortSpec } from './order-by.js';

export const OUTBOX_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'event_type',
  'payload',
  'idempotency_key',
  'partition_key',
  'state',
  'attempt_count',
  'next_attempt_at',
  'last_error_kind',
  'created_at',
  'updated_at',
] as const);

export interface OutboxInsertSpec {
  readonly tenantId: string;
  readonly idempotencyKey: string;
  readonly eventType?: string;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly partitionKey?: string;
  readonly state?: DeliveryState | string;
  readonly attemptCount?: number;
  readonly nextAttemptAt?: string | Date | number | null;
  readonly lastErrorKind?: string | null;
  readonly id?: string;
  readonly createdAt?: string | Date | number;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface OutboxClaimSpec {
  readonly tenantId: string;
  readonly limit?: number;
  readonly batchSize?: number;
  readonly now?: string | Date | number;
  readonly nowMs?: number;
  readonly currentTime?: string | Date | number;
  readonly state?: DeliveryState | string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly [key: string]: unknown;
}

export interface OutboxUpdateSpec {
  readonly tenantId: string;
  readonly id?: string;
  readonly recordId?: string;
  readonly state?: DeliveryState | string;
  readonly attemptCount?: number;
  readonly nextAttemptAt?: string | Date | number | null;
  readonly lastErrorKind?: string | null;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly whereEquals?: readonly string[];
  readonly setColumns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export function buildOutboxInsert(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildOutboxClaim(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}

export function buildOutboxUpdate(
  _spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  throw new Error('не реализовано');
}
