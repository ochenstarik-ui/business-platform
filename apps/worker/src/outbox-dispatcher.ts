import {
  type DeliveryErrorKind,
  type DeliveryRecord,
  type DeliveryState,
  DEFAULT_RETRY_POLICY,
  type Result,
  type RetryPolicy,
  type Ulid,
  ValidationError,
  beginSending,
  canTransition,
  failDelivery,
  markDelivered,
  ok,
  err,
  partitionKey,
  planEventDelivery,
  sortByPartitionOrder,
  validateRetryPolicy,
} from '@krona/core';
import {
  buildOutboxClaim,
  buildOutboxUpdate,
} from '@krona/db';
import {
  deliverHttpEvent,
  type ModuleAddressResolver,
  type HttpDeliveryFetch,
  type HttpDeliveryLogger,
  type HttpDeliveryLoggerFn,
} from './http-delivery.js';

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
  readonly tenant_id: string;
  readonly event_type: string;
  readonly payload: unknown;
  readonly idempotency_key: string;
  readonly partition_key: string | null;
  readonly state: DeliveryState;
  readonly attempt_count: number;
  readonly next_attempt_at: string | null;
  readonly last_error_kind: DeliveryErrorKind | null;
  readonly created_at: string | Date;
  readonly updated_at: string | Date;
}

export type OutboxDeliveryHandler = (
  event: OutboxDispatchedEvent,
) => Promise<OutboxDeliveryResult> | OutboxDeliveryResult;

export interface OutboxDispatcherOptions {
  readonly db: OutboxDbClient;
  readonly tenantId: string;
  readonly deliver?: OutboxDeliveryHandler;
  readonly resolver?: ModuleAddressResolver;
  readonly fetch?: HttpDeliveryFetch;
  readonly timeoutMs?: number;
  readonly logger?: HttpDeliveryLogger | HttpDeliveryLoggerFn;
  readonly moduleId?: string;
  readonly path?: string;
  readonly endpoint?: string;
  readonly headers?: Record<string, string>;
  readonly batchSize?: number;
  readonly concurrency?: number;
  readonly state?: DeliveryState | string;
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

type PartitionSortItem = {
  readonly partitionKey: string;
  readonly eventId: string;
  readonly row: Record<string, unknown>;
};

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export async function dispatchOutboxPass(
  options: OutboxDispatcherOptions,
): Promise<Result<OutboxPassSummary, ValidationError>> {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return err(new ValidationError({ field: 'options', reason: 'invalid_type' }));
  }

  const {
    db,
    tenantId,
    deliver,
    resolver,
    fetch: fetchFn,
    timeoutMs,
    logger,
    moduleId,
    path: deliveryPath,
    endpoint,
    headers,
    batchSize,
    concurrency,
    state: requestedState,
    retryPolicy,
    nowMs,
    now,
    random,
  } = options;

