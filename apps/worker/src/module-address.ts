import { buildInstalledModuleSelect } from '@krona/db';
import type { WorkerDbConnection, WorkerQueryResult } from './database-pool.js';
import type { ModuleAddress, ModuleAddressResolver } from './http-delivery.js';

interface InstalledModuleRow extends Record<string, unknown> {
  readonly service_url?: unknown;
  readonly state?: unknown;
}

function rowsFrom<Row extends Record<string, unknown>>(res: WorkerQueryResult<Row>): readonly Row[] {
  if (Array.isArray(res)) {
    return res as readonly Row[];
  }
  if (res && typeof res === 'object' && 'rows' in res && Array.isArray(res.rows)) {
    return res.rows;
  }
  return [];
}

/**
 * Адрес модуля берётся из таблицы установленных модулей арендатора —
 * из той же записи, по которой апи пересылает запросы кабинета
 * (`ModulesService.resolveServiceUrl`).
 *
 * - записи нет — модуль не установлен (доставка отказывает окончательно);
 * - запись есть, но состояние не `enabled` — модуль выключен (событие подождёт);
 * - `enabled` с непустым `service_url` — адрес службы.
 *
 * Соединение должно быть уже привязано к арендатору (`withTenantConnection`).
 */
export function createInstalledModuleResolver(
  db: WorkerDbConnection,
  tenantId: string,
): ModuleAddressResolver {
  return async (moduleId: string): Promise<ModuleAddress> => {
    const selectRes = buildInstalledModuleSelect({
      tenant_id: tenantId,
      module_id: moduleId,
      columns: ['service_url', 'state'],
      limit: 1,
    });
    if (!selectRes.ok) {
      return Object.freeze({ state: 'not_installed' });
    }

    const rows = rowsFrom<InstalledModuleRow>(
      await db.query<InstalledModuleRow>(selectRes.value.sql, selectRes.value.values),
    );
    const row = rows[0];
    if (row === undefined) {
      return Object.freeze({ state: 'not_installed' });
    }

    const address = typeof row.service_url === 'string' ? row.service_url.trim() : '';
    if (row.state === 'enabled' && address.length > 0) {
      return Object.freeze({ state: 'enabled', address });
    }
    return Object.freeze({ state: 'disabled' });
  };
}
