import type { WorkerConfig } from './worker-config.js';

export type WorkerPassResult =
  | number
  | { readonly claimedCount: number; readonly [key: string]: unknown }
  | { readonly claimed?: number; readonly [key: string]: unknown }
  | { readonly count?: number; readonly [key: string]: unknown }
  | { readonly ok: boolean; readonly value?: unknown; readonly error?: unknown; readonly [key: string]: unknown }
  | { readonly success: boolean; readonly error?: unknown; readonly [key: string]: unknown };

export type WorkerPassFn = () => Promise<WorkerPassResult> | WorkerPassResult;

export interface WorkerLoopOptions {
  readonly config?: WorkerConfig;
  readonly pollIntervalMs?: number;
  readonly batchSize?: number;
  readonly concurrency?: number;
  readonly shutdownGraceMs?: number;
  readonly pass?: WorkerPassFn;
  readonly sleep?: (ms: number) => Promise<void> | void;
  readonly onError?: (error: unknown) => Promise<void> | void;
}

export type WorkerStopStatus = 'completed' | 'timeout';

export interface WorkerStopResult {
  readonly status: WorkerStopStatus;
  readonly outcome: WorkerStopStatus;
  readonly ok: boolean;
  readonly success: boolean;
  readonly completed: boolean;
  readonly timedOut: boolean;
  readonly timeout: boolean;
}

export interface ProcessSignalSource {
  on?(event: string, listener: (...args: readonly unknown[]) => void): unknown;
  addListener?(event: string, listener: (...args: readonly unknown[]) => void): unknown;
  off?(event: string, listener: (...args: readonly unknown[]) => void): unknown;
  removeListener?(event: string, listener: (...args: readonly unknown[]) => void): unknown;
}

export type WorkerSignalTarget =
  | WorkerLoop
  | (() => Promise<unknown> | unknown)
  | { stop: () => Promise<unknown> | unknown };

const STOP_RESULT_COMPLETED: WorkerStopResult = Object.freeze({
  status: 'completed',
  outcome: 'completed',
  ok: true,
  success: true,
  completed: true,
  timedOut: false,
  timeout: false,
  toString() {
    return 'completed';
  },
});

const STOP_RESULT_TIMEOUT: WorkerStopResult = Object.freeze({
  status: 'timeout',
  outcome: 'timeout',
  ok: false,
  success: false,
  completed: false,
  timedOut: true,
  timeout: true,
  toString() {
    return 'timeout';
  },
});

function isPassFailure(result: unknown): boolean {
  if (result === null || typeof result !== 'object') {
    return false;
  }
  const obj = result as Record<string, unknown>;
  if ('ok' in obj && obj.ok === false) {
    return true;
  }
  if ('success' in obj && obj.success === false) {
    return true;
  }
  return false;
}

function extractPassError(result: unknown): unknown {
  if (result !== null && typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    if ('error' in obj && obj.error !== undefined) {
      return obj.error;
    }
  }
  return result;
}

function extractClaimedCount(result: unknown): number {
  if (typeof result === 'number') {
    return Number.isFinite(result) ? result : 0;
  }
  if (result !== null && typeof result === 'object') {
    const obj = result as Record<string, unknown>;
    if ('ok' in obj && obj.ok === true && 'value' in obj) {
      return extractClaimedCount(obj.value);
    }
    if ('claimedCount' in obj && typeof obj.claimedCount === 'number') {
      return Number.isFinite(obj.claimedCount) ? obj.claimedCount : 0;
    }
    if ('claimed' in obj && typeof obj.claimed === 'number') {
      return Number.isFinite(obj.claimed) ? obj.claimed : 0;
    }
    if ('count' in obj && typeof obj.count === 'number') {
      return Number.isFinite(obj.count) ? obj.count : 0;
    }
  }
  return 0;
}

export class WorkerLoop {
  public static create(options: WorkerLoopOptions): WorkerLoop {
    return new WorkerLoop(options);
  }

  private readonly pollIntervalMs: number;
  private readonly batchSize: number;
  private readonly concurrency: number;
  private readonly shutdownGraceMs: number;
  private readonly passFn: WorkerPassFn;
  private readonly sleepFn: (ms: number) => Promise<void> | void;
  private readonly isCustomSleep: boolean;
  private readonly onErrorFn?: ((error: unknown) => Promise<void> | void) | undefined;