  if (typeof tenantId !== 'string' || tenantId.trim().length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  if (!db || typeof db !== 'object' || typeof db.query !== 'function') {
    return err(new ValidationError({ field: 'db', reason: 'invalid_type' }));
  }

  if (resolver !== undefined && typeof resolver !== 'function') {
    return err(new ValidationError({ field: 'resolver', reason: 'invalid_type' }));
  }

  if (deliver !== undefined && typeof deliver !== 'function') {
    return err(new ValidationError({ field: 'deliver', reason: 'invalid_type' }));
  }

  if (resolver !== undefined && deliver !== undefined) {
    return err(new ValidationError({ field: 'deliver', reason: 'conflict' }));
  }

  if (typeof resolver !== 'function' && typeof deliver !== 'function') {
    return err(new ValidationError({ field: 'deliver', reason: 'invalid_type' }));
  }

  const deliverFn: OutboxDeliveryHandler =
    typeof resolver === 'function'
      ? (event: OutboxDispatchedEvent) =>
          deliverHttpEvent(event, {
            resolver,
            ...(fetchFn !== undefined ? { fetch: fetchFn } : {}),
            ...(timeoutMs !== undefined ? { timeoutMs } : {}),
            ...(logger !== undefined ? { logger } : {}),
            ...(moduleId !== undefined ? { moduleId } : {}),
            ...(deliveryPath !== undefined ? { path: deliveryPath } : {}),
            ...(endpoint !== undefined ? { endpoint } : {}),
            ...(headers !== undefined ? { headers } : {}),
          })
      : deliver!;

  if (batchSize !== undefined) {
    if (typeof batchSize !== 'number' || !isFinite(batchSize) || batchSize % 1 !== 0 || batchSize < 1) {
      return err(new ValidationError({ field: 'batchSize', reason: 'invalid_batch_size' }));
    }
  }

  if (concurrency !== undefined) {
    if (typeof concurrency !== 'number' || !Number.isFinite(concurrency) || concurrency % 1 !== 0 || concurrency < 1) {
      return err(new ValidationError({ field: 'concurrency', reason: 'invalid_concurrency' }));
    }
  }

  if (retryPolicy !== undefined) {
    const policyCheck = validateRetryPolicy(retryPolicy);
    if (!policyCheck.ok) {
      return policyCheck;
    }
  }

  let effectiveNowMs: number;
  if (nowMs !== undefined) {
    if (typeof nowMs !== 'number' || !isFinite(nowMs)) {
      return err(new ValidationError({ field: 'nowMs', reason: 'invalid_type' }));
    }
    effectiveNowMs = Math.floor(nowMs);
  } else if (now !== undefined) {
    if (typeof now === 'number') {
      if (!isFinite(now)) {
        return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
      }
      effectiveNowMs = Math.floor(now);
    } else if (now instanceof Date) {
      const time = now.getTime();
      if (isNaN(time)) {
        return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
      }
      effectiveNowMs = time;
    } else if (typeof now === 'string') {
      const parsed = Date.parse(now);
      if (isNaN(parsed)) {
        return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
      }
      effectiveNowMs = parsed;
    } else {
      return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
    }
  } else {
    effectiveNowMs = Date.now();
  }

  let randomFn: () => number;
  if (random !== undefined) {
    if (typeof random === 'function') {
      randomFn = random;
    } else if (typeof random === 'number' && isFinite(random) && random >= 0 && random <= 1) {
      randomFn = () => random;
    } else {
      return err(new ValidationError({ field: 'random', reason: 'out_of_range' }));
    }
  } else {
    randomFn = Math.random;
  }

  const effectiveLimit = batchSize !== undefined ? batchSize : 50;
  const nowIso = new Date(effectiveNowMs).toISOString();

  const statesToClaim: (DeliveryState | string)[] = requestedState !== undefined
    ? [requestedState]
    : ['pending', 'delayed'];

  const rows: Record<string, unknown>[] = [];
  for (const stateToClaim of statesToClaim) {
    if (rows.length >= effectiveLimit) break;
    const remainingLimit = effectiveLimit - rows.length;
    const claimRes = buildOutboxClaim({
      tenantId,
      limit: remainingLimit,
      now: nowIso,
      state: stateToClaim,
    });
    if (!claimRes.ok) {
      return claimRes;
    }

    const queryRes = await db.query(claimRes.value.sql, claimRes.value.values);
    let stateRows: readonly Record<string, unknown>[];
    if (Array.isArray(queryRes)) {
      stateRows = queryRes;
    } else if (
      queryRes &&
      typeof queryRes === 'object' &&
      'rows' in queryRes &&
      Array.isArray(queryRes.rows)
    ) {
      stateRows = queryRes.rows;
    } else {
      stateRows = [];
    }

    for (const r of stateRows) {
      if (r && typeof r === 'object') {
        rows.push(r as Record<string, unknown>);
      }
    }

    if (requestedState === undefined && rows.length > 0) {
      break;
    }
  }

  const eligibleRows: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const rowState = (hasOwn(row, 'state') ? row['state'] : 'pending') as DeliveryState;
    if (rowState === 'poisoned' || rowState === 'delivered') {
      continue;
    }
    eligibleRows.push(row);
  }

