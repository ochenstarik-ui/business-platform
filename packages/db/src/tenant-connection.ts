import { assertUlid } from '@krona/core';
import type { DatabaseClient, DatabasePool } from './database-pool.js';

export interface TenantConnectionOptions {
  readonly sessionVariables?: Readonly<Record<string, unknown>>;
}

/**
 * Выполняет работу в сделке арендатора на выделенном соединении.
 *
 * Таблицы закрыты построчной изоляцией: без `app.tenant_id`
 * запросы ничего не видят. Соединение отдаётся обратно чистым;
 * если откат не удался, соединение уничтожается, чтобы не
 * отравить пул грязным состоянием.
 */
export async function withTenantConnection<T>(
  pool: DatabasePool,
  tenantId: string,
  work: (db: DatabaseClient) => Promise<T>,
  options?: TenantConnectionOptions,
): Promise<T> {
  assertUlid(tenantId);
  const db = await pool.connect();
  let destroy = false;
  try {
    await db.query('BEGIN');
    const varEntries = options?.sessionVariables ? Object.entries(options.sessionVariables) : [];
    if (varEntries.length === 0) {
      await db.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    } else {
      const parts = ["set_config('app.tenant_id', $1, true)"];
      const params: unknown[] = [tenantId];
      let idx = 2;
      for (const [k, v] of varEntries) {
        parts.push(`set_config('${k}', $${idx}, true)`);
        params.push(v);
        idx += 1;
      }
      await db.query(`SELECT ${parts.join(', ')}`, params);
    }
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await db.query('ROLLBACK');
    } catch {
      destroy = true;
    }
    throw error;
  } finally {
    db.release(destroy);
  }
}
