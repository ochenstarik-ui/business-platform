/**
 * Select the next outbox delivery batch: at most one eligible record per
 * partition, respecting in-flight `sending` blockers and retry due times.
 * Pure — callers inject `nowMs`; no Date.now() / env.
 */

import { ValidationError } from './errors.js';
import { type DeliveryRecord } from './outbox.js';
import { err, ok, type Result } from './result.js';

export interface DeliveryBatchInput {
  readonly records: readonly DeliveryRecord[];
  /** Current time, unix ms. Passed as a parameter. */
  readonly nowMs: number;
  /** Maximum records in the batch, integer ≥ 1. */
  readonly limit: number;
}

export interface DeliveryBatch {
  /** Records to send — one per partition, ascending eventId. */
  readonly selected: readonly DeliveryRecord[];
  /** Partitions with a record already in `sending` — skipped entirely. */
  readonly blockedPartitions: readonly string[];
}

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

/** Freeze Result / DeliveryBatch / nested arrays; copies avoid mutating input. */
function deepFreeze<T>(val: T, visited = new WeakSet<object>()): T {
  if (val === null || (typeof val !== 'object' && typeof val !== 'function')) {
    return val;
  }
  if (visited.has(val as object)) {
    return val;
  }
  visited.add(val as object);
  Object.freeze(val);
  for (const key of Reflect.ownKeys(val as object)) {
    const child = (val as Record<string | symbol, unknown>)[key];
    if (
      child !== null &&
      (typeof child === 'object' || typeof child === 'function') &&
      !Object.isFrozen(child)
    ) {
      deepFreeze(child, visited);
    }
  }
  return val;
}

function isEligible(record: DeliveryRecord, nowMs: number): boolean {
  if (record.state === 'pending') return true;
  if (
    record.state === 'delayed' &&
    record.nextAttemptAtMs !== null &&
    record.nextAttemptAtMs <= nowMs
  ) {
    return true;
  }
  return false;
}

function compareEventId(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Choose the next delivery batch from an in-memory snapshot of outbox records.
 * Validation failures return `err` with `{field, reason}` only — never throws.
 */
export function selectDeliveryBatch(
  input: unknown,
): Result<DeliveryBatch, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('input', 'invalid_type');
  }

  const raw = input as Record<string, unknown>;

  if (!Array.isArray(raw.records)) {
    return fail('records', 'invalid_type');
  }

  const nowMsRaw = raw.nowMs;
  if (typeof nowMsRaw !== 'number' || !Number.isSafeInteger(nowMsRaw)) {
    return fail('nowMs', 'invalid_value');
  }
  const nowMs = nowMsRaw;

  const limitRaw = raw.limit;
  if (typeof limitRaw !== 'number' || !Number.isSafeInteger(limitRaw) || limitRaw < 1) {
    return fail('limit', 'invalid_value');
  }
  const limit = limitRaw;

  const records = raw.records as readonly DeliveryRecord[];

  const blockedSet = new Set<string>();
  for (const record of records) {
    if (record.state === 'sending') {
      blockedSet.add(record.partitionKey);
    }
  }

  const bestByPartition = new Map<string, DeliveryRecord>();
  for (const record of records) {
    if (blockedSet.has(record.partitionKey)) continue;
    if (!isEligible(record, nowMs)) continue;
    const existing = bestByPartition.get(record.partitionKey);
    if (existing === undefined || record.eventId < existing.eventId) {
      bestByPartition.set(record.partitionKey, record);
    }
  }

  const selected = [...bestByPartition.values()]
    .sort((a, b) => compareEventId(a.eventId, b.eventId))
    .slice(0, limit)
    .map((r) => ({ ...r }));

  const blockedPartitions = [...blockedSet].sort(compareEventId);

  return deepFreeze(
    ok({
      selected,
      blockedPartitions,
    }),
  );
}
