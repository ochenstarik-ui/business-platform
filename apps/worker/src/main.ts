import { createDatabasePool, type DatabasePool } from '@krona/db';
import type { HttpDeliveryFetch } from './http-delivery.js';
import type { InboxEventHandler } from './inbox-consumer.js';
import { createInboxQueue, type InboxQueue } from './inbox-queue.js';
import {
  WORKER_APP_NAME,
  startWorker,
  type WorkerInstance,
  type WorkerLogger,
  writeWorkerLog,
} from './start-worker.js';
import { createTenantLister } from './tenant-list.js';
import { loadWorkerConfig } from './worker-config.js';
import type { ProcessSignalSource } from './worker-loop.js';
import { createWorkerPass } from './worker-pass.js';

const WORKER_DRIVER_LOCATION = new URL('../../api/runtime/package.json', import.meta.url);

export const DATABASE_URL_ENV = 'DATABASE_URL';

/** Всё, что работнику нужно от процесса, — передаётся снаружи, сам он к процессу не обращается. */
export interface WorkerRuntime {
  readonly env: unknown;
  readonly signalSource: ProcessSignalSource;
  readonly logger: WorkerLogger;
  /** чем поднять соединение с базой; по умолчанию — драйвер из runtime-набора апи */
  readonly createPool?: (databaseUrl: string) => DatabasePool;
  /** кого обслуживать; по умолчанию перечень спрашивается у базы на каждом проходе */
  readonly listTenantIds?: () => Promise<readonly string[]>;
  readonly fetch?: HttpDeliveryFetch;
  readonly deliveryTimeoutMs?: number;
}

export interface RunningWorker extends WorkerInstance {
  /** очередь входящих этого процесса: что сюда положат, разберёт ближайший проход */
  readonly inbox: InboxQueue;
  /** завершается, когда цикл остановлен и соединение с базой закрыто */
  readonly done: Promise<void>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isSignalSource(value: unknown): value is ProcessSignalSource {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.on === 'function' || typeof candidate.addListener === 'function';
}

/** Принятое входящее событие пока только фиксируется в журнале — потребителей у входящих ещё нет. */
function createInboxLogHandler(logger: WorkerLogger): InboxEventHandler {
  return (event) => {
    writeWorkerLog(logger, 'info', {
      level: 'info',
      message: 'inbox_event_accepted',
      idempotencyKey: event.idempotencyKey,
      eventType: event.eventType,
    });
  };
}

/**
 * Точка входа работника: настройки из окружения, соединение с базой,
 * проход (раздача исходящих + разбор входящих) и цикл с остановкой по сигналу.
 *
 * Порядок: сначала проверяются настройки и арендаторы — без базы; только
 * потом поднимается пул. Если цикл не запустился, пул закрывается тут же.
 * После остановки по сигналу пул закрывается, и `done` завершается.
 */
export async function runWorker(runtime: WorkerRuntime): Promise<RunningWorker> {
  if (!runtime || typeof runtime !== 'object') {
    throw new TypeError('runWorker requires a runtime object with fields: env, signalSource, logger');
  }
  const { env, signalSource, logger } = runtime;
  if (!env || typeof env !== 'object' || Array.isArray(env)) {
    throw new TypeError('Missing required field: env');
  }
  if (!isSignalSource(signalSource)) {
    throw new TypeError('Missing required field: signalSource');
  }
  if (logger === undefined || logger === null) {
    throw new TypeError('Missing required field: logger');
  }

  const configResult = loadWorkerConfig(env);
  if (!configResult.ok) {
    throw configResult.error;
  }
  const databaseUrl = (env as Record<string, unknown>)[DATABASE_URL_ENV];
  if (typeof databaseUrl !== 'string' || databaseUrl.trim().length === 0) {
    throw new Error(`${DATABASE_URL_ENV} is required`);
  }

  const createPool =
    typeof runtime.createPool === 'function'
      ? runtime.createPool
      : (url: string) => createDatabasePool(url, { driverLocation: WORKER_DRIVER_LOCATION });
  const pool = createPool(databaseUrl);
  const inbox = createInboxQueue();

  const pass = createWorkerPass({
    pool,
    listTenantIds: runtime.listTenantIds ?? createTenantLister(pool),
    config: configResult.value,
    logger,
    inboxSource: inbox,
    inboxHandler: createInboxLogHandler(logger),
    inboxConsumer: WORKER_APP_NAME,
    ...(runtime.fetch !== undefined ? { fetch: runtime.fetch } : {}),
    ...(runtime.deliveryTimeoutMs !== undefined ? { deliveryTimeoutMs: runtime.deliveryTimeoutMs } : {}),
  });

  let worker: WorkerInstance;
  try {
    worker = await startWorker({
      env,
      pass,
      signalSource,
      logger,
      onError: (error: unknown) => {
        writeWorkerLog(logger, 'error', {
          level: 'error',
          message: 'worker_pass_error',
          error: errorMessage(error),
        });
      },
    });
  } catch (error: unknown) {
    await pool.end();
    throw error;
  }

  writeWorkerLog(logger, 'info', {
    level: 'info',
    message: 'worker_started',
    pollIntervalMs: worker.config.pollIntervalMs,
    batchSize: worker.config.batchSize,
    concurrency: worker.config.concurrency,
  });

  const loopPromise = worker.loopPromise ?? Promise.resolve();
  const done = loopPromise.then(
    async () => {
      await pool.end();
      writeWorkerLog(logger, 'info', { level: 'info', message: 'worker_stopped' });
    },
    async (error: unknown) => {
      await pool.end();
      throw error;
    },
  );

  return Object.freeze({
    loop: worker.loop,
    config: worker.config,
    loopPromise,
    stop: worker.stop,
    inbox,
    done,
  });
}
