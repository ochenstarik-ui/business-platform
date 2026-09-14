/**
 * Pure outbox delivery record rules: states, transitions, retry policy,
 * error classification hooks, and partition-key ordering.
 * No DB / queues / timers — callers inject `nowMs` and `random` (0..1).
 */

import { ConflictError, ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { isUlid, type Ulid } from './ulid.js';

/** Lifecycle of a delivery (outbox) record. */
export type DeliveryState =
  | 'pending'
  | 'sending'
  | 'delivered'
  | 'delayed'
  | 'poisoned';

/** Caller-supplied classification of the last delivery failure. */
export type DeliveryErrorKind = 'transient' | 'permanent';

/** Opaque partition key (e.g. tenantId + aggregateId). */
export type PartitionKey = string & { readonly __brand: 'PartitionKey' };

export function partitionKey(value: string): PartitionKey {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError({ field: 'partitionKey', reason: 'empty' });
  }
  return value as PartitionKey;
}

/**
 * Allowed transitions (from → to). Empty targets = terminal (except poisoned
 * which may return to pending via requeuePoisoned).
 * Illegal moves return ConflictError — never silent pass.
 */
const ALLOWED_TRANSITIONS: Readonly<Record<DeliveryState, readonly DeliveryState[]>> = {
  pending: ['sending'],
  sending: ['delivered', 'delayed', 'poisoned'],
  delayed: ['sending', 'poisoned'],
  delivered: [],
  poisoned: ['pending'],
};

export function canTransition(from: DeliveryState, to: DeliveryState): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertTransition(
  from: DeliveryState,
  to: DeliveryState,
): Result<true, ConflictError> {
  if (canTransition(from, to)) return ok(true);
  return err(
    new ConflictError({
      field: 'state',
      reason: 'illegal_delivery_transition',
      from,
      to,
    }),
  );
}

export type RetryPolicy = {
  /** Base delay for attempt 1 (ms). Must be > 0. */
  readonly baseDelayMs: number;
  /** Hard ceiling for computed delay before jitter (ms). */
  readonly maxDelayMs: number;
  /** Maximum delivery attempts; after this the record is poisoned. */
  readonly maxAttempts: number;
  /**
   * Jitter fraction in [0, 1].
   * Final delay ∈ [capped * (1 - jitterFraction), capped] when random ∈ [0, 1].
   */
  readonly jitterFraction: number;
};

export const DEFAULT_RETRY_POLICY: RetryPolicy = Object.freeze({
  baseDelayMs: 1_000,
  maxDelayMs: 60_000,
  maxAttempts: 8,
  jitterFraction: 0.2,
});

export type DeliveryRecord = {
  readonly id: Ulid;
  /** Event id being delivered (ULID; orders within a partition). */
  readonly eventId: Ulid;
  readonly partitionKey: PartitionKey;
  readonly state: DeliveryState;
  /** Number of send attempts already started (incremented on → sending). */
  readonly attemptCount: number;
  /** Earliest time (unix ms) when a delayed record may be retried. */
  readonly nextAttemptAtMs: number | null;
  readonly lastErrorKind: DeliveryErrorKind | null;
};

export type CreateDeliveryRecordInput = {
  readonly id: Ulid;
  readonly eventId: Ulid;
  readonly partitionKey: PartitionKey | string;
};

/**
 * Delay formula (documented for reviewers):
 *
 *   capped = min(maxDelayMs, baseDelayMs * 2^(attemptCount - 1))
 *   delayMs = capped * (1 - jitterFraction) + capped * jitterFraction * random
 *
 * where:
 * - `attemptCount` is the number of failed attempts so far (≥ 1 when computing delay)
 * - `random` ∈ [0, 1] (injected; inclusive bounds treated as [0, 1])
 * - thus delayMs ∈ [capped * (1 - jitterFraction), capped]
 *
 * After the last allowed attempt fails (attemptCount >= maxAttempts), no delay
 * is computed — the record becomes `poisoned`.
 */
