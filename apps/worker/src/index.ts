/**
 * @krona/worker
 * Background worker entrypoint (outbox publisher, scheduled jobs, async consumers).
 * Minimal scaffold stub (to be populated by KRONA-DEV-02).
 */
import { loadWorkerConfig, type WorkerConfig } from './worker-config.js';
import {
  WorkerLoop,
  subscribeWorkerSignals,
  type ProcessSignalSource,
  type WorkerLoopOptions,
  type WorkerPassFn,
  type WorkerStopResult,
} from './worker-loop.js';

export const WORKER_APP_NAME = 'krona-worker';

export interface StartWorkerOptions {
  readonly env: unknown;
  readonly pass: WorkerPassFn;
  readonly signalSource: ProcessSignalSource;
  readonly logger: {
    readonly info?: (...args: readonly unknown[]) => void;
    readonly warn?: (...args: readonly unknown[]) => void;
    readonly error?: (...args: readonly unknown[]) => void;
    readonly log?: (...args: readonly unknown[]) => void;
  } | ((...args: readonly unknown[]) => void);
  readonly sleep?: (ms: number) => Promise<void> | void;
  readonly onError?: (error: unknown) => Promise<void> | void;
}

export interface WorkerInstance {
  readonly loop: WorkerLoop;
  readonly config: WorkerConfig;
  readonly loopPromise?: Promise<void>;
  stop(): Promise<WorkerStopResult>;
}

export async function startWorker(
  options?: StartWorkerOptions,
): Promise<WorkerInstance> {
  if (options === undefined || options === null || typeof options !== 'object') {
    throw new TypeError('startWorker requires an options object with fields: env, pass, signalSource, logger');
  }

  const opts = options as unknown as Record<string, unknown>;

  if (opts.env === undefined) {
    throw new TypeError('Missing required field: env');
  }

  if (opts.pass === undefined) {
    throw new TypeError('Missing required field: pass');
  }
  if (typeof opts.pass !== 'function') {
    throw new TypeError('Field pass must be a function');
  }

  if (opts.signalSource === undefined) {
    throw new TypeError('Missing required field: signalSource');
  }

  if (opts.logger === undefined) {
    throw new TypeError('Missing required field: logger');
  }

  const configResult = loadWorkerConfig(opts.env);
  if (!configResult.ok) {
    throw configResult.error;
  }
  const config = configResult.value;

  const logger = opts.logger;
  if (typeof logger === 'function') {
    logger(`[${WORKER_APP_NAME}] Starting...`);
  } else if (logger && typeof (logger as Record<string, unknown>).info === 'function') {
    ((logger as Record<string, unknown>).info as (...args: readonly unknown[]) => void)(`[${WORKER_APP_NAME}] Starting...`);
  } else if (logger && typeof (logger as Record<string, unknown>).log === 'function') {
    ((logger as Record<string, unknown>).log as (...args: readonly unknown[]) => void)(`[${WORKER_APP_NAME}] Starting...`);
  }

  const loopOptions: WorkerLoopOptions = {
    config,
    pass: opts.pass as WorkerPassFn,
    ...(typeof opts.sleep === 'function' ? { sleep: opts.sleep as (ms: number) => Promise<void> | void } : {}),
    ...(typeof opts.onError === 'function' ? { onError: opts.onError as (error: unknown) => Promise<void> | void } : {}),
  };

  const loop = new WorkerLoop(loopOptions);

  let unsubscribed = false;
  let unsubscribeSignals: (() => void) | null = null;
  let stopPromise: Promise<WorkerStopResult> | null = null;

  const stopWorker = async (): Promise<WorkerStopResult> => {
    if (stopPromise) {
      return stopPromise;
    }
    stopPromise = (async (): Promise<WorkerStopResult> => {
      try {
        const stopResult = await loop.stop();
        return stopResult;
      } finally {
        if (!unsubscribed && unsubscribeSignals) {
          unsubscribed = true;
          unsubscribeSignals();
          unsubscribeSignals = null;
        }
      }
    })();
    return stopPromise;
  };

  unsubscribeSignals = subscribeWorkerSignals(
    stopWorker,
    opts.signalSource as ProcessSignalSource,
  );

  const loopPromise = loop.start();
  void loopPromise.catch(() => {});

  const instance: WorkerInstance = Object.freeze({
    loop,
    config,
    loopPromise,
    stop: stopWorker,
  });

  return instance;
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
export {
  deliverHttpEvent,
  deliverEventToModule,
  deliverToModule,
  httpDeliveryHandler,
  createHttpDeliveryHandler,
  createModuleDeliveryHandler,
  type ModuleAddressResolver,
  type ModuleAddressResolution,
  type ModuleAddressResolutionResult,
  type HttpDeliveryOptions,
  type HttpDeliveryHandler,
  type HttpDeliveryFetch,
  type HttpDeliveryLogger,
  type HttpDeliveryLoggerFn,
  type DeliveryFailureRecord,
} from './http-delivery.js';

