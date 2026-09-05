import { describe, expect, it } from 'vitest';

import { assertUlid, ConflictError, permission } from '@krona/core';

import { createDatabasePool } from '../src/database-pool.js';
import { OrdersService } from '../src/orders.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction } from '../src/transaction.js';

const ownerUrl = process.env.ORDER_ISOLATION_OWNER_URL;
const applicationUrl = process.env.ORDER_ISOLATION_DATABASE_URL;

describe.skipIf(ownerUrl === undefined || applicationUrl === undefined)(
  'orders on PostgreSQL with RLS',
  () => {
    it('isolates tenants and keeps the priced snapshot and journals transactional', async () => {
      const owner = createDatabasePool(ownerUrl!);
      const application = createDatabasePool(applicationUrl!);
      const transaction = new ApplicationTransaction(application);
      const service = new OrdersService(transaction, 'live-order-cursor-secret-at-least-32-bytes');
      const tenantA = assertUlid('01J0000000000000000000000A');
      const tenantB = assertUlid('01J0000000000000000000000B');
      const userA = assertUlid('01J0000000000000000000001A');
      const userB = assertUlid('01J0000000000000000000001B');
      const contactA = assertUlid('01J0000000000000000000005A');
      const warehouseA = assertUlid('01J0000000000000000000007A');
      const orderB = assertUlid('01J0000000000000000000008B');
      const actor: RequestContext = {
        tenantId: tenantA,
        userId: userA,
        roles: [],
        permissions: [permission('orders:read'), permission('orders:write')],
        locale: 'en-US',
        requestId: '01J0000000000000000000002A',
      };

      try {
        await owner.query("INSERT INTO tenants (id, name) VALUES ($1, 'A'), ($2, 'B')", [
          tenantA,
          tenantB,
        ]);
        await owner.query(
          `INSERT INTO users (id, tenant_id, email)
           VALUES ($1, $2, 'a@example.test'), ($3, $4, 'b@example.test')`,
          [userA, tenantA, userB, tenantB],
        );
        await owner.query(
          `INSERT INTO contacts (id, tenant_id, first_name, last_name)
           VALUES ($1, $2, 'Tenant', 'A')`,
          [contactA, tenantA],
        );
        await owner.query(
          "INSERT INTO warehouses (id, tenant_id, name) VALUES ($1, $2, 'A Warehouse')",
          [warehouseA, tenantA],
        );
        await owner.query(
          `INSERT INTO orders
             (id, tenant_id, customer_type, customer_id, order_number, status,
              subtotal_amount, discount_amount, base_amount, tax_amount, total_amount,
              currency_code, tax_mode, rounding_mode)
           VALUES ($1, $2, 'contact', $3, 'TENANT-B', 'draft',
                   1, 0, 1, 0, 1, 'RUB', 'exclusive', 'half_up')`,
          [orderB, tenantB, userB],
        );

        const request = {
          customer_type: 'contact',
          customer_id: contactA,
          warehouse_id: warehouseA,
          order_number: 'LIVE-W52',
          tax_mode: 'exclusive',
          rounding_mode: 'half_up',
          items: [
            {
              product_variant_id: '01J000000000000000000000VA',
              name_snapshot: 'Original product',
              sku_snapshot: 'LIVE-SKU',
              quantity: 2,
              unit_price: { amount_minor: '1000', currency_code: 'RUB' },
              tax_rate: { numerator: '20', denominator: '100' },
            },
          ],
          discounts: [
            {
              kind: 'percent',
              scope: 'line',
              line_index: 0,
              rate: { numerator: '10', denominator: '100' },
            },
          ],
        };

        const created = await runWithRequestContext(actor, () => service.create(request));
        expect(created.total.amount_minor).toBe('2160');
        request.items[0]!.name_snapshot = 'Changed product';
        request.items[0]!.unit_price.amount_minor = '999999';
        const persisted = await runWithRequestContext(actor, () => service.get(created.id));
        expect(persisted.items[0]).toMatchObject({
          name_snapshot: 'Original product',
          unit_price: { amount_minor: '1000', currency_code: 'RUB' },
        });

        const confirmed = await runWithRequestContext(actor, () =>
          service.transition(created.id, { event: 'confirm', expected_version: 1 }),
        );
        expect(confirmed).toMatchObject({ status: 'confirmed', version: 2 });
        await expect(
          runWithRequestContext(actor, () => service.transition(created.id, { event: 'confirm' })),
        ).rejects.toMatchObject({
          constructor: ConflictError,
          details: expect.objectContaining({ reason: 'illegal_transition' }),
        });

        const withoutContext = await application.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM order_lines',
        );
        expect(withoutContext.rows[0]?.count).toBe(0);
        await expect(
          runWithRequestContext(actor, () =>
            transaction.execute((client) =>
              client.query(
                `INSERT INTO order_lines
                   (id, tenant_id, order_id, product_variant_id, name_snapshot, sku_snapshot,
                    quantity, unit_price, gross_amount, discount_amount, base_amount,
                    tax_amount, total_amount, currency_code)
                 VALUES ('01J0000000000000000000009C', $1, $2,
                         '01J000000000000000000000VC', 'Cross tenant', 'CROSS',
                         1, 1, 1, 0, 1, 0, 1, 'RUB')`,
                [tenantA, orderB],
              ),
            ),
          ),
        ).rejects.toMatchObject({ code: '23503' });

        const counts = await runWithRequestContext(actor, () =>
          transaction.execute(async (client) => {
            const transitions = await client.query(
              'SELECT count(*)::int AS count FROM order_state_transitions WHERE order_id = $1',
              [created.id],
            );
            const audits = await client.query(
              "SELECT count(*)::int AS count FROM audit_log WHERE target_type = 'order' AND target_id = $1",
              [created.id],
            );
            return {
              transitions: (transitions as { rows: readonly { count: number }[] }).rows[0]?.count,
              audits: (audits as { rows: readonly { count: number }[] }).rows[0]?.count,
            };
          }),
        );
        expect(counts).toEqual({ transitions: 1, audits: 2 });
      } finally {
        await Promise.all([owner.end(), application.end()]);
      }
    });
  },
);
