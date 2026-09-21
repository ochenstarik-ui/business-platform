import { ValidationError } from '@krona/core';
import {
  createInstalledModuleResolver,
  withTenantConnection,
  type DatabasePool,
} from '@krona/db';
import type { HttpDeliveryFetch } from './http-delivery.js';
import { dispatchOutboxPass } from './outbox-dispatcher.js';
import { type WorkerLogger, writeWorkerLog } from './start-worker.js';
import type { WorkerConfig } from './worker-config.js';
import type { WorkerPassFn } from './worker-loop.js';

export interface WorkerPassOptions {
  readonly pool: DatabasePool;
  /**
   * Кого обслуживать. Спрашивается у базы на каждом проходе, поэтому организация, заведённая
   * минуту назад, попадает в обслуживание без перезапуска работника и без правки окружения.
   */
  readonly listTenantIds: () => Promise<readonly string[]>;
  readonly config: Pick<WorkerConfig, 'batchSize' | 'concurrency'>;
  readonly logger: WorkerLogger;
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
  if ('inboxSource' in o || 'inboxHandler' in o || 'inboxConsumer' in o) {
    throw new ValidationError({ field: 'inboxSource', reason: 'unsupported' });
  }
}

/**
 * Один проход работника: раздача исходящих по каждому арендатору.
 *
 * Раздача исходящих идёт на соединении, привязанном к арендатору,
 * адреса модулей берутся из его установленных модулей. Отказ у одного
 * арендатора не мешает остальным: он попадает в журнал и в итог прохода,
 * а сам проход считается неудачным (цикл сделает паузу и повторит).
 */
export function createWorkerPass(options: WorkerPassOptions): WorkerPassFn {
  validateOptions(options);

  const {
    pool,
    listTenantIds,
    config,
    logger,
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

    const summary: WorkerPassSummary = {
      claimedCount,
      deliveredCount,
      delayedCount,
      poisonedCount,
      skippedCount,
      failedTenantIds: Object.freeze(failures.map((f) => f.tenantId)),
    };

    if (failures.length > 0) {
      return Object.freeze({ ...summary, ok: false, error: new WorkerPassError(failures) });
    }
    return Object.freeze({ ...summary, ok: true });
  };
}

