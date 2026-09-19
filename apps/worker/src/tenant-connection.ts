import { ValidationError, isUlid } from '@krona/core';
import type { WorkerDbConnection, WorkerDbPool } from './database-pool.js';

/**
 * Одно соединение, одна сделка, один арендатор.
 *
 * Таблицы очередей закрыты построчной изоляцией: без `app.tenant_id`
 * роль приложения не видит ни одной строки. Арендатор ставится локально
 * для сделки — как в `ApplicationTransaction` апи, — поэтому по выходу
 * (COMMIT или ROLLBACK) соединение возвращается в пул чистым.
 * Если откат не удался, соединение уничтожается, а не возвращается.
 */
export async function withTenantConnection<T>(
  pool: WorkerDbPool,
  tenantId: string,
  work: (db: WorkerDbConnection) => Promise<T>,
): Promise<T> {
  if (typeof tenantId !== 'string' || !isUlid(tenantId)) {
    throw new ValidationError({ field: 'tenantId', reason: 'invalid_ulid' });
  }
  if (!pool || typeof pool.connect !== 'function') {
    throw new ValidationError({ field: 'pool', reason: 'invalid_type' });
  }

  const db = await pool.connect();
  let destroy = false;
  try {
    await db.query('BEGIN');
    await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error: unknown) {
    try {
      await db.query('ROLLBACK');
    } catch {
      destroy = true;
    }
    throw error;
  } finally {
    if (destroy) {
      db.release(true);
    } else {
      db.release();
    }
  }
}
