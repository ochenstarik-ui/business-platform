import type { DatabaseClient, DatabasePool } from './database-pool.js';

export async function withTenantConnection<T>(
  _pool: DatabasePool,
  _tenantId: string,
  _work: (db: DatabaseClient) => Promise<T>,
): Promise<T> {
  throw new Error('не реализовано');
}
