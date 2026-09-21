import type { SqlClient, SqlPool } from './transaction.js';

export type LoginPrincipalRow = Readonly<{
  user_id: string;
  tenant_id: string;
  email: string;
  password_hash: string | null;
  locale: string;
  roles: readonly string[];
  permissions: readonly string[];
}>;

export type TenantLoginPrincipalCriteria =
  | Readonly<{ domain: string; email: string }>
  | Readonly<{ tenantId: string; userId: string }>
  | Readonly<{ email: string }>;

export async function findTenantLoginPrincipal(
  _client: SqlClient | SqlPool,
  _criteria: TenantLoginPrincipalCriteria,
): Promise<readonly LoginPrincipalRow[]> {
  throw new Error('не реализовано');
}
