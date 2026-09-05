import { assertUlid, ConflictError, permission } from '@krona/core';

import { psql } from './psql.js';
import { CompaniesService } from '../companies.js';
import { DashboardService } from '../dashboard.js';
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
const userA = '01J0000000000000000000001A';
const userB = '01J0000000000000000000001B';
const auditA = '01J0000000000000000000003A';
const auditB = '01J0000000000000000000003B';
const contactA = '01J0000000000000000000005A';
const contactB = '01J0000000000000000000005B';
const companyA = '01J0000000000000000000006A';
const companyB = '01J0000000000000000000006B';
const warehouseA = '01J0000000000000000000007A';
const warehouseB = '01J0000000000000000000007B';
const orderA = '01J0000000000000000000008A';
const orderB = '01J0000000000000000000008B';
await psql(migrationUrl, [
  '--command',
  `INSERT INTO tenants (id, name) VALUES ('${tenantA}', 'A'), ('${tenantB}', 'B')
     ON CONFLICT (id) DO NOTHING;
   INSERT INTO users (id, tenant_id, email) VALUES
     ('${userA}', '${tenantA}', 'a@example.test'),
     ('${userB}', '${tenantB}', 'b@example.test')
     ON CONFLICT (id) DO NOTHING;
   INSERT INTO audit_log
     (id, tenant_id, actor_user_id, action, target_type, target_id, request_id)
   VALUES
     ('${auditA}', '${tenantA}', '${userA}', 'test.seeded', 'user', '${userA}', 'seed-a'),
     ('${auditB}', '${tenantB}', '${userB}', 'test.seeded', 'user', '${userB}', 'seed-b')
   ON CONFLICT (id) DO NOTHING;
   INSERT INTO companies (id, tenant_id, name)
   VALUES
     ('${companyA}', '${tenantA}', 'Tenant A Company'),
     ('${companyB}', '${tenantB}', 'Tenant B Company')
   ON CONFLICT (id) DO UPDATE
     SET name = EXCLUDED.name, deleted_at = NULL;
   INSERT INTO contacts (id, tenant_id, company_id, first_name, last_name, email)
   VALUES
     ('${contactA}', '${tenantA}', '${companyA}', 'Tenant', 'A', 'contact-a@example.test'),
     ('${contactB}', '${tenantB}', '${companyB}', 'Tenant', 'B', 'contact-b@example.test')
   ON CONFLICT (id) DO UPDATE
     SET company_id = EXCLUDED.company_id, deleted_at = NULL;
   INSERT INTO warehouses (id, tenant_id, name)
   VALUES
     ('${warehouseA}', '${tenantA}', 'Tenant A Warehouse'),
     ('${warehouseB}', '${tenantB}', 'Tenant B Warehouse')
   ON CONFLICT (id) DO UPDATE
     SET name = EXCLUDED.name, deleted_at = NULL;
   INSERT INTO orders
     (id, tenant_id, customer_type, customer_id, warehouse_id, order_number,
      status, total_amount, currency_code, created_at, updated_at)
   VALUES
     ('${orderA}', '${tenantA}', 'contact', '${contactA}', '${warehouseA}',
      'TENANT-A-ORDER', 'completed', 1200, 'RUB', '2026-09-06T10:00:00Z', '2026-09-06T10:00:00Z'),
     ('${orderB}', '${tenantB}', 'contact', '${contactB}', '${warehouseB}',
      'TENANT-B-ORDER', 'completed', 9900, 'RUB', '2026-09-06T10:00:00Z', '2026-09-06T10:00:00Z')
   ON CONFLICT (id) DO UPDATE
     SET total_amount = EXCLUDED.total_amount, deleted_at = NULL;`,
]);

