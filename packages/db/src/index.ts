import type { RequestContext } from '@business-platform/core';

/**
 * Модуль базы данных: контекст подключения, транзакции, RLS и миграции.
 * Согласно PILOT-1-CODEBASE-LAYOUT.md §5.
 */
export interface DatabaseSession {
  setTenantContext(ctx: RequestContext): Promise<void>;
  query<TRow = unknown>(sql: string, params?: readonly unknown[]): Promise<readonly TRow[]>;
}
