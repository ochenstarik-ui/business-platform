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

export class WorkerLoop {
  public static create(options: WorkerLoopOptions): WorkerLoop {
    return new WorkerLoop(options);
  }

  constructor(_options: WorkerLoopOptions) {
    // surface
  }

  public async start(): Promise<void> {
    throw new Error('не реализовано');
  }

  public async stop(): Promise<WorkerStopResult> {
    throw new Error('не реализовано');
  }
}

export function subscribeWorkerSignals(
  _targetOrSource: WorkerSignalTarget | ProcessSignalSource,
  _maybeSource?: ProcessSignalSource | WorkerSignalTarget,
): () => void {
  throw new Error('не реализовано');
}
