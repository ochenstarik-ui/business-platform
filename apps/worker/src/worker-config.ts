import { type Result, ValidationError } from '@krona/core';

export interface WorkerConfig {
  readonly pollIntervalMs: number;   // как часто опрашивать очередь
  readonly batchSize: number;        // сколько записей брать за раз
  readonly concurrency: number;      // сколько обрабатывать параллельно
  readonly shutdownGraceMs: number;  // сколько ждать при остановке
}

export function loadWorkerConfig(env: unknown): Result<WorkerConfig, ValidationError> {
  void env;
  throw new Error('не реализовано');
}
