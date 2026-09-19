import { assertUlid, ConflictError } from '@krona/core';
import {
  PERMISSION_CONTACTS_READ,
  PERMISSION_CONTACTS_WRITE,
  PERMISSION_ORDERS_READ,
} from '../permissions.js';

import { psql } from './psql.js';
import { CompaniesService } from '../companies.js';
import { ContactsService } from '../contacts.js';
import { DashboardService } from '../dashboard.js';
import { createDatabasePool, type QueryResult } from '../database-pool.js';
import { HistoryService } from '../history.js';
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
const orderLineA = '01J0000000000000000000009A';
const orderLineB = '01J0000000000000000000009B';
const crossTenantOrderLineId = '01J0000000000000000000009C';
const rolledBackAuditId = '01J0000000000000000000004A';
const domainA = 'tenant-a-primary';
const domainB = 'tenant-b-primary';
await psql(migrationUrl, [
  '--command',
  `-- FND-API-28 Method A: wipe only this test's known IDs / tenant scope, then re-seed.
   DELETE FROM audit_log
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR id IN ('${auditA}', '${auditB}', '${rolledBackAuditId}')
        OR target_id IN (
             '${contactA}', '${contactB}',
             '${companyA}', '${companyB}',
             '${warehouseA}', '${warehouseB}',
             '${orderA}', '${orderB}',
             '${orderLineA}', '${orderLineB}',
             '${userA}', '${userB}'
           );
   DELETE FROM order_state_transitions
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR order_id IN ('${orderA}', '${orderB}');
   DELETE FROM order_lines
     WHERE id IN ('${orderLineA}', '${orderLineB}', '${crossTenantOrderLineId}')
        OR tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM orders
     WHERE id IN ('${orderA}', '${orderB}')
        OR tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM contacts
     WHERE id IN ('${contactA}', '${contactB}')
        OR tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM companies
     WHERE id IN ('${companyA}', '${companyB}')
        OR tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM warehouses
     WHERE id IN ('${warehouseA}', '${warehouseB}')
        OR tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM consumed_refresh_tokens
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR user_id IN ('${userA}', '${userB}');
   DELETE FROM sessions
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR user_id IN ('${userA}', '${userB}');
   DELETE FROM user_roles
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR user_id IN ('${userA}', '${userB}');
   DELETE FROM roles
     WHERE tenant_id IN ('${tenantA}', '${tenantB}');
   DELETE FROM users WHERE id IN ('${userA}', '${userB}');
   DELETE FROM tenant_domains
     WHERE tenant_id IN ('${tenantA}', '${tenantB}')
        OR domain IN ('${domainA}', '${domainB}', 'second-primary-a', 'cross-tenant-domain');
   DELETE FROM tenants WHERE id IN ('${tenantA}', '${tenantB}');
   INSERT INTO tenants (id, name) VALUES ('${tenantA}', 'A'), ('${tenantB}', 'B')
     ON CONFLICT (id) DO NOTHING;
   INSERT INTO tenant_domains (domain, tenant_id, kind) VALUES
     ('${domainA}', '${tenantA}', 'primary'),
     ('${domainB}', '${tenantB}', 'primary')
   ON CONFLICT (domain) DO UPDATE
     SET tenant_id = EXCLUDED.tenant_id, kind = EXCLUDED.kind;
   INSERT INTO users (id, tenant_id, email) VALUES
     ('${userA}', '${tenantA}', 'a@example.test'),
     ('${userB}', '${tenantB}', 'b@example.test')
     ON CONFLICT (id) DO NOTHING;
   INSERT INTO audit_log
     (id, tenant_id, actor_user_id, action, target_type, target_id, request_id, payload)
   VALUES
     ('${auditA}', '${tenantA}', '${userA}', 'contact.updated', 'contact', '${contactA}', 'seed-a',
      '{"changes":[{"field":"first_name","old_value":"Old A","new_value":"Tenant"}]}'::jsonb),
     ('${auditB}', '${tenantB}', '${userB}', 'contact.updated', 'contact', '${contactB}', 'seed-b',
      '{"changes":[{"field":"first_name","old_value":"Old B","new_value":"Tenant"}]}'::jsonb)
   ON CONFLICT (id) DO UPDATE
     SET target_type = EXCLUDED.target_type,
         target_id = EXCLUDED.target_id,
         payload = EXCLUDED.payload;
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
     SET company_id = EXCLUDED.company_id,
         first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name,
         email = EXCLUDED.email,
         phone = NULL,
         custom_fields = '{}'::jsonb,
         deleted_at = NULL;
   INSERT INTO warehouses (id, tenant_id, name)
   VALUES
     ('${warehouseA}', '${tenantA}', 'Tenant A Warehouse'),
     ('${warehouseB}', '${tenantB}', 'Tenant B Warehouse')
   ON CONFLICT (id) DO UPDATE
     SET name = EXCLUDED.name, deleted_at = NULL;
   INSERT INTO orders
     (id, tenant_id, customer_type, customer_id, warehouse_id, order_number,
      status, subtotal_amount, discount_amount, base_amount, tax_amount,
      total_amount, currency_code, tax_mode, rounding_mode, created_at, updated_at)
   VALUES
     ('${orderA}', '${tenantA}', 'contact', '${contactA}', '${warehouseA}',
      'TENANT-A-ORDER', 'completed', 1000, 0, 1000, 200, 1200, 'RUB',
      'exclusive', 'half_up', '2026-09-06T10:00:00Z', '2026-09-06T10:00:00Z'),
     ('${orderB}', '${tenantB}', 'contact', '${contactB}', '${warehouseB}',
      'TENANT-B-ORDER', 'completed', 9000, 0, 9000, 900, 9900, 'RUB',
      'exclusive', 'half_up', '2026-09-06T10:00:00Z', '2026-09-06T10:00:00Z')
   ON CONFLICT (id) DO UPDATE
     SET subtotal_amount = EXCLUDED.subtotal_amount,
         discount_amount = EXCLUDED.discount_amount,
         base_amount = EXCLUDED.base_amount,
         tax_amount = EXCLUDED.tax_amount,
         total_amount = EXCLUDED.total_amount,
         deleted_at = NULL;
   INSERT INTO order_lines
     (id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
      quantity, unit_price, gross_amount, discount_amount, base_amount,
      tax_amount, total_amount, currency_code)
   VALUES
     ('${orderLineA}', '${tenantA}', '${orderA}', '01J000000000000000000000VA',
      'Tenant A Product', 'TENANT-A-SKU', 1, 1000, 1000, 0, 1000, 200, 1200, 'RUB'),
     ('${orderLineB}', '${tenantB}', '${orderB}', '01J000000000000000000000VB',
      'Tenant B Product', 'TENANT-B-SKU', 1, 9000, 9000, 0, 9000, 900, 9900, 'RUB')
   ON CONFLICT (id) DO UPDATE
     SET unit_price = EXCLUDED.unit_price, deleted_at = NULL;`,
]);