const pool = createDatabasePool(applicationUrl);
const transaction = new ApplicationTransaction(pool);
const context: RequestContext = {
  tenantId: assertUlid(tenantA),
  userId: assertUlid(userA),
  roles: [],
  permissions: [
    permission('contacts:read'),
    permission('contacts:write'),
    permission('orders:read'),
  ],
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

  const visibleAudit = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT id FROM audit_log ORDER BY id')) as QueryResult<{ id: string }>,
    ),
  );
  const auditIds = visibleAudit.rows.map((row) => row.id);
  if (!auditIds.includes(auditA) || auditIds.includes(auditB)) {
    throw new Error(`Audit RLS tenant isolation failed: ${auditIds.join(', ')}`);
  }

  const visibleContacts = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT id FROM contacts ORDER BY id')) as QueryResult<{ id: string }>,
    ),
  );
  const contactIds = visibleContacts.rows.map((row) => row.id);
  if (!contactIds.includes(contactA) || contactIds.includes(contactB)) {
    throw new Error(`Contact RLS tenant isolation failed: ${contactIds.join(', ')}`);
  }

  const contactsWithoutContext = await pool.query<{ count: string }>(
    'SELECT count(*) FROM contacts',
  );
  if (contactsWithoutContext.rows[0]?.count !== '0') {
    throw new Error('A contact query without tenant context returned rows');
  }

  const visibleCompanies = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT id FROM companies ORDER BY id')) as QueryResult<{ id: string }>,
    ),
  );
  const companyIds = visibleCompanies.rows.map((row) => row.id);
  if (!companyIds.includes(companyA) || companyIds.includes(companyB)) {
    throw new Error(`Company RLS tenant isolation failed: ${companyIds.join(', ')}`);
  }

  const companiesWithoutContext = await pool.query<{ count: string }>(
    'SELECT count(*) FROM companies',
  );
  if (companiesWithoutContext.rows[0]?.count !== '0') {
    throw new Error('A company query without tenant context returned rows');
  }

  const dashboard = new DashboardService(
    transaction,
    'dashboard-isolation-cursor-secret-at-least-32-bytes',
    { maxPeriodDays: 32, maxChartPoints: 96, maxPageSize: 50 },
    () => new Date('2026-09-06T12:00:00.000Z'),
  );
  const dashboardData = await runWithRequestContext(context, () =>
    dashboard.get({ period: 'today', branchLimit: 10, recentLimit: 10 }),
  );
  if (dashboardData.metrics.revenue.current.amount_minor !== '1200') {
    throw new Error(
      `Dashboard tenant isolation failed: ${dashboardData.metrics.revenue.current.amount_minor}`,
    );
  }
  const dashboardOrderIds = dashboardData.recent_orders.items.map((order) => order.id);
  if (
    !dashboardOrderIds.includes(assertUlid(orderA)) ||
    dashboardOrderIds.includes(assertUlid(orderB))
  ) {
    throw new Error(`Dashboard recent-order isolation failed: ${dashboardOrderIds.join(', ')}`);
  }

  const ordersWithoutContext = await pool.query<{ count: string }>('SELECT count(*) FROM orders');
  if (ordersWithoutContext.rows[0]?.count !== '0') {
    throw new Error('An order query without tenant context returned rows');
  }

  let crossTenantLinkRejected = false;
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query('UPDATE contacts SET company_id = $1 WHERE id = $2', [
          companyB,
          contactA,
        ]);
      }),
    );
  } catch (error: unknown) {
    crossTenantLinkRejected =
      typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23503';
    if (!crossTenantLinkRejected) throw error;
  }
  if (!crossTenantLinkRejected) {
    throw new Error('Composite contact/company tenant foreign key accepted a cross-tenant link');
  }

  const companiesService = new CompaniesService(
    transaction,
    'company-isolation-cursor-secret-at-least-32-bytes',
  );
  try {
    await runWithRequestContext(context, () => companiesService.delete(companyA));
    throw new Error('Company deletion succeeded while an active contact was linked');
  } catch (error: unknown) {
    if (!(error instanceof ConflictError)) throw error;
  }

  const rolledBackAuditId = '01J0000000000000000000004A';
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query(
          `INSERT INTO audit_log
             (id, tenant_id, actor_user_id, action, target_type, target_id, request_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [rolledBackAuditId, tenantA, userA, 'test.rollback', 'user', userA, 'rollback-test'],
        );
        throw new Error('force rollback');
      }),
    );
  } catch (error: unknown) {
    if (!(error instanceof Error) || error.message !== 'force rollback') throw error;
  }
  const rolledBack = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT count(*) FROM audit_log WHERE id = $1', [
          rolledBackAuditId,
        ])) as QueryResult<{ count: string }>,
    ),
  );
  if (rolledBack.rows[0]?.count !== '0') {
    throw new Error('Audit record survived a failed transaction');
  }

  const privileges = await pool.query<{
    can_insert: boolean;
    can_update: boolean;
    can_delete: boolean;
  }>(`SELECT
        has_table_privilege(current_user, 'audit_log', 'INSERT') AS can_insert,
        has_table_privilege(current_user, 'audit_log', 'UPDATE') AS can_update,
        has_table_privilege(current_user, 'audit_log', 'DELETE') AS can_delete`);
  const privilege = privileges.rows[0];
  if (privilege?.can_insert !== true || privilege.can_update || privilege.can_delete) {
    throw new Error(`Audit append-only privileges failed: ${JSON.stringify(privilege)}`);
  }
} finally {
  await pool.end();
}

const rlsState = await psql(migrationUrl, [
  '--tuples-only',
  '--no-align',
  '--command',
  `SELECT bool_and(relrowsecurity AND relforcerowsecurity)
   FROM pg_class WHERE relname IN ('tenants', 'users', 'roles', 'user_roles', 'sessions', 'audit_log', 'contacts', 'companies', 'warehouses', 'orders');
   SELECT rolbypassrls FROM pg_roles WHERE rolname = 'krona_app';`,
]);
const stateLines = rlsState
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
if (stateLines.filter((line) => line === 't').length !== 1 || !stateLines.includes('f')) {
  throw new Error(`RLS-disabled/BYPASSRLS guard failed: ${rlsState}`);
}

console.log(
  'User, contact, company, dashboard, order, composite-link, delete-conflict, and append-only audit isolation verified under krona_app',
);
