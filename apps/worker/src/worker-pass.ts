import { ValidationError } from '@krona/core';
import type { WorkerDbPool } from './database-pool.js';
import type { HttpDeliveryFetch } from './http-delivery.js';
import { consumeInboxEvent, type InboxEventHandler, type InboxProcessResult } from './inbox-consumer.js';
import type { InboxSource } from './inbox-queue.js';
import { createInstalledModuleResolver } from './module-address.js';
import { dispatchOutboxPass } from './outbox-dispatcher.js';
import { type WorkerLogger, writeWorkerLog } from './start-worker.js';
import { withTenantConnection } from './tenant-connection.js';
import type { WorkerConfig } from './worker-config.js';
import type { WorkerPassFn } from './worker-loop.js';

export interface WorkerPassOptions {
  readonly pool: WorkerDbPool;
  /**
   * Кого обслуживать. Спрашивается у базы на каждом проходе, поэтому организация, заведённая
   * минуту назад, попадает в обслуживание без перезапуска работника и без правки окружения.
   */
  readonly listTenantIds: () => Promise<readonly string[]>;
  readonly config: Pick<WorkerConfig, 'batchSize' | 'concurrency'>;
  readonly logger: WorkerLogger;
  readonly inboxSource: InboxSource;
  readonly inboxHandler: InboxEventHandler;
  readonly inboxConsumer: string;
  readonly fetch?: HttpDeliveryFetch;
  readonly deliveryTimeoutMs?: number;
}

// Псевдоним типа, а не interface: цикл принимает итог прохода как запись с
// произвольными ключами, и только псевдоним совместим с такой записью.
export type WorkerPassSummary = {
  /** сколько исходящих забрано за проход по всем арендаторам — по этому числу цикл решает, делать ли паузу */
  readonly claimedCount: number;
  readonly deliveredCount: number;
  readonly delayedCount: number;
  readonly poisonedCount: number;
  readonly skippedCount: number;
  readonly inboxProcessedCount: number;
  readonly inboxReplayCount: number;
  readonly inboxConflictCount: number;
  readonly inboxFailedCount: number;
  readonly failedTenantIds: readonly string[];
};

export type WorkerPassOutcome =
  | (WorkerPassSummary & { readonly ok: true })
  | (WorkerPassSummary & { readonly ok: false; readonly error: unknown });

export class WorkerPassError extends Error {
  readonly failures: readonly { readonly tenantId: string; readonly error: unknown }[];

