/**
 * @krona/worker
 * Работник очередей: раздача исходящих модулям, разбор входящих, цикл с остановкой по сигналу.
 *
 * Файл — и поверхность пакета, и программа: блок прямого запуска внизу
 * срабатывает только когда этот модуль передан интерпретатору первым доводом.
 */
import { isEntryModule } from '@krona/core';
import { runWorker } from './main.js';

export { isEntryModule } from '@krona/core';
export {
  WORKER_APP_NAME,
  startWorker,
  writeWorkerLog,
  type StartWorkerOptions,
  type WorkerInstance,
  type WorkerLogLevel,
  type WorkerLogger,
} from './start-worker.js';
export {
  DATABASE_URL_ENV,
  runWorker,
  type RunningWorker,
  type WorkerRuntime,
} from './main.js';
export {
  createWorkerPass,
  WorkerPassError,
  type WorkerPassOptions,
  type WorkerPassOutcome,
  type WorkerPassSummary,
} from './worker-pass.js';
export {
  createInboxQueue,
  type InboxPendingEvent,
  type InboxQueue,
  type InboxSource,
} from './inbox-queue.js';
export {
  createDatabasePool,
  withTenantConnection,
  createInstalledModuleResolver,
  type DatabasePool,
  type DatabaseClient,
  type QueryResult,
  type DatabasePool as WorkerDbPool,
  type DatabaseClient as WorkerDbConnection,
  type QueryResult as WorkerQueryResult,
} from '@krona/db';
export { parseDuration } from './parse-duration.js';
export { loadWorkerConfig, type WorkerConfig } from './worker-config.js';
export { TENANT_LIST_FUNCTION, createTenantLister } from './tenant-list.js';
export {
  dispatchOutboxPass,
  type OutboxDbClient,
  type OutboxDeliveryResult,
  type OutboxDispatchedEvent,
  type OutboxDeliveryHandler,
  type OutboxDispatcherOptions,
  type ProcessedOutboxRecord,
  type OutboxPassSummary,
} from './outbox-dispatcher.js';
export {
  consumeInboxEvent,
  type InboxDbClient,
  type InboxIncomingEvent,
  type InboxEventHandler,
  type InboxConsumerOptions,
  type InboxOutcome,
  type InboxProcessResult,
} from './inbox-consumer.js';
export {
  WorkerLoop,
  subscribeWorkerSignals,
  type WorkerLoopOptions,
  type WorkerPassResult,
  type WorkerPassFn,
  type WorkerStopStatus,
  type WorkerStopResult,
  type ProcessSignalSource,
  type WorkerSignalTarget,
} from './worker-loop.js';
export {
  deliverHttpEvent,
  deliverEventToModule,
  deliverToModule,
  httpDeliveryHandler,
  createHttpDeliveryHandler,
  createModuleDeliveryHandler,
  type ModuleAddressResolver,
  type ModuleAddress,
  type HttpDeliveryOptions,
  type HttpDeliveryHandler,
  type HttpDeliveryFetch,
  type HttpDeliveryLogger,
  type HttpDeliveryLoggerFn,
  type DeliveryFailureRecord,
} from './http-delivery.js';

// Прямой запуск: `node apps/worker/dist/index.js`. Всё, что нужно от процесса,
// передаётся здесь и только здесь; сам работник к процессу не обращается.
if (isEntryModule(import.meta.url, process.argv)) {
  runWorker({ env: process.env, signalSource: process, logger: console })
    .then((worker) => worker.done)
    .catch((error: unknown) => {
      const details =
        error instanceof Error && 'details' in error && error.details !== undefined
          ? { details: error.details }
          : {};
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'worker_failed',
          error: error instanceof Error ? error.message : String(error),
          ...details,
        }),
      );
      process.exitCode = 1;
    });
}