  private isStarted = false;
  private isStoppedState = false;
  private loopPromise: Promise<void> | null = null;
  private currentPassPromise: Promise<unknown> | null = null;
  private stopPromise: Promise<WorkerStopResult> | null = null;
  private wakeSleep: (() => void) | null = null;

  constructor(options: WorkerLoopOptions) {
    if (!options || typeof options !== 'object') {
      throw new TypeError('WorkerLoop options must be provided');
    }
    if (typeof options.pass !== 'function') {
      throw new TypeError('WorkerLoop requires a pass function');
    }
    this.passFn = options.pass;

    const cfg = options.config;
    this.pollIntervalMs = cfg?.pollIntervalMs ?? options.pollIntervalMs ?? 5000;
    this.batchSize = cfg?.batchSize ?? options.batchSize ?? 50;
    this.concurrency = cfg?.concurrency ?? options.concurrency ?? 4;
    this.shutdownGraceMs = cfg?.shutdownGraceMs ?? options.shutdownGraceMs ?? 30000;

    this.isCustomSleep = typeof options.sleep === 'function';
    if (this.isCustomSleep) {
      this.sleepFn = options.sleep!;
    } else {
      this.sleepFn = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    }

    this.onErrorFn = typeof options.onError === 'function' ? options.onError : undefined;
  }

  public get stopped(): boolean {
    return this.isStoppedState;
  }

  public get running(): boolean {
    return this.isStarted && !this.isStoppedState;
  }

  public wake(): void {
    if (this.wakeSleep) {
      const wake = this.wakeSleep;
      this.wakeSleep = null;
      wake();
    }
  }

  public async start(): Promise<void> {
    if (this.isStarted && !this.isStoppedState) {
      return this.loopPromise ?? Promise.resolve();
    }

    if (this.loopPromise) {
      await this.loopPromise;
    }

    if (this.isStarted && !this.isStoppedState) {
      return this.loopPromise ?? Promise.resolve();
    }

    this.isStarted = true;
    this.isStoppedState = false;
    this.stopPromise = null;

    this.loopPromise = this.runLoop();
    return this.loopPromise;
  }

  private async runLoop(): Promise<void> {
    while (!this.isStoppedState) {
      if (this.isStoppedState) {
        break;
      }

      let claimedCount = 0;
      let passFailed = false;

      try {
        const passExecution = Promise.resolve().then(() => this.passFn());
        this.currentPassPromise = passExecution;
        const result = await passExecution;

        if (isPassFailure(result)) {
          passFailed = true;
          const error = extractPassError(result);
          if (this.onErrorFn) {
            try {
              await this.onErrorFn(error);
            } catch {
              // error handler failure must not crash the loop
            }
          }
        } else {
          claimedCount = extractClaimedCount(result);
        }
      } catch (err) {
        passFailed = true;
        if (this.onErrorFn) {
          try {
            await this.onErrorFn(err);
          } catch {
            // error handler failure must not crash the loop
          }
        }
      } finally {
        this.currentPassPromise = null;
      }

      if (this.isStoppedState) {
        break;
      }

      const needsPause = passFailed || claimedCount < this.batchSize;
      if (needsPause) {
        await this.sleepWithWake(this.pollIntervalMs);
      }
    }
  }

  private async sleepWithWake(ms: number): Promise<void> {
    if (this.isStoppedState) {
      return;
    }

    let defaultTimer: ReturnType<typeof setTimeout> | null = null;
    let wakeResolve: (() => void) | null = null;

    const sleepPromise = this.isCustomSleep
      ? Promise.resolve(this.sleepFn(ms))
      : new Promise<void>((resolve) => {
          defaultTimer = setTimeout(() => {
            defaultTimer = null;
            resolve();
          }, ms);
        });

    const wakePromise = new Promise<void>((resolve) => {
      wakeResolve = resolve;
      this.wakeSleep = () => {
        if (defaultTimer !== null) {
          clearTimeout(defaultTimer);
          defaultTimer = null;
        }
        resolve();
      };
    });

    try {
      await Promise.race([sleepPromise, wakePromise]);
    } finally {
      if (defaultTimer !== null) {
        clearTimeout(defaultTimer);
        defaultTimer = null;
      }
      if (this.wakeSleep === wakeResolve || this.wakeSleep !== null) {
        this.wakeSleep = null;
      }
    }
  }