  public constructor(failures: readonly { readonly tenantId: string; readonly error: unknown }[]) {
    super(`Проход работника не удался у арендаторов: ${failures.map((f) => f.tenantId).join(', ')}`);
    this.name = 'WorkerPassError';
    this.failures = failures;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function validateOptions(options: unknown): asserts options is WorkerPassOptions {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new ValidationError({ field: 'options', reason: 'invalid_type' });
  }
  const o = options as Record<string, unknown>;
  const pool = o.pool as { connect?: unknown } | undefined;
  if (!pool || typeof pool !== 'object' || typeof pool.connect !== 'function') {
    throw new ValidationError({ field: 'pool', reason: 'invalid_type' });
  }
  if (typeof o.listTenantIds !== 'function') {
    throw new ValidationError({ field: 'listTenantIds', reason: 'invalid_type' });
  }
  const config = o.config as { batchSize?: unknown; concurrency?: unknown } | undefined;
  if (
    !config ||
    typeof config !== 'object' ||
    !Number.isSafeInteger(config.batchSize) ||
    (config.batchSize as number) < 1 ||
    !Number.isSafeInteger(config.concurrency) ||
    (config.concurrency as number) < 1
  ) {
    throw new ValidationError({ field: 'config', reason: 'invalid_type' });
  }
  if (o.logger === undefined || o.logger === null) {
    throw new ValidationError({ field: 'logger', reason: 'required' });
  }
  const source = o.inboxSource as { pull?: unknown } | undefined;
  if (!source || typeof source !== 'object' || typeof source.pull !== 'function') {
    throw new ValidationError({ field: 'inboxSource', reason: 'invalid_type' });
  }
  if (typeof o.inboxHandler !== 'function') {
    throw new ValidationError({ field: 'inboxHandler', reason: 'invalid_type' });
  }
  if (typeof o.inboxConsumer !== 'string' || o.inboxConsumer.trim().length === 0) {
    throw new ValidationError({ field: 'inboxConsumer', reason: 'invalid_type' });
  }
}

/**
 * Один проход работника: раздача исходящих по каждому арендатору,
 * затем разбор входящих из источника.
 *
 * Раздача исходящих идёт на соединении, привязанном к арендатору,
 * адреса модулей берутся из его установленных модулей. Отказ у одного
 * арендатора не мешает остальным: он попадает в журнал и в итог прохода,
 * а сам проход считается неудачным (цикл сделает паузу и повторит).
 *
 * Разбор входящих: каждая запись из источника проходит `consumeInboxEvent`
 * на своём соединении — дедупликация и обработчик в одной сделке.
 */
export function createWorkerPass(options: WorkerPassOptions): WorkerPassFn {
  validateOptions(options);

  const {
    pool,
    listTenantIds,
    config,
    logger,
    inboxSource,
    inboxHandler,
    inboxConsumer,
    fetch: fetchFn,
    deliveryTimeoutMs,
  } = options;
  return async (): Promise<WorkerPassOutcome> => {
    const tenants: readonly string[] = Object.freeze([...new Set(await listTenantIds())]);
    let claimedCount = 0;
    let deliveredCount = 0;
    let delayedCount = 0;
    let poisonedCount = 0;
    let skippedCount = 0;
    const failures: { readonly tenantId: string; readonly error: unknown }[] = [];

    for (const tenantId of tenants) {
      try {
        await withTenantConnection(pool, tenantId, async (db) => {
          const result = await dispatchOutboxPass({
            db,
            tenantId,
            resolver: createInstalledModuleResolver(db, tenantId),
            batchSize: config.batchSize,
            concurrency: config.concurrency,
            logger,
            ...(fetchFn !== undefined ? { fetch: fetchFn } : {}),
            ...(deliveryTimeoutMs !== undefined ? { timeoutMs: deliveryTimeoutMs } : {}),
          });
          if (!result.ok) {
            throw result.error;
          }
          claimedCount += result.value.claimedCount;
          deliveredCount += result.value.deliveredCount;
          delayedCount += result.value.delayedCount;
          poisonedCount += result.value.poisonedCount;
          skippedCount += result.value.skippedCount;
        });
      } catch (error: unknown) {
        failures.push({ tenantId, error });
        writeWorkerLog(logger, 'error', {
          level: 'error',
          message: 'outbox_pass_failed',
          tenantId,
          error: errorMessage(error),
        });
      }
    }

    let inboxProcessedCount = 0;
    let inboxReplayCount = 0;
    let inboxConflictCount = 0;
    let inboxFailedCount = 0;

    const pending = await inboxSource.pull(config.batchSize);
    for (const item of pending) {
      let result: InboxProcessResult;
      const db = await pool.connect();
      try {
        result = await consumeInboxEvent({
          db,
          tenantId: item.tenantId,
          consumer: inboxConsumer,
          handler: inboxHandler,
          event: item.event,
        });
      } catch (error: unknown) {
        inboxFailedCount += 1;
        writeWorkerLog(logger, 'error', {
          level: 'error',
          message: 'inbox_event_failed',
          tenantId: item.tenantId,
          idempotencyKey: item.event.idempotencyKey,
          error: errorMessage(error),
        });
        db.release(true);
        continue;
      }
      db.release();

      switch (result.outcome) {
        case 'processed':
          inboxProcessedCount += 1;
          break;
        case 'replay':
          inboxReplayCount += 1;
          break;
        case 'conflict':
          inboxConflictCount += 1;
          break;
        default:
          inboxFailedCount += 1;
          writeWorkerLog(logger, 'warn', {
            level: 'warn',
            message: 'inbox_event_rejected',
            tenantId: item.tenantId,
            idempotencyKey: result.idempotencyKey,
            errorKind: result.errorKind,
          });
      }
    }

    const summary: WorkerPassSummary = {
      claimedCount,
      deliveredCount,
      delayedCount,
      poisonedCount,
      skippedCount,
      inboxProcessedCount,
      inboxReplayCount,
      inboxConflictCount,
      inboxFailedCount,
      failedTenantIds: Object.freeze(failures.map((f) => f.tenantId)),
    };

    if (failures.length > 0) {
      return Object.freeze({ ...summary, ok: false, error: new WorkerPassError(failures) });
    }
    return Object.freeze({ ...summary, ok: true });
  };
}