const pool = createDatabasePool(applicationUrl);
const transaction = new ApplicationTransaction(pool);
const context: RequestContext = {
  tenantId: assertUlid(tenantA),
  userId: assertUlid(userA),
  roles: [],
  permissions: [
    PERMISSION_CONTACTS_READ,
    PERMISSION_CONTACTS_WRITE,
    PERMISSION_ORDERS_READ,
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

  const visibleDomains = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT domain FROM tenant_domains ORDER BY domain')) as QueryResult<{
          domain: string;
        }>,
    ),
  );
  const domains = visibleDomains.rows.map((row) => row.domain);
  if (!domains.includes(domainA) || domains.includes(domainB)) {
    throw new Error(`Domain RLS tenant isolation failed: ${domains.join(', ')}`);
  }

  const domainsWithoutContext = await pool.query<{ count: string }>(
    'SELECT count(*) FROM tenant_domains',
  );
  if (domainsWithoutContext.rows[0]?.count !== '0') {
    throw new Error('A tenant_domains query without tenant context returned rows');
  }

  let crossTenantDomainRejected = false;
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query(
          'INSERT INTO tenant_domains (domain, tenant_id, kind) VALUES ($1, $2, $3)',
          ['cross-tenant-domain', tenantB, 'custom'],
        );
      }),
    );
  } catch (error: unknown) {
    crossTenantDomainRejected =
      typeof error === 'object' &&
      error !== null &&
      ((error as { code?: unknown }).code === '44000' ||
        Boolean((error as { message?: string }).message?.includes('row-level security')));
    if (!crossTenantDomainRejected) throw error;
  }
  if (!crossTenantDomainRejected) {
    throw new Error('RLS allowed inserting domain for a foreign tenant under tenant A context');
  }

  const resolvedB = await pool.query<{
    tenant_id: string;
    tenant_name: string;
    default_locale: string;
  }>('SELECT * FROM resolve_tenant_by_domain($1)', [domainB]);
  if (
    resolvedB.rows.length !== 1 ||
    resolvedB.rows[0]?.tenant_id !== tenantB ||
    resolvedB.rows[0]?.tenant_name !== 'B'
  ) {
    throw new Error(
      `resolve_tenant_by_domain for tenant B failed: ${JSON.stringify(resolvedB.rows)}`,
    );
  }

  const resolvedNonExistent = await pool.query(
    'SELECT * FROM resolve_tenant_by_domain($1)',
    ['non-existent-domain'],
  );
  if (resolvedNonExistent.rows.length !== 0) {
    throw new Error('resolve_tenant_by_domain returned rows for a non-existent domain');
  }

  const loginPrincipalA = await pool.query(
    'SELECT * FROM find_tenant_login_principal($1, $2)',
    [domainA, 'a@example.test'],
  );
  if (loginPrincipalA.rows.length !== 1) {
    throw new Error('find_tenant_login_principal for domain A and user A failed');
  }

  const loginPrincipalCross = await pool.query(
    'SELECT * FROM find_tenant_login_principal($1, $2)',
    [domainB, 'a@example.test'],
  );
  if (loginPrincipalCross.rows.length !== 0) {
    throw new Error('find_tenant_login_principal exposed user across domains');
  }

  const loginPrincipalNonExistent = await pool.query(
    'SELECT * FROM find_tenant_login_principal($1, $2)',
    ['non-existent-domain', 'a@example.test'],
  );
  if (loginPrincipalNonExistent.rows.length !== 0) {
    throw new Error('find_tenant_login_principal returned rows for non-existent domain');
  }

  let secondPrimaryRejected = false;
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query(
          'INSERT INTO tenant_domains (domain, tenant_id, kind) VALUES ($1, $2, $3)',
          ['second-primary-a', tenantA, 'primary'],
        );
      }),
    );
  } catch (error: unknown) {
    secondPrimaryRejected =
      typeof error === 'object' &&
      error !== null &&
      ((error as { code?: unknown }).code === '23505' ||
        Boolean((error as { message?: string }).message?.includes('duplicate key')));
    if (!secondPrimaryRejected) throw error;
  }
  if (!secondPrimaryRejected) {
    throw new Error('Database accepted second primary domain for same tenant');
  }

  let duplicateDomainRejected = false;
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query(
          'INSERT INTO tenant_domains (domain, tenant_id, kind) VALUES ($1, $2, $3)',
          [domainA, tenantA, 'custom'],
        );
      }),
    );
  } catch (error: unknown) {
    duplicateDomainRejected =
      typeof error === 'object' &&
      error !== null &&
      ((error as { code?: unknown }).code === '23505' ||
        Boolean((error as { message?: string }).message?.includes('duplicate key')));
    if (!duplicateDomainRejected) throw error;
  }
  if (!duplicateDomainRejected) {
    throw new Error('Database accepted duplicate domain');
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

  const crossTenantAudit = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query(
          `SELECT id FROM audit_log
           WHERE target_type = 'contact' AND target_id = $1`,
          [contactB],
        )) as QueryResult<{ id: string }>,
    ),
  );
  if (crossTenantAudit.rows.length !== 0) {
    throw new Error(
      'Audit RLS exposed a foreign tenant after the application tenant filter was removed',
    );
  }

  const auditWithoutContext = await pool.query<{ count: string }>('SELECT count(*) FROM audit_log');
  if (auditWithoutContext.rows[0]?.count !== '0') {
    throw new Error('An audit query without tenant context returned rows');
  }

  const history = new HistoryService(
    transaction,
    'history-isolation-cursor-secret-at-least-32-bytes',
  );
  const visibleHistory = await runWithRequestContext(context, () =>
    history.list('contact', contactA, { limit: 10 }),
  );
  if (visibleHistory.items.length !== 1 || visibleHistory.items[0]?.to.kind !== 'value') {
    throw new Error(
      `Contact history was not built from audit_log: ${JSON.stringify(visibleHistory)}`,
    );
  }
  const foreignHistory = await runWithRequestContext(context, () =>
    history.list('contact', contactB, { limit: 10 }),
  );
  if (foreignHistory.items.length !== 0) {
    throw new Error('History service exposed a foreign tenant');
  }

  const contactsService = new ContactsService(
    transaction,
    'contact-isolation-cursor-secret-at-least-32-bytes',
  );
  await runWithRequestContext(context, () =>
    contactsService.update(contactA, {
      company_id: companyA,
      first_name: 'Tenant Updated',
      last_name: 'A',
      email: 'contact-a-updated@example.test',
      phone: null,
      custom_fields: {},
    }),
  );
  const capturedHistory = await runWithRequestContext(context, () =>
    history.list('contact', contactA, { limit: 10 }),
  );
  const capturedName = capturedHistory.items.find(
    (entry) =>
      entry.field === 'first_name' &&
      entry.from.kind === 'value' &&
      entry.from.value === 'Tenant' &&
      entry.to.kind === 'value' &&
      entry.to.value === 'Tenant Updated',
  );
  const capturedEmail = capturedHistory.items.find(
    (entry) => entry.field === 'email' && entry.from.kind === 'redacted',
  );
  if (capturedName === undefined || capturedEmail?.to.kind !== 'redacted') {
    throw new Error('Contact mutation did not produce a redacted field-history payload');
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

  const visibleOrderLines = await runWithRequestContext(context, () =>
    transaction.execute(
      async (client) =>
        (await client.query('SELECT id FROM order_lines ORDER BY id')) as QueryResult<{
          id: string;
        }>,
    ),
  );
  const orderLineIds = visibleOrderLines.rows.map((row) => row.id);
  if (!orderLineIds.includes(orderLineA) || orderLineIds.includes(orderLineB)) {
    throw new Error(`Order line RLS tenant isolation failed: ${orderLineIds.join(', ')}`);
  }

  const orderLinesWithoutContext = await pool.query<{ count: string }>(
    'SELECT count(*) FROM order_lines',
  );
  if (orderLinesWithoutContext.rows[0]?.count !== '0') {
    throw new Error('An order-line query without tenant context returned rows');
  }

  let crossTenantOrderLineRejected = false;
  try {
    await runWithRequestContext(context, () =>
      transaction.execute(async (client) => {
        await client.query(
          `INSERT INTO order_lines
             (id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
              quantity, unit_price, gross_amount, discount_amount, base_amount,
              tax_amount, total_amount, currency_code)
           VALUES ($1, $2, $3, $4, 'Cross tenant', 'CROSS', 1, 1, 1, 0, 1, 0, 1, 'RUB')`,
          [crossTenantOrderLineId, tenantA, orderB, '01J000000000000000000000VC'],
        );
      }),
    );
  } catch (error: unknown) {
    crossTenantOrderLineRejected =
      typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23503';
    if (!crossTenantOrderLineRejected) throw error;
  }
  if (!crossTenantOrderLineRejected) {
    throw new Error('Composite order-line/order tenant foreign key accepted a cross-tenant link');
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
   FROM pg_class WHERE relname IN ('tenants', 'users', 'roles', 'user_roles', 'sessions', 'audit_log', 'contacts', 'companies', 'warehouses', 'orders', 'order_lines', 'order_state_transitions', 'tenant_domains', 'user_mfa');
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
  'User, contact, company, tenant domain, history, dashboard, order, order-line, composite-link, delete-conflict, and append-only audit isolation verified under krona_app',
);
