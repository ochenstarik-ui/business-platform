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
  readonly runPass?: WorkerPassFn;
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
  private readonly runPassFn: WorkerPassFn;
  private readonly sleepFn: (ms: number) => Promise<void> | void;
  private readonly onErrorFn?: ((error: unknown) => Promise<void> | void) | undefined;

  private isStarted = false;
  private isStoppedState = false;
  private loopPromise: Promise<void> | null = null;
  private currentPassPromise: Promise<unknown> | null = null;
  private stopPromise: Promise<WorkerStopResult> | null = null;
  private wakeSleep: (() => void) | null = null;

  constructor(options: WorkerLoopOptions) {
    const cfg = options.config;
    this.pollIntervalMs = cfg?.pollIntervalMs ?? options.pollIntervalMs ?? 5000;
    this.batchSize = cfg?.batchSize ?? options.batchSize ?? 50;
    this.concurrency = cfg?.concurrency ?? options.concurrency ?? 4;
    this.shutdownGraceMs = cfg?.shutdownGraceMs ?? options.shutdownGraceMs ?? 30000;

    const passCandidate = options.runPass ?? options.pass;
    if (typeof passCandidate === 'function') {
      this.runPassFn = passCandidate;
    } else {
      this.runPassFn = () => 0;
    }

    if (typeof options.sleep === 'function') {
      this.sleepFn = options.sleep;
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
    throw new Error('не реализовано');
  }

  public wakeup(): void {
    throw new Error('не реализовано');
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
        const passExecution = Promise.resolve().then(() => this.runPassFn());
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
        await this.sleepWithWakeup(this.pollIntervalMs);
      }
    }
  }

  private async sleepWithWakeup(ms: number): Promise<void> {
    if (this.isStoppedState) {
      return;
    }

    let sleepTimerResolve: (() => void) | null = null;
    const sleepPromise = Promise.resolve(this.sleepFn(ms));
    const wakeupPromise = new Promise<void>((resolve) => {
      sleepTimerResolve = resolve;
      this.wakeSleep = resolve;
    });

    try {
      await Promise.race([sleepPromise, wakeupPromise]);
    } finally {
      if (this.wakeSleep === sleepTimerResolve) {
        this.wakeSleep = null;
      }
    }
  }

  public async stop(): Promise<WorkerStopResult> {
    if (this.stopPromise) {
      return this.stopPromise;
    }

    this.isStoppedState = true;
    if (this.wakeSleep) {
      this.wakeSleep();
    }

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

      const timeoutPromise = Promise.resolve(this.sleepFn(this.shutdownGraceMs));

      await Promise.race([passCompletion, timeoutPromise]);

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
  targetOrSource: WorkerSignalTarget | ProcessSignalSource,
  maybeSource?: ProcessSignalSource | WorkerSignalTarget,
): () => void {
  let target: { stop: () => Promise<unknown> | unknown } | (() => Promise<unknown> | unknown) | undefined;
  let source: ProcessSignalSource | undefined;

  const isSignalEmitter = (val: unknown): val is ProcessSignalSource => {
    if (val === null || typeof val !== 'object') {
      return false;
    }
    const candidate = val as Record<string, unknown>;
    return typeof candidate['on'] === 'function' || typeof candidate['addListener'] === 'function';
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

  if (isTarget(targetOrSource)) {
    target = targetOrSource;
    if (isSignalEmitter(maybeSource)) {
      source = maybeSource;
    }
  } else if (isSignalEmitter(targetOrSource)) {
    source = targetOrSource;
    if (isTarget(maybeSource)) {
      target = maybeSource;
    }
  }

  const actualSource = source ?? (process as unknown as ProcessSignalSource);
  const stopListener = (): void => {
    if (typeof target === 'function') {
      void target();
    } else if (target && typeof target.stop === 'function') {
      void target.stop();
    }
  };

  const signals = ['SIGTERM', 'SIGINT'] as const;

  for (const signal of signals) {
    if (typeof actualSource.on === 'function') {
      actualSource.on(signal, stopListener);
    }
    if (
      typeof actualSource.addListener === 'function' &&
      actualSource.addListener !== actualSource.on
    ) {
      actualSource.addListener(signal, stopListener);
    }
  }

  let unsubscribed = false;

  return (): void => {
    if (unsubscribed) {
      return;
    }
    unsubscribed = true;

    for (const signal of signals) {
      if (typeof actualSource.off === 'function') {
        actualSource.off(signal, stopListener);
      }
      if (
        typeof actualSource.removeListener === 'function' &&
        actualSource.removeListener !== actualSource.off
      ) {
        actualSource.removeListener(signal, stopListener);
      }
    }
  };
}
