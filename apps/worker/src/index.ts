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

function extractExtraOptions(startOpts: StartWorkerOptions): Partial<WorkerLoopOptions> {
  return {
    ...(startOpts.sleep !== undefined ? { sleep: startOpts.sleep } : {}),
    ...(startOpts.onError !== undefined ? { onError: startOpts.onError } : {}),
  };
}

function parseStartWorkerArgs(
  optionsOrEnv?: StartWorkerOptions | unknown,
  maybePass?: WorkerPassFn,
  maybeSignalSource?: ProcessSignalSource,
  maybeLogger?: StartWorkerOptions['logger'],
): {
  env: unknown;
  pass: WorkerPassFn | undefined;
  signalSource: ProcessSignalSource | undefined;
  logger: StartWorkerOptions['logger'] | undefined;
  extraOptions: Partial<WorkerLoopOptions>;
} {
  if (typeof optionsOrEnv === 'function') {
    return {
      env: process.env,
      pass: optionsOrEnv as WorkerPassFn,
      signalSource: maybeSignalSource ?? (maybePass as unknown as ProcessSignalSource),
      logger: maybeLogger,
      extraOptions: {},
    };
  }

  if (typeof maybePass === 'function') {
    return {
      env: optionsOrEnv,
      pass: maybePass,
      signalSource: maybeSignalSource,
      logger: maybeLogger,
      extraOptions: {},
    };
  }

  if (optionsOrEnv !== null && typeof optionsOrEnv === 'object') {
    const opts = optionsOrEnv as Record<string, unknown>;
    const hasOptionsKeys =
      'pass' in opts ||
      'runPass' in opts ||
      'signalSource' in opts ||
      'signals' in opts ||
      'source' in opts ||
      'logger' in opts ||
      'log' in opts ||
      'sleep' in opts ||
      'onError' in opts;

    if (hasOptionsKeys) {
      const startOpts = optionsOrEnv as StartWorkerOptions;
      return {
        env: 'env' in startOpts ? startOpts.env : process.env,
        pass: startOpts.pass ?? startOpts.runPass,
        signalSource: startOpts.signalSource ?? startOpts.signals ?? startOpts.source,
        logger: startOpts.logger ?? startOpts.log,
        extraOptions: extractExtraOptions(startOpts),
      };
    }

    if ('env' in opts) {
      const startOpts = optionsOrEnv as StartWorkerOptions;
      return {
        env: startOpts.env,
        pass: startOpts.pass ?? startOpts.runPass,
        signalSource: startOpts.signalSource ?? startOpts.signals ?? startOpts.source,
        logger: startOpts.logger ?? startOpts.log,
        extraOptions: extractExtraOptions(startOpts),
      };
    }

    return {
      env: optionsOrEnv,
      pass: undefined,
      signalSource: maybeSignalSource,
      logger: maybeLogger,
      extraOptions: {},
    };
  }

  return {
    env: optionsOrEnv !== undefined ? optionsOrEnv : process.env,
    pass: maybePass,
    signalSource: maybeSignalSource,
    logger: maybeLogger,
    extraOptions: {},
  };
}

export async function startWorker(
  optionsOrEnv?: StartWorkerOptions | unknown,
  maybePass?: WorkerPassFn,
  maybeSignalSource?: ProcessSignalSource,
  maybeLogger?: StartWorkerOptions['logger'],
): Promise<WorkerInstance> {
  const { env, pass, signalSource, logger, extraOptions } = parseStartWorkerArgs(
    optionsOrEnv,
    maybePass,
    maybeSignalSource,
    maybeLogger,
  );

  const configResult = loadWorkerConfig(env);
  if (!configResult.ok) {
    throw configResult.error;
  }
  const config = configResult.value;

  if (logger) {
    const logFn =
      typeof logger === 'function'
        ? logger
        : typeof logger.info === 'function'
          ? logger.info.bind(logger)
          : typeof logger.log === 'function'
            ? logger.log.bind(logger)
            : undefined;
    if (logFn) {
      logFn(`[${WORKER_APP_NAME}] Starting...`);
    }
  }

  const loopOptions: WorkerLoopOptions = {
    config,
    ...extraOptions,
    ...(pass !== undefined ? { pass } : {}),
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
    signalSource,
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

