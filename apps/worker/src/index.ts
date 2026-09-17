/**
 * @krona/worker
 * Background worker entrypoint (outbox publisher, scheduled jobs, async consumers).
 * Minimal scaffold stub (to be populated by KRONA-DEV-02).
 */
export const WORKER_APP_NAME = 'krona-worker';

export async function startWorker(): Promise<void> {
  console.log(`[${WORKER_APP_NAME}] Starting minimal scaffold stub...`);
  console.log(`[${WORKER_APP_NAME}] Ready (stub mode)`);
}

if (process.env.NODE_ENV !== 'test' && import.meta.url === `file://${process.argv[1]}`) {
  void startWorker();
}

export { parseDuration } from './parse-duration.js';
export { loadWorkerConfig, type WorkerConfig } from './worker-config.js';
export {
  dispatchOutboxPass,
  runOutboxPass,
  dispatchOutboxBatch,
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
  processInboxEvent,
  handleInboxEvent,
  receiveInboxEvent,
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