  const itemsToSort: PartitionSortItem[] = eligibleRows.map((row) => {
    const rawPKey = hasOwn(row, 'partition_key')
      ? row['partition_key']
      : (hasOwn(row, 'partitionKey') ? row['partitionKey'] : undefined);
    const pKey = typeof rawPKey === 'string' && rawPKey.trim().length > 0
      ? rawPKey.trim()
      : tenantId;
    const rawId = hasOwn(row, 'id') ? row['id'] : '';
    const idStr = String(rawId ?? '');
    return {
      partitionKey: pKey,
      eventId: idStr,
      row,
    };
  });

  const effectiveConcurrency = concurrency !== undefined ? concurrency : 1;

  type PartitionGroup = {
    readonly partitionKey: string;
    items: PartitionSortItem[];
    readonly processedRecords: ProcessedOutboxRecord[];
    deliveredCount: number;
    delayedCount: number;
    poisonedCount: number;
    skippedCount: number;
  };

  const partitionGroups: PartitionGroup[] = [];
  const partitionMap = new Map<string, PartitionGroup>();

  for (const item of itemsToSort) {
    let group = partitionMap.get(item.partitionKey);
    if (!group) {
      group = {
        partitionKey: item.partitionKey,
        items: [],
        processedRecords: [],
        deliveredCount: 0,
        delayedCount: 0,
        poisonedCount: 0,
        skippedCount: 0,
      };
      partitionMap.set(item.partitionKey, group);
      partitionGroups.push(group);
    }
    group.items.push(item);
  }

  for (const group of partitionGroups) {
    group.items = sortByPartitionOrder(group.items);
  }

  let fatalError: unknown = null;

