import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  ConflictError,
  encodeCursor,
  err,
  permission,
  ValidationError,
} from '@krona/core';

import { OrdersService, parseOrderListOptions } from '../src/orders.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'order-test-cursor-secret-at-least-32-bytes';
const tenantId = assertUlid('01J0000000000000000000000A');
const userId = assertUlid('01J0000000000000000000001A');
const customerId = assertUlid('01J0000000000000000000005A');
const warehouseId = assertUlid('01J0000000000000000000007A');
const orderId = assertUlid('01J0000000000000000000008A');
const firstLineId = assertUlid('01J0000000000000000000009A');
const secondLineId = assertUlid('01J0000000000000000000009B');
const transitionId = assertUlid('01J000000000000000000000TA');
const now = new Date('2026-09-06T12:00:00.000Z');

function context(permissions: RequestContext['permissions']): RequestContext {
  return {
    tenantId,
    userId,
    roles: [],
    permissions,
    locale: 'en-US',
    requestId: '01J0000000000000000000002A',
  };
}

function createRequest() {
  return {
    customer_type: 'contact',
    customer_id: customerId,
    warehouse_id: warehouseId,
    order_number: 'ORDER-100',
    tax_mode: 'exclusive',
    rounding_mode: 'half_up',
    items: [
      {
        product_variant_id: '01J000000000000000000000VA',
        name_snapshot: 'First item',
        sku_snapshot: 'FIRST',
        quantity: 2,
        unit_price: { amount_minor: '1000', currency_code: 'RUB' },
        tax_rate: { numerator: '20', denominator: '100' },
      },
      {
        product_variant_id: '01J000000000000000000000VB',
        name_snapshot: 'Second item',
        sku_snapshot: 'SECOND',
        quantity: 2,
        unit_price: { amount_minor: '500', currency_code: 'RUB' },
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
      {
        kind: 'fixed',
        scope: 'order',
        amount: { amount_minor: '280', currency_code: 'RUB' },
      },
    ],
  };
}

type StoredOrder = Record<string, unknown>;
type StoredLine = Record<string, unknown>;

function harness(initialStatus?: string) {
  let storedOrder: StoredOrder | undefined =
    initialStatus === undefined
      ? undefined
      : {
          id: orderId,
          customer_type: 'contact',
          customer_id: customerId,
          deal_id: null,
          warehouse_id: warehouseId,
          order_number: 'ORDER-100',
          status: initialStatus,
          version: 1,
          tax_mode: 'exclusive',
          rounding_mode: 'half_up',
          subtotal_amount: '3000',
          discount_amount: '480',
          base_amount: '2520',
          tax_amount: '504',
          total_amount: '3024',
          currency_code: 'RUB',
          created_at: now,
          updated_at: now,
        };
  const storedLines: StoredLine[] = [];
  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    if (sql.includes('SELECT id FROM contacts')) {
      return { rows: [{ id: customerId }], rowCount: 1 };
    }
    if (sql.includes('SELECT id FROM warehouses')) {
      return { rows: [{ id: warehouseId }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO orders')) {
      storedOrder = {
        id: parameters[0],
        customer_type: parameters[2],
        customer_id: parameters[3],
        deal_id: parameters[4],
        warehouse_id: parameters[5],
        order_number: parameters[6],
        status: 'draft',
        version: 1,
        subtotal_amount: parameters[7],
        discount_amount: parameters[8],
        base_amount: parameters[9],
        tax_amount: parameters[10],
        total_amount: parameters[11],
        currency_code: parameters[12],
        tax_mode: parameters[13],
        rounding_mode: parameters[14],
        created_at: now,
        updated_at: now,
      };
      return { rows: [storedOrder], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO order_lines')) {
      const line = {
        id: parameters[0],
        product_variant_id: parameters[3],
        name_snapshot: parameters[4],
        sku_snapshot: parameters[5],
        quantity: parameters[6],
        unit_price: parameters[7],
        gross_amount: parameters[8],
        discount_amount: parameters[9],
        base_amount: parameters[10],
        tax_amount: parameters[11],
        total_amount: parameters[12],
        currency_code: parameters[13],
        created_at: now,
        updated_at: now,
      };
      storedLines.push(line);
      return { rows: [line], rowCount: 1 };
    }
    if (sql.includes('UPDATE orders')) {
      if (storedOrder === undefined || storedOrder.version !== parameters[2]) {
        return { rows: [], rowCount: 0 };
      }
      storedOrder = {
        ...storedOrder,
        status: parameters[1],
        version: Number(storedOrder.version) + 1,
        updated_at: now,
      };
      return { rows: [storedOrder], rowCount: 1 };
    }
    if (sql.includes('FROM orders')) {
      return {
        rows: storedOrder === undefined ? [] : [storedOrder],
        rowCount: storedOrder ? 1 : 0,
      };
    }
    if (sql.includes('FROM order_lines')) {
      return { rows: storedLines, rowCount: storedLines.length };
    }
    return { rows: [], rowCount: null };
  });
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const ids = [orderId, firstLineId, secondLineId, transitionId];
  return {
    connect,
    query,
    service: new OrdersService(new ApplicationTransaction({ connect }), cursorSecret, () =>
      ids.shift()!,
    ),
  };
}

describe('order list query parsing', () => {
  it('accepts cursor pagination filters and rejects offset pages', () => {
    expect(
      parseOrderListOptions(
        new URLSearchParams(`status=draft&customer_id=${customerId}&per_page=20`),
      ),
    ).toMatchObject({ status: 'draft', customer_id: customerId, limit: 20 });
    expect(() => parseOrderListOptions(new URLSearchParams('page=2'))).toThrowError(
      ValidationError,
    );
    expect(() => parseOrderListOptions(new URLSearchParams('status=unknown'))).toThrowError(
      ValidationError,
    );
  });
});

describe('OrdersService', () => {
  it('prices line and order discounts through the core breakdown and persists every component', async () => {
    const { service, query } = harness();

    const order = await runWithRequestContext(context([permission('orders:write')]), () =>
      service.create(createRequest()),
    );

    expect(order.subtotal.amount_minor).toBe('3000');
    expect(order.discount.amount_minor).toBe('480');
    expect(order.base.amount_minor).toBe('2520');
    expect(order.tax.amount_minor).toBe('504');
    expect(order.total.amount_minor).toBe('3024');
    expect(order.items.map((line) => line.total.amount_minor)).toEqual(['1944', '1080']);

    const orderInsert = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO orders'));
    expect(orderInsert?.[1]?.slice(7, 13)).toEqual(['3000', '480', '2520', '504', '3024', 'RUB']);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(true);
    expect(query.mock.calls.at(-2)?.[0]).toContain('INSERT INTO audit_log');
    expect(query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
  });

  it('returns the persisted pricing snapshot after the source request price changes', async () => {
    const { service } = harness();
    const request = createRequest();
    await runWithRequestContext(context([permission('orders:write')]), () =>
      service.create(request),
    );

    request.items[0]!.name_snapshot = 'Renamed product';
    request.items[0]!.unit_price.amount_minor = '999999';
    const stored = await runWithRequestContext(context([permission('orders:read')]), () =>
      service.get(orderId),
    );

    expect(stored.items[0]?.name_snapshot).toBe('First item');
    expect(stored.items[0]?.unit_price.amount_minor).toBe('1000');
    expect(stored.total.amount_minor).toBe('3024');
  });

  it('rejects an illegal transition before updating or auditing the order', async () => {
    const { service, query } = harness('completed');

    await expect(
      runWithRequestContext(context([permission('orders:write')]), () =>
        service.transition(orderId, { event: 'cancel' }),
      ),
    ).rejects.toMatchObject({
      constructor: ConflictError,
      details: expect.objectContaining({ reason: 'illegal_transition' }),
    });
    expect(query.mock.calls.some(([sql]) => sql.includes('UPDATE orders'))).toBe(false);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(false);
    expect(query.mock.calls.at(-1)?.[0]).toBe('ROLLBACK');
  });

  it('records an allowed transition and its audit entry in one transaction', async () => {
    const { service, query } = harness('draft');

    const order = await runWithRequestContext(context([permission('orders:write')]), () =>
      service.transition(orderId, { event: 'confirm', expected_version: 1 }),
    );

    expect(order).toMatchObject({ status: 'confirmed', version: 2 });
    const transition = query.mock.calls.find(([sql]) => sql.includes('order_state_transitions'));
    expect(transition?.[1]?.slice(3, 7)).toEqual(['draft', 'confirmed', 'confirm', userId]);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(true);
    expect(query.mock.calls.at(-1)?.[0]).toBe('COMMIT');
  });

  it('checks order permissions before opening a database connection', async () => {
    const { service, connect } = harness();

    await expect(
      runWithRequestContext(context([]), () => service.create(createRequest())),
    ).rejects.toBeInstanceOf(Error);
    await expect(
      runWithRequestContext(context([]), () => service.get(orderId)),
    ).rejects.toBeInstanceOf(Error);
    expect(connect).not.toHaveBeenCalled();
  });

  it('re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)', async () => {
    const { service } = harness('draft');

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('orders:read')]), () =>
        service.list({ limit: -1 as unknown as number, sort: { field: 'id', direction: 'asc' } }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'limit',
      reason: 'invalid_limit',
    });
    expect((caughtError as ValidationError).details?.field).toBe('limit');
    expect((caughtError as ValidationError).details?.reason).toBe('invalid_limit');
  });

  it('throws generic paging_failed Error and does not leak internal error details on internal failure', async () => {
    const { service } = harness('draft');

    const spy = vi
      .spyOn(core, 'buildPage')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('orders:read')]), () =>
        service.list({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
      );
    } catch (err) {
      caughtError = err;
    } finally {
      spy.mockRestore();
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError).not.toBeInstanceOf(ValidationError);
    expect((caughtError as Error).message).toBe('paging_failed');
    expect((caughtError as Error).message).not.toContain('secret');
    expect((caughtError as Error).message).not.toContain('signature');
    expect(caughtError).not.toHaveProperty('items');
    expect(caughtError).not.toHaveProperty('hasMore');
    expect((caughtError as Record<string, unknown>).field).toBeUndefined();
    expect((caughtError as Record<string, unknown>).reason).toBeUndefined();
    expect((caughtError as Record<string, unknown>).details).toBeUndefined();
  });

  it('rejects a forged cursor before opening the database', async () => {
    const { service, connect } = harness();
    const validRes = encodeCursor(orderId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;
    const valid = validRes.value;
    const forged = `${valid.slice(0, -1)}${valid.endsWith('A') ? 'B' : 'A'}`;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('orders:read')]), () =>
        service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, cursor: forged as typeof valid }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'forged_cursor',
    });
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects a cursor signed with a different key before opening the database', async () => {
    const { service, connect } = harness();
    const foreignRes = encodeCursor(orderId, 'different-secret-key-at-least-32-chars!!');
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('orders:read')]), () =>
        service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, cursor: foreignRes.value }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'forged_cursor',
    });
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects corrupted cursors (empty, truncated, extra delimiter) before opening the database', async () => {
    const { service, connect } = harness();
    const validRes = encodeCursor(orderId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;
    const valid = validRes.value;

    const corruptedCases = [
      '',
      valid.slice(0, 10),
      `${valid}.extra`,
    ];

    for (const badCursor of corruptedCases) {
      let caughtError: unknown;
      try {
        await runWithRequestContext(context([permission('orders:read')]), () =>
          service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, cursor: badCursor as unknown as typeof valid }),
        );
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(ValidationError);
      expect((caughtError as ValidationError).details).toEqual({
        field: 'cursor',
        reason: 'invalid_cursor',
      });
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('successful path: fetches next page with valid cursor and does not leak field, reason, or cursor secret in returned items', async () => {
    const validRes = encodeCursor(orderId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const { service } = harness('draft');

    const page = await runWithRequestContext(context([permission('orders:read')]), () =>
      service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, cursor: validRes.value }),
    );

    expect(page.items).toHaveLength(1);
    expect(page).not.toHaveProperty('field');
    expect(page).not.toHaveProperty('reason');
    for (const item of page.items) {
      expect(item).not.toHaveProperty('field');
      expect(item).not.toHaveProperty('reason');
    }
  });

  it('throws generic paging_failed Error and does not leak internal error details when decodeCursor fails internally', async () => {
    const validRes = encodeCursor(orderId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const { service } = harness('draft');

    const spy = vi
      .spyOn(core, 'decodeCursor')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('orders:read')]), () =>
        service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, cursor: validRes.value }),
      );
    } catch (err) {
      caughtError = err;
    } finally {
      spy.mockRestore();
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError).not.toBeInstanceOf(ValidationError);
    expect((caughtError as Error).message).toBe('paging_failed');
    expect((caughtError as Error).message).not.toContain('secret');
    expect((caughtError as Error).message).not.toContain('signature');
    expect((caughtError as Record<string, unknown>).field).toBeUndefined();
    expect((caughtError as Record<string, unknown>).reason).toBeUndefined();
    expect((caughtError as Record<string, unknown>).details).toBeUndefined();
  });
});
