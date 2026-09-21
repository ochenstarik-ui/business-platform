import { writeWorkerLog } from './start-worker.js';
import { parseQueryRows } from './db-rows.js';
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
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }>;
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

type PreparedClaimItem = PartitionSortItem & {
  readonly currentState: DeliveryState;
  readonly deliveryRecord: DeliveryRecord;
  readonly sendingRecord: DeliveryRecord | null;
  readonly skipSending: boolean;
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

  const safeRollback = async (): Promise<void> => {
    try {
      await db.query('ROLLBACK', [tenantId]);
    } catch {
      // Игнорируем ошибку отката при обрыве соединения
    }
  };

  try {
    await db.query('BEGIN', [tenantId]);
  } catch (beginErr) {
    if (logger) {
      writeWorkerLog(logger, 'error', {
        level: 'error',
        message: 'transaction_begin_failed',
        tenantId,
        error: beginErr instanceof Error ? beginErr.message : String(beginErr),
      });
    }
    throw beginErr;
  }


  const rows: Record<string, unknown>[] = [];
  const eligibleRows: Record<string, unknown>[] = [];
  const preparedItems: PreparedClaimItem[] = [];

  try {
    for (const stateToClaim of statesToClaim) {
      if (rows.length >= effectiveLimit) break;
      const remainingLimit = effectiveLimit - rows.length;
      const claimRes = buildOutboxClaim({
        tenantId,
        limit: remainingLimit,
        now: nowIso,
        state: stateToClaim,
        forUpdate: true,
        skipLocked: true,
      });
      if (!claimRes.ok) {
        await safeRollback();
        return claimRes;
      }

      let queryRes: { readonly rows: readonly Record<string, unknown>[] };
      try {
        queryRes = await db.query(claimRes.value.sql, claimRes.value.values);
      } catch (queryErr) {
        await safeRollback();
        throw queryErr;
      }

      const parsedRowsRes = parseQueryRows(queryRes);
      if (!parsedRowsRes.ok) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'invalid_query_result',
            tenantId,
            error: 'Query result is not an object with rows array',
          });
        }
        await safeRollback();
        return parsedRowsRes;
      }

      for (const r of parsedRowsRes.value) {
        if (r && typeof r === 'object') {
          rows.push(r as Record<string, unknown>);
        } else {
          await safeRollback();
          return err(new ValidationError({ field: 'row', reason: 'invalid_type' }));
        }
      }

      if (requestedState === undefined && rows.length > 0) {
        break;
      }
    }

    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      if (!hasOwn(row, 'state')) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row missing required state column',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'state', reason: 'required' }));
      }
      const rowStateRaw = row['state'];
      if (typeof rowStateRaw !== 'string') {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row state is not a string',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'state', reason: 'required' }));
      }
      const rowState = rowStateRaw as DeliveryState;
      if (rowState === 'poisoned' || rowState === 'delivered') {
        continue;
      }
      eligibleRows.push(row);
    }

    for (const row of eligibleRows) {
      if (
        !hasOwn(row, 'partition_key') ||
        typeof row['partition_key'] !== 'string' ||
        row['partition_key'].trim().length === 0
      ) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row missing or invalid partition_key column',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'partition_key', reason: 'required' }));
      }
      const pKey = row['partition_key'].trim();

      if (!hasOwn(row, 'id') || typeof row['id'] !== 'string') {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row missing required id column',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'id', reason: 'required' }));
      }
      const idStr = row['id'].trim();
      if (idStr.length === 0) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row id column is empty',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'id', reason: 'invalid_value' }));
      }

      const currentState = row['state'] as DeliveryState;
      const typedPartitionKey = partitionKey(pKey);

      // Защита: отравленные и завершённые события пропускаются немедленно без чтения attempt_count
      if (currentState === 'poisoned' || currentState === 'delivered') {
        preparedItems.push({
          partitionKey: pKey,
          eventId: idStr,
          row,
          currentState,
          deliveryRecord: {
            id: idStr as Ulid,
            eventId: idStr as Ulid,
            partitionKey: typedPartitionKey,
            state: currentState,
            attemptCount: 0,
            nextAttemptAtMs: null,
            lastErrorKind: null,
          },
          sendingRecord: null,
          skipSending: true,
        });
        continue;
      }

      if (!canTransition(currentState, 'sending')) {
        preparedItems.push({
          partitionKey: pKey,
          eventId: idStr,
          row,
          currentState,
          deliveryRecord: {
            id: idStr as Ulid,
            eventId: idStr as Ulid,
            partitionKey: typedPartitionKey,
            state: currentState,
            attemptCount: 0,
            nextAttemptAtMs: null,
            lastErrorKind: null,
          },
          sendingRecord: null,
          skipSending: true,
        });
        continue;
      }

      if (!hasOwn(row, 'attempt_count')) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row missing or invalid attempt_count column',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'attempt_count', reason: 'required' }));
      }
      const rawAttempt = row['attempt_count'];
      if (typeof rawAttempt !== 'number' || !Number.isInteger(rawAttempt) || rawAttempt < 0) {
        if (logger) {
          writeWorkerLog(logger, 'error', {
            level: 'error',
            message: 'corrupted_outbox_row',
            tenantId,
            error: 'Row missing or invalid attempt_count column',
          });
        }
        await safeRollback();
        return err(new ValidationError({ field: 'attempt_count', reason: 'required' }));
      }
      const attemptCount = rawAttempt;

      const rawNextAttempt = hasOwn(row, 'next_attempt_at') ? row['next_attempt_at'] : null;
      let nextAttemptAtMs: number | null = null;
      if (rawNextAttempt !== null && rawNextAttempt !== undefined) {
        if (rawNextAttempt instanceof Date) {
          if (isNaN(rawNextAttempt.getTime())) {
            if (logger) {
              writeWorkerLog(logger, 'error', {
                level: 'error',
                message: 'corrupted_outbox_row',
                tenantId,
                error: 'Row next_attempt_at is invalid Date',
              });
            }
            await safeRollback();
            return err(new ValidationError({ field: 'next_attempt_at', reason: 'invalid_value' }));
          }
          nextAttemptAtMs = rawNextAttempt.getTime();
        } else if (typeof rawNextAttempt === 'number' && isFinite(rawNextAttempt)) {
          nextAttemptAtMs = Math.floor(rawNextAttempt);
        } else if (typeof rawNextAttempt === 'string' && rawNextAttempt.trim().length > 0) {
          const parsed = Date.parse(rawNextAttempt);
          if (isNaN(parsed)) {
            if (logger) {
              writeWorkerLog(logger, 'error', {
                level: 'error',
                message: 'corrupted_outbox_row',
                tenantId,
                error: 'Row next_attempt_at is invalid date string',
              });
            }
            await safeRollback();
            return err(new ValidationError({ field: 'next_attempt_at', reason: 'invalid_value' }));
          }
          nextAttemptAtMs = parsed;
        } else {
          if (logger) {
            writeWorkerLog(logger, 'error', {
              level: 'error',
              message: 'corrupted_outbox_row',
              tenantId,
              error: 'Row next_attempt_at has invalid type',
            });
          }
          await safeRollback();
          return err(new ValidationError({ field: 'next_attempt_at', reason: 'invalid_value' }));
        }
      }

      const lastErrorKind = (hasOwn(row, 'last_error_kind') ? row['last_error_kind'] : null) as DeliveryErrorKind | null;

      const deliveryRecord: DeliveryRecord = {
        id: idStr as Ulid,
        eventId: idStr as Ulid,
        partitionKey: typedPartitionKey,
        state: currentState,
        attemptCount,
        nextAttemptAtMs,
        lastErrorKind,
      };

      const sendingNowMs = nextAttemptAtMs !== null ? Math.max(effectiveNowMs, nextAttemptAtMs) : effectiveNowMs;
      const sendingRes = beginSending(deliveryRecord, sendingNowMs);
      if (!sendingRes.ok) {
        preparedItems.push({
          partitionKey: pKey,
          eventId: idStr,
          row,
          currentState,
          deliveryRecord,
          sendingRecord: null,
          skipSending: true,
        });
        continue;
      }

      const updateSendingRes = buildOutboxUpdate({
        tenantId,
        id: idStr,
        state: sendingRes.value.state,
        attemptCount: sendingRes.value.attemptCount,
        updatedAt: new Date(effectiveNowMs).toISOString(),
      });
      if (!updateSendingRes.ok) {
        await safeRollback();
        return updateSendingRes;
      }

      try {
        await db.query(updateSendingRes.value.sql, updateSendingRes.value.values);
      } catch (errQuery) {
        await safeRollback();
        throw errQuery;
      }

      preparedItems.push({
        partitionKey: pKey,
        eventId: idStr,
        row,
        currentState,
        deliveryRecord,
        sendingRecord: sendingRes.value,
        skipSending: false,
      });
    }

    try {
      await db.query('COMMIT', [tenantId]);
    } catch (commitErr) {
      await safeRollback();
      throw commitErr;
    }
  } catch (error) {
    await safeRollback();
    throw error;
  }

  const effectiveConcurrency = concurrency !== undefined ? concurrency : 1;

  type PartitionGroup = {
    readonly partitionKey: string;
    items: PreparedClaimItem[];
    readonly processedRecords: ProcessedOutboxRecord[];
    deliveredCount: number;
    delayedCount: number;
    poisonedCount: number;
    skippedCount: number;
  };

  const partitionGroups: PartitionGroup[] = [];
  const partitionMap = new Map<string, PartitionGroup>();

  for (const item of preparedItems) {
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
      if (item.skipSending || !item.sendingRecord) {
        group.skippedCount++;
        continue;
      }

      const row = item.row;
      const id = item.eventId;
      const currentState = item.currentState;
      const sendingRecord = item.sendingRecord;


      const rawEventType = hasOwn(row, 'event_type') ? row['event_type'] : '';
      const eventTypeStr = typeof rawEventType === 'string' ? rawEventType : '';

      const rawIdempotencyKey = hasOwn(row, 'idempotency_key') ? row['idempotency_key'] : '';
      const idempotencyKeyStr = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey : '';

      const payload = hasOwn(row, 'payload') ? row['payload'] : undefined;

      const rawCreatedAt = hasOwn(row, 'created_at') ? row['created_at'] : new Date(effectiveNowMs).toISOString();
      const createdAtVal = (rawCreatedAt ?? new Date(effectiveNowMs).toISOString()) as string | Date;

      const dispatchedEvent: OutboxDispatchedEvent = Object.freeze({
        id,
        tenant_id: tenantId,
        event_type: eventTypeStr,
        payload,
        idempotency_key: idempotencyKeyStr,
        partition_key: item.partitionKey,
        state: 'sending',
        attempt_count: sendingRecord.attemptCount,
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
        const deliveredRes = markDelivered(sendingRecord);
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
            attemptCount: sendingRecord.attemptCount,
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
          record: sendingRecord,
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

export { planEventDelivery };
export type {
  ModuleAddressResolver,
  ModuleAddress,
} from './http-delivery.js';

