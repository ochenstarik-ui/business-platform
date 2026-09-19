import { type Result, type Ulid, ValidationError, err, isUlid, ok } from '@krona/core';
import { parseDuration } from './parse-duration.js';

export const WORKER_TENANTS_ENV = 'KRONA_WORKER_TENANTS';

/**
 * Арендаторы, которых обслуживает работник: перечень ULID через запятую.
 *
 * Таблицы очередей закрыты построчной изоляцией, и роль приложения не может
 * перечислить арендаторов сама — перечень приходит из окружения.
 * Пустой перечень — отказ: работнику без арендаторов нечего делать.
 */
export function loadWorkerTenants(env: unknown): Result<readonly Ulid[], ValidationError> {
  if (typeof env !== 'object' || env === null || Array.isArray(env)) {
    return err(new ValidationError({ field: 'env', reason: 'invalid_type' }));
  }
  const raw = (env as Record<string, unknown>)[WORKER_TENANTS_ENV];
  if (raw === undefined || raw === '') {
    return err(new ValidationError({ field: WORKER_TENANTS_ENV, reason: 'required' }));
  }
  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: WORKER_TENANTS_ENV, reason: 'invalid_type' }));
  }

  const tenants: Ulid[] = [];
  for (const part of raw.split(',')) {
    const candidate = part.trim();
    if (candidate === '') {
      continue;
    }
    if (!isUlid(candidate)) {
      return err(new ValidationError({ field: WORKER_TENANTS_ENV, reason: 'invalid_ulid' }));
    }
    if (!tenants.includes(candidate)) {
      tenants.push(candidate);
    }
  }
  if (tenants.length === 0) {
    return err(new ValidationError({ field: WORKER_TENANTS_ENV, reason: 'required' }));
  }
  return ok(Object.freeze(tenants));
}

export interface WorkerConfig {
  readonly pollIntervalMs: number;   // как часто опрашивать очередь
  readonly batchSize: number;        // сколько записей брать за раз
  readonly concurrency: number;      // сколько обрабатывать параллельно
  readonly shutdownGraceMs: number;  // сколько ждать при остановке
}

const DEFAULT_POLL_INTERVAL = '5s';
const DEFAULT_SHUTDOWN_GRACE = '30s';
const DEFAULT_BATCH_SIZE = '50';
const DEFAULT_CONCURRENCY = '4';

const MIN_POLL_INTERVAL_MS = 100;
const MAX_POLL_INTERVAL_MS = 3_600_000;

const MIN_SHUTDOWN_GRACE_MS = 0;
const MAX_SHUTDOWN_GRACE_MS = 600_000;

const MIN_BATCH_SIZE = 1n;
const MAX_BATCH_SIZE = 10_000n;

const MIN_CONCURRENCY = 1n;
const MAX_CONCURRENCY = 256n;

const POSITIVE_INTEGER_REGEX = /^[1-9]\d*$/;