export function computeRetryDelayMs(
  policy: RetryPolicy,
  attemptCount: number,
  random: number,
): Result<number, ValidationError> {
  const policyCheck = validateRetryPolicy(policy);
  if (!policyCheck.ok) return policyCheck;

  if (!Number.isInteger(attemptCount) || attemptCount < 1) {
    return err(
      new ValidationError({ field: 'attemptCount', reason: 'invalid_attempt_count' }),
    );
  }
  if (!Number.isFinite(random) || random < 0 || random > 1) {
    return err(new ValidationError({ field: 'random', reason: 'out_of_range' }));
  }

  const exp = 2 ** (attemptCount - 1);
  const raw = policy.baseDelayMs * exp;
  const capped = Math.min(policy.maxDelayMs, raw);
  const low = capped * (1 - policy.jitterFraction);
  const delayMs = low + capped * policy.jitterFraction * random;
  return ok(delayMs);
}

export function validateRetryPolicy(policy: RetryPolicy): Result<true, ValidationError> {
  if (!Number.isFinite(policy.baseDelayMs) || policy.baseDelayMs <= 0) {
    return err(new ValidationError({ field: 'baseDelayMs', reason: 'invalid' }));
  }
  if (!Number.isFinite(policy.maxDelayMs) || policy.maxDelayMs < policy.baseDelayMs) {
    return err(new ValidationError({ field: 'maxDelayMs', reason: 'invalid' }));
  }
  if (!Number.isInteger(policy.maxAttempts) || policy.maxAttempts < 1) {
    return err(new ValidationError({ field: 'maxAttempts', reason: 'invalid' }));
  }
  if (
    !Number.isFinite(policy.jitterFraction) ||
    policy.jitterFraction < 0 ||
    policy.jitterFraction > 1
  ) {
    return err(new ValidationError({ field: 'jitterFraction', reason: 'out_of_range' }));
  }
  return ok(true);
}

export function createDeliveryRecord(
  input: CreateDeliveryRecordInput,
): Result<DeliveryRecord, ValidationError> {
  if (!isUlid(input.id)) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_ulid' }));
  }
  if (!isUlid(input.eventId)) {
    return err(new ValidationError({ field: 'eventId', reason: 'invalid_ulid' }));
  }
  let key: PartitionKey;
  try {
    key = partitionKey(String(input.partitionKey));
  } catch (e) {
    if (e instanceof ValidationError) return err(e);
    throw e;
  }

  return ok({
    id: input.id,
    eventId: input.eventId,
    partitionKey: key,
    state: 'pending',
    attemptCount: 0,
    nextAttemptAtMs: null,
    lastErrorKind: null,
  });
}

function transitionState(
  record: DeliveryRecord,
  to: DeliveryState,
  patch: Partial<
    Pick<DeliveryRecord, 'attemptCount' | 'nextAttemptAtMs' | 'lastErrorKind'>
  > = {},
): Result<DeliveryRecord, ConflictError> {
  const check = assertTransition(record.state, to);
  if (!check.ok) return check;
  return ok({
    ...record,
    state: to,
    ...patch,
  });
}

/** pending | delayed → sending; increments attemptCount. */
export function beginSending(
  record: DeliveryRecord,
  nowMs: number,
): Result<DeliveryRecord, ConflictError | ValidationError> {
  if (!Number.isFinite(nowMs)) {
    return err(new ValidationError({ field: 'nowMs', reason: 'invalid' }));
  }
  if (record.state === 'delayed') {
    if (record.nextAttemptAtMs !== null && nowMs < record.nextAttemptAtMs) {
      return err(
        new ConflictError({
          field: 'nextAttemptAtMs',
          reason: 'retry_not_due',
          nowMs,
          nextAttemptAtMs: record.nextAttemptAtMs,
        }),
      );
    }
  }
  return transitionState(record, 'sending', {
    attemptCount: record.attemptCount + 1,
    nextAttemptAtMs: null,
  });
}

/** sending → delivered. */
export function markDelivered(
  record: DeliveryRecord,
): Result<DeliveryRecord, ConflictError> {
  return transitionState(record, 'delivered', {
    nextAttemptAtMs: null,
    lastErrorKind: null,
  });
}

export type FailDeliveryInput = {
  readonly record: DeliveryRecord;
  readonly errorKind: DeliveryErrorKind;
  readonly policy: RetryPolicy;
  readonly nowMs: number;
  /** Uniform random in [0, 1] for jitter. */
  readonly random: number;
};

/**
 * Handle a failed send while in `sending`.
 * - permanent → poisoned immediately
 * - transient + attemptCount >= maxAttempts → poisoned
 * - transient otherwise → delayed with nextAttemptAtMs = nowMs + delay
 */