  async function processPartition(group: PartitionGroup): Promise<void> {
    for (let i = 0; i < group.items.length; i++) {
      if (fatalError !== null) {
        break;
      }
      const item = group.items[i]!;
      const row = item.row;
      const rawId = hasOwn(row, 'id') ? row['id'] : '';
      const id = String(rawId ?? '');
      const currentState = (hasOwn(row, 'state') ? row['state'] : 'pending') as DeliveryState;

      if (currentState === 'poisoned' || currentState === 'delivered') {
        group.skippedCount++;
        continue;
      }

      if (!canTransition(currentState, 'sending')) {
        group.skippedCount++;
        continue;
      }

      const rawAttempts = hasOwn(row, 'attempt_count') ? row['attempt_count'] : 0;
      const attemptCount = typeof rawAttempts === 'number' && isFinite(rawAttempts)
        ? Math.floor(rawAttempts)
        : 0;

      const rawNextAttempt = hasOwn(row, 'next_attempt_at')
        ? row['next_attempt_at']
        : (hasOwn(row, 'nextAttemptAt') ? row['nextAttemptAt'] : null);
      let nextAttemptAtMs: number | null = null;
      if (rawNextAttempt instanceof Date) {
        nextAttemptAtMs = rawNextAttempt.getTime();
      } else if (typeof rawNextAttempt === 'number' && isFinite(rawNextAttempt)) {
        nextAttemptAtMs = rawNextAttempt;
      } else if (typeof rawNextAttempt === 'string' && rawNextAttempt.trim().length > 0) {
        const parsed = Date.parse(rawNextAttempt);
        if (!isNaN(parsed)) {
          nextAttemptAtMs = parsed;
        }
      }

      const rawLastErrorKind = hasOwn(row, 'last_error_kind')
        ? row['last_error_kind']
        : (hasOwn(row, 'lastErrorKind') ? row['lastErrorKind'] : null);
      const lastErrorKind = (rawLastErrorKind ?? null) as DeliveryErrorKind | null;

      const pKey = partitionKey(item.partitionKey);

      const deliveryRecord: DeliveryRecord = {
        id: id as Ulid,
        eventId: id as Ulid,
        partitionKey: pKey,
        state: currentState,
        attemptCount,
        nextAttemptAtMs,
        lastErrorKind,
      };

      const sendingNowMs = nextAttemptAtMs !== null ? Math.max(effectiveNowMs, nextAttemptAtMs) : effectiveNowMs;
      const sendingRes = beginSending(deliveryRecord, sendingNowMs);
      if (!sendingRes.ok) {
        group.skippedCount++;
        continue;
      }

      const updateSendingRes = buildOutboxUpdate({
        tenantId,
        id,
        state: sendingRes.value.state,
        attemptCount: sendingRes.value.attemptCount,
        updatedAt: new Date(effectiveNowMs).toISOString(),
      });
      if (!updateSendingRes.ok) {
        fatalError = updateSendingRes;
        break;
      }
      try {
        await db.query(updateSendingRes.value.sql, updateSendingRes.value.values);
      } catch (errQuery) {
        fatalError = errQuery;
        break;
      }

      const rawEventType = hasOwn(row, 'event_type')
        ? row['event_type']
        : (hasOwn(row, 'eventType') ? row['eventType'] : '');
      const eventTypeStr = typeof rawEventType === 'string' ? rawEventType : '';

      const rawIdempotencyKey = hasOwn(row, 'idempotency_key')
        ? row['idempotency_key']
        : (hasOwn(row, 'idempotencyKey') ? row['idempotencyKey'] : '');
      const idempotencyKeyStr = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey : '';

      const payload = hasOwn(row, 'payload') ? row['payload'] : undefined;

      const rawCreatedAt = hasOwn(row, 'created_at')
        ? row['created_at']
        : (hasOwn(row, 'createdAt') ? row['createdAt'] : new Date(effectiveNowMs).toISOString());
      const createdAtVal = (rawCreatedAt ?? new Date(effectiveNowMs).toISOString()) as string | Date;

      const dispatchedEvent: OutboxDispatchedEvent = Object.freeze({
        id,
        tenant_id: tenantId,
        event_type: eventTypeStr,
        payload,
        idempotency_key: idempotencyKeyStr,
        partition_key: item.partitionKey,
        state: 'sending',
        attempt_count: sendingRes.value.attemptCount,
        next_attempt_at: null,
        last_error_kind: null,
        created_at: createdAtVal,
        updated_at: new Date(effectiveNowMs).toISOString(),
      });

      let deliveryResult: OutboxDeliveryResult;
      try {
        deliveryResult = await deliverFn(dispatchedEvent);
      } catch (deliveryError) {
        if (deliveryError instanceof ValidationError) {
          fatalError = deliveryError;
          break;
        }
        const isPerm =
          deliveryError !== null &&
          typeof deliveryError === 'object' &&
          (deliveryError as { errorKind?: unknown }).errorKind === 'permanent';
        deliveryResult = {
          success: false,
          ok: false,
          errorKind: isPerm ? 'permanent' : 'transient',
          error: deliveryError,
        };
      }

      const isSuccess =
        deliveryResult !== null &&
        typeof deliveryResult === 'object' &&
        (deliveryResult.success === true || (deliveryResult as { ok?: boolean }).ok === true);

      if (isSuccess) {
        const deliveredRes = markDelivered(sendingRes.value);
        if (!deliveredRes.ok) {
          fatalError = err(
            new ValidationError({
              field: 'state',
              reason: (deliveredRes.error.details?.['reason'] as string | undefined) ?? 'conflict',
            }),
          );
          break;
        }
        const updateDeliveredRes = buildOutboxUpdate({
          tenantId,
          id,
          state: deliveredRes.value.state,
          updatedAt: new Date(effectiveNowMs).toISOString(),
        });
        if (!updateDeliveredRes.ok) {
          fatalError = updateDeliveredRes;
          break;
        }
        try {
          await db.query(updateDeliveredRes.value.sql, updateDeliveredRes.value.values);
        } catch (errQuery) {
          fatalError = errQuery;
          break;
        }

        group.deliveredCount++;
        group.processedRecords.push(
          Object.freeze({
            id,
            partitionKey: item.partitionKey,
            previousState: currentState,
            newState: 'delivered',
            attemptCount: sendingRes.value.attemptCount,
            nextAttemptAtMs: null,
            lastErrorKind: null,
          }),
        );
      } else {
        const errorKind: DeliveryErrorKind =
          (deliveryResult as { errorKind?: unknown })?.errorKind === 'permanent'
            ? 'permanent'
            : 'transient';

        const effectivePolicy = retryPolicy ?? DEFAULT_RETRY_POLICY;
        const failRes = failDelivery({
          record: sendingRes.value,
          errorKind,
          policy: effectivePolicy,
          nowMs: effectiveNowMs,
          random: randomFn(),
        });
        if (!failRes.ok) {
          fatalError = err(
            failRes.error instanceof ValidationError
              ? failRes.error
              : new ValidationError({
                  field: 'state',
                  reason: (failRes.error.details?.['reason'] as string | undefined) ?? 'conflict',
                }),
          );
          break;
        }

        const nextState = failRes.value.state;
        const nextAttemptAtIso =
          failRes.value.nextAttemptAtMs !== null
            ? new Date(failRes.value.nextAttemptAtMs).toISOString()
            : null;

        const updateFailedRes = buildOutboxUpdate({
          tenantId,
          id,
          state: nextState,
          attemptCount: failRes.value.attemptCount,
          nextAttemptAt: nextAttemptAtIso,
          lastErrorKind: failRes.value.lastErrorKind,
          updatedAt: new Date(effectiveNowMs).toISOString(),
        });
        if (!updateFailedRes.ok) {
          fatalError = updateFailedRes;
          break;
        }
        try {
          await db.query(updateFailedRes.value.sql, updateFailedRes.value.values);
        } catch (errQuery) {
          fatalError = errQuery;
          break;
        }

        if (nextState === 'poisoned') {
          group.poisonedCount++;
        } else {
          group.delayedCount++;
        }

        group.processedRecords.push(
          Object.freeze({
            id,
            partitionKey: item.partitionKey,
            previousState: currentState,
            newState: nextState,
            attemptCount: failRes.value.attemptCount,
            nextAttemptAtMs: failRes.value.nextAttemptAtMs,
            lastErrorKind: failRes.value.lastErrorKind,
          }),
        );

        const remainingInPartition = group.items.length - 1 - i;
        group.skippedCount += remainingInPartition;
        break;
      }
    }
  }

