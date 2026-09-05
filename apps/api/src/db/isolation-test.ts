import { psql } from './psql.js';

const migrationUrl = process.env.MIGRATION_DATABASE_URL;
const applicationUrl = process.env.DATABASE_URL;
if (migrationUrl === undefined || applicationUrl === undefined) {
  throw new Error('MIGRATION_DATABASE_URL and DATABASE_URL are required');
}

const tenantA = '01J0000000000000000000000A';
const tenantB = '01J0000000000000000000000B';
await psql(migrationUrl, [
  '--command',
  `INSERT INTO tenants (id, name) VALUES ('${tenantA}', 'A'), ('${tenantB}', 'B');
   INSERT INTO users (id, tenant_id, email) VALUES
     ('01J0000000000000000000001A', '${tenantA}', 'a@example.test'),
     ('01J0000000000000000000001B', '${tenantB}', 'b@example.test');`,
]);

const visible = await psql(applicationUrl, [
  '--tuples-only',
  '--no-align',
  '--command',
  `BEGIN; SELECT set_config('app.tenant_id', '${tenantA}', true); SELECT email FROM users ORDER BY email; COMMIT;`,
]);
if (!visible.includes('a@example.test') || visible.includes('b@example.test')) {
  throw new Error(`RLS tenant isolation failed: ${visible}`);
}

const missingContext = await psql(applicationUrl, [
  '--tuples-only',
  '--no-align',
  '--command',
  'SELECT count(*) FROM users;',
]);
if (!missingContext.split('\n').some((line) => line.trim() === '0')) {
  throw new Error('A query without tenant context returned rows');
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
