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

export type WorkerLogLevel = 'info' | 'warn' | 'error';

export type WorkerLogger =
  | {
      readonly info?: (...args: readonly unknown[]) => void;
      readonly warn?: (...args: readonly unknown[]) => void;
      readonly error?: (...args: readonly unknown[]) => void;
      readonly log?: (...args: readonly unknown[]) => void;
    }
  | ((...args: readonly unknown[]) => void);

/**
 * Пишет запись в журнал тем способом, который у журнала есть:
 * функция — вызывается напрямую, объект — по уровню, иначе через `log`.
 */
export function writeWorkerLog(
  logger: WorkerLogger | undefined,
  level: WorkerLogLevel,
  ...args: readonly unknown[]
): void {
  if (logger === undefined || logger === null) {
    return;
  }
  if (typeof logger === 'function') {
    logger(...args);
    return;
  }
  const byLevel = logger[level];
  if (typeof byLevel === 'function') {
    byLevel(...args);
    return;
  }
  if (typeof logger.log === 'function') {
    logger.log(...args);
    return;
  }
  if (typeof logger.info === 'function') {
    logger.info(...args);
  }
}

export interface StartWorkerOptions {
  readonly env: unknown;
  readonly pass: WorkerPassFn;
  readonly signalSource: ProcessSignalSource;
  readonly logger: WorkerLogger;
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

  const logger = opts.logger as WorkerLogger;
  writeWorkerLog(logger, 'info', `[${WORKER_APP_NAME}] Starting...`);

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
