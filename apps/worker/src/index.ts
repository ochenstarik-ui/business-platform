/**
 * @krona/worker
 * Background worker entrypoint (outbox publisher, scheduled jobs, async consumers).
 * Minimal scaffold stub (to be populated by KRONA-DEV-02).
 */
import type { ProcessSignalSource, WorkerLoop, WorkerPassFn, WorkerStopResult } from './worker-loop.js';
import type { WorkerConfig } from './worker-config.js';

export const WORKER_APP_NAME = 'krona-worker';

export interface StartWorkerOptions {
  readonly env?: unknown;
  readonly pass?: WorkerPassFn;
  readonly runPass?: WorkerPassFn;
  readonly signalSource?: ProcessSignalSource;
  readonly signals?: ProcessSignalSource;
  readonly source?: ProcessSignalSource;
  readonly logger?: {
    log?: (...args: readonly unknown[]) => void;
    info?: (...args: readonly unknown[]) => void;
    error?: (...args: readonly unknown[]) => void;
    warn?: (...args: readonly unknown[]) => void;
  } | ((...args: readonly unknown[]) => void);
  readonly log?: (...args: readonly unknown[]) => void;
  readonly sleep?: (ms: number) => Promise<void> | void;
  readonly onError?: (error: unknown) => Promise<void> | void;
}

export type StartWorkerDependencies = StartWorkerOptions;

export interface WorkerInstance {
  readonly loop: WorkerLoop;
  readonly config: WorkerConfig;
  readonly loopPromise?: Promise<void>;
  stop(): Promise<WorkerStopResult>;
}

export async function startWorker(
  _optionsOrEnv?: StartWorkerOptions | unknown,
  _maybePass?: WorkerPassFn,
  _maybeSignalSource?: ProcessSignalSource,
  _maybeLogger?: StartWorkerOptions['logger'],
): Promise<WorkerInstance> {
  throw new Error('не реализовано');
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

