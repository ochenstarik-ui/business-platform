import {
  type DeliveryErrorKind,
  type DeliveryState,
  type Result,
  type RetryPolicy,
  type ValidationError,
} from '@krona/core';

export interface OutboxDbClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null } | readonly Row[]>;
}

export type OutboxDeliveryResult =
  | { readonly success: true; readonly ok?: true }
  | { readonly success?: false; readonly ok: false; readonly errorKind: DeliveryErrorKind; readonly error?: unknown }
  | { readonly success: false; readonly ok?: false; readonly errorKind: DeliveryErrorKind; readonly error?: unknown };

export interface OutboxDispatchedEvent {
  readonly id: string;
  readonly eventId: string;
  readonly tenantId: string;
  readonly eventType: string;
  readonly payload: unknown;
  readonly idempotencyKey: string;
  readonly partitionKey: string | null;
  readonly state: DeliveryState;
  readonly attemptCount: number;
  readonly nextAttemptAt: string | null;
  readonly lastErrorKind: DeliveryErrorKind | null;
  readonly createdAt: string | Date;
  readonly updatedAt: string | Date;
  readonly tenant_id?: string;
  readonly event_type?: string;
  readonly idempotency_key?: string;
  readonly partition_key?: string | null;
  readonly attempt_count?: number;
  readonly next_attempt_at?: string | null;
  readonly last_error_kind?: DeliveryErrorKind | null;
  readonly created_at?: string | Date;
  readonly updated_at?: string | Date;
}

export type OutboxDeliveryHandler = (
  event: OutboxDispatchedEvent,
) => Promise<OutboxDeliveryResult> | OutboxDeliveryResult;

export interface OutboxDispatcherOptions {
  readonly db: OutboxDbClient;
  readonly tenantId: string;
  readonly deliver: OutboxDeliveryHandler;
  readonly batchSize?: number;
  readonly retryPolicy?: RetryPolicy;
  readonly nowMs?: number;
  readonly now?: number | Date | string;
  readonly random?: () => number;
}

export interface ProcessedOutboxRecord {
  readonly id: string;
  readonly partitionKey: string | null;
  readonly previousState: DeliveryState;
  readonly newState: DeliveryState;
  readonly attemptCount: number;
  readonly nextAttemptAtMs: number | null;
  readonly lastErrorKind: DeliveryErrorKind | null;
}

export interface OutboxPassSummary {
  readonly claimedCount: number;
  readonly deliveredCount: number;
  readonly delayedCount: number;
  readonly poisonedCount: number;
  readonly skippedCount: number;
  readonly records: readonly ProcessedOutboxRecord[];
  readonly processedCount?: number;
}

export async function dispatchOutboxPass(
  _options: OutboxDispatcherOptions,
): Promise<Result<OutboxPassSummary, ValidationError>> {
  throw new Error('не реализовано');
}

export const runOutboxPass = dispatchOutboxPass;
export const dispatchOutboxBatch = dispatchOutboxPass;