  let nextPartitionIndex = 0;
  async function worker(): Promise<void> {
    while (nextPartitionIndex < partitionGroups.length && fatalError === null) {
      const currentIndex = nextPartitionIndex++;
      if (currentIndex >= partitionGroups.length) {
        break;
      }
      const group = partitionGroups[currentIndex]!;
      await processPartition(group);
    }
  }

  const workerCount = Math.min(effectiveConcurrency, partitionGroups.length);
  const workers: Promise<void>[] = [];
  for (let w = 0; w < workerCount; w++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  if (fatalError !== null) {
    if (
      fatalError &&
      typeof fatalError === 'object' &&
      'ok' in fatalError &&
      (fatalError as { ok: boolean }).ok === false
    ) {
      return fatalError as Result<OutboxPassSummary, ValidationError>;
    }
    if (fatalError instanceof ValidationError) {
      return err(fatalError);
    }
    throw fatalError;
  }

  const processedRecords: ProcessedOutboxRecord[] = [];
  let deliveredCount = 0;
  let delayedCount = 0;
  let poisonedCount = 0;
  let skippedCount = 0;

  for (const group of partitionGroups) {
    deliveredCount += group.deliveredCount;
    delayedCount += group.delayedCount;
    poisonedCount += group.poisonedCount;
    skippedCount += group.skippedCount;
    for (const rec of group.processedRecords) {
      processedRecords.push(rec);
    }
  }

  const summary: OutboxPassSummary = Object.freeze({
    claimedCount: eligibleRows.length,
    deliveredCount,
    delayedCount,
    poisonedCount,
    skippedCount,
    records: Object.freeze(processedRecords),
    processedCount: processedRecords.length,
  });

  const res = ok(summary);
  return Object.freeze({
    ...res,
    claimedCount: summary.claimedCount,
    deliveredCount: summary.deliveredCount,
    delayedCount: summary.delayedCount,
    poisonedCount: summary.poisonedCount,
    skippedCount: summary.skippedCount,
    records: summary.records,
    processedCount: summary.processedCount,
  });
}

export const runOutboxPass = dispatchOutboxPass;
export const dispatchOutboxBatch = dispatchOutboxPass;
export { planEventDelivery };
export type {
  ModuleAddressResolver,
  ModuleAddress,
} from './http-delivery.js';

