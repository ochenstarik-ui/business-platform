import { connect } from 'node:net';

import type { DatabasePool } from './database-pool.js';

export type DependencyStatus = Readonly<{ postgres: boolean; redis: boolean }>;

export type ReadinessCheckerOptions = Readonly<{
  pool: Pick<DatabasePool, 'query'>;
  redisHost: string;
  redisPort: number;
  cacheTtlMs?: number;
  now?: () => number;
  redisCheck?: (host: string, port: number) => Promise<boolean>;
}>;

async function checkPostgres(pool: Pick<DatabasePool, 'query'>): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

async function checkRedis(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    let settled = false;
    const finish = (ready: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ready);
    };
    socket.setTimeout(2_000);
    socket.once('connect', () => socket.write('*1\r\n$4\r\nPING\r\n'));
    socket.once('data', (chunk) => finish(chunk.toString('utf8').startsWith('+PONG')));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

export function createReadinessChecker(
  options: ReadinessCheckerOptions,
): () => Promise<DependencyStatus> {
  const cacheTtlMs = options.cacheTtlMs ?? 1_500;
  const now = options.now ?? Date.now;
  const redisCheck = options.redisCheck ?? checkRedis;
  let cachedUntil = 0;
  let cached: Promise<DependencyStatus> | undefined;

  return async (): Promise<DependencyStatus> => {
    const timestamp = now();
    if (cached !== undefined && timestamp < cachedUntil) return cached;
    cachedUntil = timestamp + cacheTtlMs;
    cached = Promise.all([
      checkPostgres(options.pool),
      redisCheck(options.redisHost, options.redisPort),
    ]).then(([postgres, redis]) => ({ postgres, redis }));
    return cached;
  };
}
