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
    let domain: string | null = null;
    let email: string | null = null;
    let tenantId: string | null = null;
    let userId: string | null = null;

    if ('domain' in criteria) {
      domain = criteria.domain;
      email = criteria.email.trim().toLocaleLowerCase('en-US');
    } else if ('tenantId' in criteria) {
      tenantId = criteria.tenantId;
      userId = criteria.userId;
    } else if ('email' in criteria) {
      email = criteria.email.trim().toLocaleLowerCase('en-US');
    } else {
      const _: never = criteria;
      throw new Error('Unreachable criteria type');
    }

    return rowsFrom<LoginPrincipalRow>(
      await executor.query(
        'SELECT * FROM find_tenant_login_principal($1, $2, $3, $4)',
        [domain, email, tenantId, userId],
      ),
    );
  } finally {
    if (needsRelease && 'release' in executor && typeof executor.release === 'function') {
      executor.release();
    }
  }
}
