import type { SqlClient, SqlPool } from './transaction.js';
import { rowsFrom } from './row-mapper.js';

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
  client: SqlClient | SqlPool,
  criteria: TenantLoginPrincipalCriteria,
): Promise<readonly LoginPrincipalRow[]> {
  const needsRelease = !('query' in client && typeof client.query === 'function') && 'connect' in client;
  const executor: SqlClient = needsRelease
    ? await (client as SqlPool).connect()
    : (client as SqlClient);

  try {
    if ('domain' in criteria) {
      return rowsFrom<LoginPrincipalRow>(
        await executor.query('SELECT * FROM find_tenant_login_principal($1, $2)', [
          criteria.domain,
          criteria.email.trim().toLocaleLowerCase('en-US'),
        ]),
      );
    }
    if ('tenantId' in criteria) {
      return rowsFrom<LoginPrincipalRow>(
        await executor.query('SELECT * FROM find_tenant_login_principal($1, $2, $3, $4)', [
          null,
          null,
          criteria.tenantId,
          criteria.userId,
        ]),
      );
    }
    if ('email' in criteria) {
      return rowsFrom<LoginPrincipalRow>(
        await executor.query('SELECT * FROM find_login_principals($1)', [
          criteria.email.trim().toLocaleLowerCase('en-US'),
        ]),
      );
    }
    const _: never = criteria;
    throw new Error('Unreachable criteria type');
  } finally {
    if (needsRelease && 'release' in executor && typeof executor.release === 'function') {
      executor.release();
    }
  }
}
