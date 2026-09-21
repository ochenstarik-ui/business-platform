import { ValidationError } from '@krona/core';
import type { DatabasePool } from '@krona/db';
import type { HttpDeliveryFetch } from './http-delivery.js';
import type { WorkerLogger } from './start-worker.js';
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

export function createWorkerPass(options: WorkerPassOptions): WorkerPassFn {
  validateOptions(options);
  throw new Error('не реализовано');
}