  public async stop(): Promise<WorkerStopResult> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.isStoppedState = true;
    this.wake();

    this.stopPromise = (async (): Promise<WorkerStopResult> => {
      const activePass = this.currentPassPromise;
      if (!activePass) {
        return STOP_RESULT_COMPLETED;
      }

      let passFinished = false;
      const passCompletion = activePass.then(
        () => {
          passFinished = true;
        },
        () => {
          passFinished = true;
        },
      );

      let defaultTimer: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = this.isCustomSleep
        ? Promise.resolve(this.sleepFn(this.shutdownGraceMs))
        : new Promise<void>((resolve) => {
            defaultTimer = setTimeout(() => {
              defaultTimer = null;
              resolve();
            }, this.shutdownGraceMs);
          });

      try {
        await Promise.race([passCompletion, timeoutPromise]);
      } finally {
        if (defaultTimer !== null) {
          clearTimeout(defaultTimer);
          defaultTimer = null;
        }
      }

      // Allow microtask to settle if pass finished simultaneously
      await Promise.resolve();

      if (passFinished) {
        return STOP_RESULT_COMPLETED;
      }
      return STOP_RESULT_TIMEOUT;
    })();

    return this.stopPromise;
  }
}

export function subscribeWorkerSignals(
  targetOrSignalSource: WorkerSignalTarget | ProcessSignalSource,
  maybeSignalSource?: ProcessSignalSource | WorkerSignalTarget,
): () => void {
  let target: { stop: () => Promise<unknown> | unknown } | (() => Promise<unknown> | unknown) | undefined;
  let signalSource: ProcessSignalSource | undefined;

  const isSignalEmitter = (val: unknown): val is ProcessSignalSource => {
    if (val === null || typeof val !== 'object') {
      return false;
    }
    const candidate = val as Record<string, unknown>;
    return (
      typeof candidate['on'] === 'function' ||
      typeof candidate['addListener'] === 'function' ||
      typeof candidate['off'] === 'function' ||
      typeof candidate['removeListener'] === 'function'
    );
  };

  const isTarget = (val: unknown): val is WorkerSignalTarget => {
    if (typeof val === 'function') {
      return true;
    }
    if (val !== null && typeof val === 'object') {
      const candidate = val as Record<string, unknown>;
      return typeof candidate['stop'] === 'function';
    }
    return false;
  };

  if (isTarget(targetOrSignalSource)) {
    target = targetOrSignalSource;
    if (isSignalEmitter(maybeSignalSource)) {
      signalSource = maybeSignalSource;
    }
  } else if (isSignalEmitter(targetOrSignalSource)) {
    signalSource = targetOrSignalSource;
    if (isTarget(maybeSignalSource)) {
      target = maybeSignalSource;
    }
  }

  if (!signalSource) {
    throw new TypeError('Missing required field: signalSource');
  }
  if (!target) {
    throw new TypeError('Missing required target');
  }

  const stopListener = (): void => {
    if (typeof target === 'function') {
      void target();
    } else if (target && typeof target.stop === 'function') {
      void target.stop();
    }
  };

  const WORKER_SIGNALS = ['SIGTERM', 'SIGINT'] as const;

  for (const sig of WORKER_SIGNALS) {
    if (typeof signalSource.on === 'function') {
      signalSource.on(sig, stopListener);
    } else if (typeof signalSource.addListener === 'function') {
      signalSource.addListener(sig, stopListener);
    }
  }

  let unsubscribed = false;

  return (): void => {
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;

    for (const sig of WORKER_SIGNALS) {
      if (typeof signalSource.off === 'function') {
        signalSource.off(sig, stopListener);
      } else if (typeof signalSource.removeListener === 'function') {
        signalSource.removeListener(sig, stopListener);
      }
    }
  };
}
