import { psql } from './psql.js';
import { createDatabasePool, type QueryResult } from '../database-pool.js';
import { runWithRequestContext, type RequestContext } from '../request-context.js';
import { ApplicationTransaction } from '../transaction.js';

const migrationUrl = process.env.MIGRATION_DATABASE_URL;
const applicationUrl = process.env.DATABASE_URL;
if (migrationUrl === undefined || applicationUrl === undefined) {
  throw new Error('MIGRATION_DATABASE_URL and DATABASE_URL are required');
}

const tenantA = '01J0000000000000000000000A';
const tenantB = '01J0000000000000000000000B';
await psql(migrationUrl, [
  '--command',
  `INSERT INTO tenants (id, name) VALUES ('${tenantA}', 'A'), ('${tenantB}', 'B')
     ON CONFLICT (id) DO NOTHING;
   INSERT INTO users (id, tenant_id, email) VALUES
     ('01J0000000000000000000001A', '${tenantA}', 'a@example.test'),
     ('01J0000000000000000000001B', '${tenantB}', 'b@example.test')
     ON CONFLICT (id) DO NOTHING;`,
]);

const pool = createDatabasePool(applicationUrl);
const transaction = new ApplicationTransaction(pool);
const context: RequestContext = {
  tenantId: tenantA,
  userId: '01J0000000000000000000001A',
  roles: [],
  permissions: [],
  locale: 'en-US',
  requestId: '01J0000000000000000000002A',
};
try {
  const visible = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT email FROM users ORDER BY email')) as QueryResult<{
          email: string;
        }>,
    ),
  );
  const emails = visible.rows.map((row) => row.email);
  if (!emails.includes('a@example.test') || emails.includes('b@example.test')) {
    throw new Error(`RLS tenant isolation failed: ${emails.join(', ')}`);
  }

  const missingContext = await pool.query<{ count: string }>('SELECT count(*) FROM users');
  if (missingContext.rows[0]?.count !== '0') {
    throw new Error('A query without tenant context returned rows');
  }
} finally {
  await pool.end();
}

const rlsState = await psql(migrationUrl, [
  '--tuples-only',
  '--no-align',
  '--command',
  `SELECT bool_and(relrowsecurity AND relforcerowsecurity)
   FROM pg_class WHERE relname IN ('tenants', 'users', 'roles', 'user_roles');
   SELECT rolbypassrls FROM pg_roles WHERE rolname = 'krona_app';`,
]);
const stateLines = rlsState
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
if (stateLines.filter((line) => line === 't').length !== 1 || !stateLines.includes('f')) {
  throw new Error(`RLS-disabled/BYPASSRLS guard failed: ${rlsState}`);
}

console.log('RLS isolation verified under krona_app without an application WHERE filter');