export function loadWorkerConfig(env: unknown): Result<WorkerConfig, ValidationError> {
  if (typeof env !== 'object' || env === null || Array.isArray(env)) {
    return err(new ValidationError({ field: 'env', reason: 'invalid_type' }));
  }

  const envObj = env as Record<string, unknown>;

  // 1. KRONA_WORKER_POLL_INTERVAL
  let rawPoll: unknown;
  if (!Object.prototype.hasOwnProperty.call(envObj, 'KRONA_WORKER_POLL_INTERVAL')) {
    rawPoll = DEFAULT_POLL_INTERVAL;
  } else {
    rawPoll = envObj['KRONA_WORKER_POLL_INTERVAL'];
    if (rawPoll === '') {
      rawPoll = DEFAULT_POLL_INTERVAL;
    }
  }

  if (typeof rawPoll !== 'string') {
    return err(new ValidationError({ field: 'KRONA_WORKER_POLL_INTERVAL', reason: 'invalid_type' }));
  }

  const pollDurationRes = parseDuration(rawPoll);
  if (!pollDurationRes.ok) {
    return pollDurationRes;
  }
  const pollIntervalMs = pollDurationRes.value;
  if (pollIntervalMs < MIN_POLL_INTERVAL_MS || pollIntervalMs > MAX_POLL_INTERVAL_MS) {
    return err(new ValidationError({ field: 'KRONA_WORKER_POLL_INTERVAL', reason: 'out_of_range' }));
  }

  // 2. KRONA_WORKER_SHUTDOWN_GRACE
  let rawGrace: unknown;
  if (!Object.prototype.hasOwnProperty.call(envObj, 'KRONA_WORKER_SHUTDOWN_GRACE')) {
    rawGrace = DEFAULT_SHUTDOWN_GRACE;
  } else {
    rawGrace = envObj['KRONA_WORKER_SHUTDOWN_GRACE'];
    if (rawGrace === '') {
      rawGrace = DEFAULT_SHUTDOWN_GRACE;
    }
  }

  if (typeof rawGrace !== 'string') {
    return err(new ValidationError({ field: 'KRONA_WORKER_SHUTDOWN_GRACE', reason: 'invalid_type' }));
  }

  const graceDurationRes = parseDuration(rawGrace);
  if (!graceDurationRes.ok) {
    return graceDurationRes;
  }
  const shutdownGraceMs = graceDurationRes.value;
  if (shutdownGraceMs < MIN_SHUTDOWN_GRACE_MS || shutdownGraceMs > MAX_SHUTDOWN_GRACE_MS) {
    return err(new ValidationError({ field: 'KRONA_WORKER_SHUTDOWN_GRACE', reason: 'out_of_range' }));
  }

  // 3. KRONA_WORKER_BATCH_SIZE
  let rawBatch: unknown;
  if (!Object.prototype.hasOwnProperty.call(envObj, 'KRONA_WORKER_BATCH_SIZE')) {
    rawBatch = DEFAULT_BATCH_SIZE;
  } else {
    rawBatch = envObj['KRONA_WORKER_BATCH_SIZE'];
    if (rawBatch === '') {
      rawBatch = DEFAULT_BATCH_SIZE;
    }
  }

  if (typeof rawBatch !== 'string' || !POSITIVE_INTEGER_REGEX.test(rawBatch)) {
    return err(new ValidationError({ field: 'KRONA_WORKER_BATCH_SIZE', reason: 'invalid_value' }));
  }

  const batchBig = BigInt(rawBatch);
  if (batchBig < MIN_BATCH_SIZE || batchBig > MAX_BATCH_SIZE) {
    return err(new ValidationError({ field: 'KRONA_WORKER_BATCH_SIZE', reason: 'out_of_range' }));
  }
  const batchSize = Number(batchBig);

  // 4. KRONA_WORKER_CONCURRENCY
  let rawConcurrency: unknown;
  if (!Object.prototype.hasOwnProperty.call(envObj, 'KRONA_WORKER_CONCURRENCY')) {
    rawConcurrency = DEFAULT_CONCURRENCY;
  } else {
    rawConcurrency = envObj['KRONA_WORKER_CONCURRENCY'];
    if (rawConcurrency === '') {
      rawConcurrency = DEFAULT_CONCURRENCY;
    }
  }

  if (typeof rawConcurrency !== 'string' || !POSITIVE_INTEGER_REGEX.test(rawConcurrency)) {
    return err(new ValidationError({ field: 'KRONA_WORKER_CONCURRENCY', reason: 'invalid_value' }));
  }

  const concurrencyBig = BigInt(rawConcurrency);
  if (concurrencyBig < MIN_CONCURRENCY || concurrencyBig > MAX_CONCURRENCY) {
    return err(new ValidationError({ field: 'KRONA_WORKER_CONCURRENCY', reason: 'out_of_range' }));
  }
  const concurrency = Number(concurrencyBig);

  // 5. Invariant: concurrency cannot exceed batchSize
  if (concurrency > batchSize) {
    return err(new ValidationError({ field: 'KRONA_WORKER_CONCURRENCY', reason: 'out_of_range' }));
  }

  return ok(
    Object.freeze({
      pollIntervalMs,
      batchSize,
      concurrency,
      shutdownGraceMs,
    }),
  );
}