export function failDelivery(
  input: FailDeliveryInput,
): Result<DeliveryRecord, ConflictError | ValidationError> {
  const { record, errorKind, policy, nowMs, random } = input;
  if (record.state !== 'sending') {
    return err(
      new ConflictError({
        field: 'state',
        reason: 'illegal_delivery_transition',
        from: record.state,
        to: 'delayed_or_poisoned',
      }),
    );
  }
  if (!Number.isFinite(nowMs)) {
    return err(new ValidationError({ field: 'nowMs', reason: 'invalid' }));
  }

  if (errorKind === 'permanent') {
    return transitionState(record, 'poisoned', {
      nextAttemptAtMs: null,
      lastErrorKind: 'permanent',
    });
  }

  if (record.attemptCount >= policy.maxAttempts) {
    return transitionState(record, 'poisoned', {
      nextAttemptAtMs: null,
      lastErrorKind: 'transient',
    });
  }

  const delay = computeRetryDelayMs(policy, record.attemptCount, random);
  if (!delay.ok) return delay;

  return transitionState(record, 'delayed', {
    nextAttemptAtMs: nowMs + delay.value,
    lastErrorKind: 'transient',
  });
}

/**
 * Lexicographic ULID order within one partition.
 * Returns negative if a should be delivered before b.
 */
export function comparePartitionOrder(
  a: { readonly partitionKey: string; readonly eventId: string },
  b: { readonly partitionKey: string; readonly eventId: string },
): number {
  if (a.partitionKey !== b.partitionKey) {
    return a.partitionKey < b.partitionKey ? -1 : 1;
  }
  if (a.eventId === b.eventId) return 0;
  return a.eventId < b.eventId ? -1 : 1;
}

/**
 * Whether `candidate` may be delivered given the last successfully delivered
 * event id in the same partition (`null` if none yet).
 *
 * Rule: within one partition key, a smaller ULID must not be delivered after
 * a larger one. If lastDeliveredEventId is set and candidate.eventId < last,
 * delivery is rejected.
 */
export function canDeliverInPartitionOrder(
  candidate: { readonly partitionKey: string; readonly eventId: Ulid | string },
  lastDeliveredEventId: Ulid | string | null,
): boolean {
  if (lastDeliveredEventId === null) return true;
  return !(candidate.eventId < lastDeliveredEventId);
}

export function assertPartitionDeliveryOrder(
  candidate: { readonly partitionKey: string; readonly eventId: Ulid | string },
  lastDeliveredEventId: Ulid | string | null,
): Result<true, ConflictError> {
  if (canDeliverInPartitionOrder(candidate, lastDeliveredEventId)) {
    return ok(true);
  }
  return err(
    new ConflictError({
      field: 'eventId',
      reason: 'partition_order_violation',
      eventId: candidate.eventId,
      lastDeliveredEventId,
      partitionKey: candidate.partitionKey,
    }),
  );
}

/**
 * Sort delivery candidates for one partition by ULID ascending.
 * Records from other partitions are left relative-stable but grouped after
 * a primary sort by partitionKey then eventId.
 */
export function sortByPartitionOrder<
  T extends { readonly partitionKey: string; readonly eventId: string },
>(items: readonly T[]): T[] {
  return items.slice().sort(comparePartitionOrder);
}

export type RequeueOutcome = {
  readonly record: DeliveryRecord;
  /** true if same partition already has delivered records with larger eventId */
  readonly breaksPartitionOrder: boolean;
};

export type RequeuePoisonedInput = {
  readonly record: DeliveryRecord;
  /** Largest eventId already delivered in this partition; null = none */
  readonly lastDeliveredEventId: string | null;
};

/**
 * Return a poisoned delivery record to the pending queue.
 * Always succeeds when state is poisoned (even if partition order would break);
 * reports `breaksPartitionOrder` for the caller to decide.
 * Does not mutate input; freezes the outcome and returned record.
 */
export function requeuePoisoned(
  input: RequeuePoisonedInput,
): Result<RequeueOutcome, ConflictError | ValidationError> {
  const transitioned = transitionState(input.record, 'pending', {
    attemptCount: 0,
    nextAttemptAtMs: null,
    lastErrorKind: null,
  });
  if (!transitioned.ok) return transitioned;

  const breaksPartitionOrder = !canDeliverInPartitionOrder(
    input.record,
    input.lastDeliveredEventId,
  );

  const record = Object.freeze(transitioned.value);
  return ok(
    Object.freeze({
      record,
      breaksPartitionOrder,
    }),
  );
}
