import { isUlid } from '@krona/core';
import type { DatabasePool } from '@krona/db';
import { parseQueryRows } from './db-rows.js';

/** Имя средства базы, которое отвечает, какие арендаторы есть у установки. */
export const TENANT_LIST_FUNCTION = 'worker_tenant_ids';

/**
 * Кого обслуживает работник — спрашивается у базы, а не задаётся списком снаружи.
 *
 * Таблица арендаторов закрыта построчной изоляцией, поэтому перечень отдаёт средство базы,
 * заведённое переводом `202609190030`: оно возвращает только опознаватели и доступно роли
 * приложения. Организация, заведённая в кабинете минуту назад, попадает в обслуживание сама,
 * без перезапуска работника и без правки окружения.
 */
export function createTenantLister(pool: DatabasePool): () => Promise<readonly string[]> {
  return async () => {
    const db = await pool.connect();
    try {
      const result = await db.query<{ tenant_id: string }>(
        `SELECT tenant_id FROM ${TENANT_LIST_FUNCTION}()`,
      );
      const rowsRes = parseQueryRows<{ tenant_id: string }>(result);
      if (!rowsRes.ok) {
        throw rowsRes.error;
      }
      return Object.freeze(
        rowsRes.value
          .map((row) => row.tenant_id)
          .filter((id): id is string => typeof id === 'string' && isUlid(id)),
      );
    } finally {
      db.release();
    }
  };
}
