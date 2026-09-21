import type { DatabasePool } from '@krona/db';
import type { HttpDeliveryFetch } from './http-delivery.js';
import type {
  WorkerInstance,
  WorkerLogger,
} from './start-worker.js';
import type { ProcessSignalSource } from './worker-loop.js';

export const DATABASE_URL_ENV = 'DATABASE_URL';

/** Всё, что работнику нужно от процесса, — передаётся снаружи, сам он к процессу не обращается. */
export interface WorkerRuntime {
  readonly env: unknown;
  readonly signalSource: ProcessSignalSource;
  readonly logger: WorkerLogger;
  /** чем поднять соединение с базой; по умолчанию — драйвер из runtime-набора апи */
  readonly createPool?: (databaseUrl: string) => DatabasePool;
  /** кого обслуживать; по умолчанию перечень спрашивается у базы на каждом проходе */
  readonly listTenantIds?: () => Promise<readonly string[]>;
  readonly fetch?: HttpDeliveryFetch;
  readonly deliveryTimeoutMs?: number;
}

export interface RunningWorker extends WorkerInstance {
  /** завершается, когда цикл остановлен и соединение с базой закрыто */
  readonly done: Promise<void>;
}

export async function runWorker(_runtime: WorkerRuntime): Promise<RunningWorker> {
  throw new Error('не реализовано');
}

