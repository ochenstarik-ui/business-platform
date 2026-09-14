import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import { assertUlid, encodeCursor, err, NotFoundError, permission, ValidationError } from '@krona/core';

import {
  DashboardService,
  parseDashboardQuery,
  resolveDashboardPeriod,
  type DashboardQueryOptions,
  type DashboardServiceOptions,
} from '../src/dashboard.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'dashboard-test-cursor-secret-at-least-32-bytes';
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const branchId = assertUlid('01J00000000000000000000010');
const secondBranchId = assertUlid('01J00000000000000000000011');
const orderId = assertUlid('01J00000000000000000000020');
const customerId = assertUlid('01J00000000000000000000030');

const serviceOptions: DashboardServiceOptions = {
  maxPeriodDays: 32,
  maxChartPoints: 96,
  maxPageSize: 50,
};

const defaultQuery: DashboardQueryOptions = {
  period: 'today',
  branchLimit: 10,
  recentLimit: 10,
};

function context(permissions: RequestContext['permissions']): RequestContext {
  return {
    tenantId,
    userId,
    roles: [],
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

function dashboardPermissions(): RequestContext['permissions'] {
  return [permission('orders:read'), permission('contacts:read')];
}

function fakeQuery(
  overrides: {
    timezone?: string;
    summary?: Record<string, unknown>;
    customers?: Record<string, unknown>;
    series?: readonly Record<string, unknown>[];
    branches?: readonly Record<string, unknown>[];
    recent?: readonly Record<string, unknown>[];
  } = {},
) {
  return vi.fn(async (sql: string) => {
    if (sql.includes('dashboard:tenant')) {
      return {
        rows: [
          {
            timezone: overrides.timezone ?? 'UTC',
            base_currency_code: 'RUB',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('dashboard:summary')) {
      return {
        rows: [
          overrides.summary ?? {
            current_revenue_minor: '1001',
            previous_revenue_minor: '800',
            current_orders: 2,
            previous_orders: 1,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('dashboard:new-customers')) {
      return {
        rows: [overrides.customers ?? { current_customers: 3, previous_customers: 1 }],
        rowCount: 1,
      };
    }
    if (sql.includes('dashboard:series')) {
      return { rows: overrides.series ?? [], rowCount: overrides.series?.length ?? 0 };
    }
    if (sql.includes('dashboard:branches')) {
      return { rows: overrides.branches ?? [], rowCount: overrides.branches?.length ?? 0 };
    }
    if (sql.includes('dashboard:recent-orders')) {
      return { rows: overrides.recent ?? [], rowCount: overrides.recent?.length ?? 0 };
    }
    if (sql.includes('dashboard:branch-anchor') || sql.includes('dashboard:recent-anchor')) {
      return { rows: [], rowCount: 0 };
    }
    return { rows: [], rowCount: null };
  });
}

function harness(
  query: TransactionClient['query'],
  clock: () => Date = () => new Date('2026-09-06T12:00:00.000Z'),
  options: DashboardServiceOptions = serviceOptions,
) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  return {
    connect,
    service: new DashboardService(
      new ApplicationTransaction({ connect }),
      cursorSecret,
      options,
      clock,
    ),
  };
}

describe('dashboard query parsing', () => {
  it('requires the client period and accepts independent opaque cursors', () => {
    const cursorRes = encodeCursor(branchId, cursorSecret);
    expect(cursorRes.ok).toBe(true);
    if (!cursorRes.ok) throw cursorRes.error;
    const cursor = cursorRes.value;
    expect(
      parseDashboardQuery(
        new URLSearchParams(
          `period=week&branch_id=${branchId}&branch_cursor=${cursor}&recent_cursor=${cursor}&branch_limit=5&recent_limit=8`,
        ),
      ),
    ).toEqual({
      period: 'week',
      branchId,
      branchCursor: cursor,
      recentCursor: cursor,
      branchLimit: 5,
      recentLimit: 8,
    });
  });

  it('does not let a client provide now or a timezone', () => {
    expect(() => parseDashboardQuery(new URLSearchParams('period=today&now=2026-01-01'))).toThrow(
      ValidationError,
    );
    expect(() => parseDashboardQuery(new URLSearchParams('period=today&timezone=UTC'))).toThrow(
      ValidationError,
    );
    expect(() => parseDashboardQuery(new URLSearchParams())).toThrow(ValidationError);
  });
});

describe('dashboard calendar ranges', () => {
  it('compares the beginning of a month with the same elapsed part of the previous month', () => {
    const range = resolveDashboardPeriod(
      'month',
      'UTC',
      new Date('2026-03-01T00:30:00.000Z'),
      serviceOptions,
    );

    expect(range.response).toMatchObject({
      starts_at: '2026-03-01T00:00:00.000Z',
      ends_at: '2026-03-01T00:30:00.000Z',
      previous_starts_at: '2026-02-01T00:00:00.000Z',
      previous_ends_at: '2026-02-01T00:30:00.000Z',
      bucket_seconds: 3600,
    });
  });

  it('uses the tenant timezone to define today for one shared server clock', () => {
    const clock = new Date('2026-09-06T00:30:00.000Z');
    const novosibirsk = resolveDashboardPeriod('today', 'Asia/Novosibirsk', clock, serviceOptions);
    const newYork = resolveDashboardPeriod('today', 'America/New_York', clock, serviceOptions);

    expect(novosibirsk.response.starts_at).toBe('2026-09-05T17:00:00.000Z');
    expect(newYork.response.starts_at).toBe('2026-09-05T04:00:00.000Z');
    expect(novosibirsk.response.ends_at).toBe(newYork.response.ends_at);
  });

  it('rejects a selected calendar period beyond the configured cost limit', () => {
    expect(() =>
      resolveDashboardPeriod('month', 'UTC', new Date('2026-01-20T12:00:00.000Z'), {
        maxPeriodDays: 7,
        maxChartPoints: 96,
      }),
    ).toThrowError(ValidationError);
  });

  it('derives a wider bucket when the configured point limit is small', () => {
    const range = resolveDashboardPeriod('today', 'UTC', new Date('2026-09-06T23:00:00.000Z'), {
      maxPeriodDays: 32,
      maxChartPoints: 4,
    });

    expect(range.response.bucket_seconds).toBe(6 * 60 * 60);
    expect(
      Math.ceil((range.end.getTime() - range.start.getTime()) / range.bucketMs),
    ).toBeLessThanOrEqual(4);
  });
});

describe('DashboardService', () => {
  it('returns transport-safe money, rounded average, filled series, and cursor pages', async () => {
    const query = fakeQuery({
      series: [{ bucket_index: 2, revenue_minor: '700', orders_count: 1 }],
      branches: [
        {
          id: branchId,
          name: 'Central',
          current_revenue_minor: '700',
          previous_revenue_minor: '500',
          current_orders: 1,
          previous_orders: 1,
        },
        {
          id: secondBranchId,
          name: 'North',
          current_revenue_minor: '301',
          previous_revenue_minor: '300',
          current_orders: 1,
          previous_orders: 0,
        },
      ],
      recent: [
        {
          id: orderId,
          order_number: 'A-20',
          status: 'completed',
          customer_type: 'contact',
          customer_id: customerId,
          customer_name: 'Ada Lovelace',
          warehouse_id: branchId,
          warehouse_name: 'Central',
          total_amount: '700',
          currency_code: 'RUB',
          created_at: new Date('2026-09-06T10:00:00.000Z'),
        },
      ],
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(context(dashboardPermissions()), () =>
      service.get({ ...defaultQuery, branchLimit: 1 }),
    );

    expect(result.metrics).toEqual({
      revenue: {
        current: { amount_minor: '1001', currency_code: 'RUB' },
        previous: { amount_minor: '800', currency_code: 'RUB' },
      },
      orders: { current: 2, previous: 1 },
      average_order: {
        current: { amount_minor: '500', currency_code: 'RUB' },
        previous: { amount_minor: '800', currency_code: 'RUB' },
      },
      new_customers: { current: 3, previous: 1 },
    });
    expect(result.series).toHaveLength(12);
    expect(result.series[0]?.revenue.amount_minor).toBe('0');
    expect(result.series[2]?.revenue.amount_minor).toBe('700');
    expect(result.branches.items.map((branch) => branch.id)).toEqual([branchId]);
    expect(result.branches.hasMore).toBe(true);
    const branchCursorRes = encodeCursor(branchId, cursorSecret);
    expect(branchCursorRes.ok).toBe(true);
    if (!branchCursorRes.ok) throw branchCursorRes.error;
    expect(result.branches.nextCursor).toBe(branchCursorRes.value);
    expect(result.recent_orders.items[0]).toMatchObject({
      id: orderId,
      total: { amount_minor: '700', currency_code: 'RUB' },
    });
  });

  it('returns zeros and no chart buckets for an empty period at local midnight', async () => {
    const query = fakeQuery({
      summary: {
        current_revenue_minor: '0',
        previous_revenue_minor: '0',
        current_orders: 0,
        previous_orders: 0,
      },
      customers: { current_customers: 0, previous_customers: 0 },
    });
    const { service } = harness(query, () => new Date('2026-09-06T00:00:00.000Z'));

    const result = await runWithRequestContext(context(dashboardPermissions()), () =>
      service.get(defaultQuery),
    );

    expect(result.series).toEqual([]);
    expect(result.metrics.revenue.current.amount_minor).toBe('0');
    expect(result.metrics.average_order.current.amount_minor).toBe('0');
    expect(query.mock.calls.some(([sql]) => String(sql).includes('dashboard:series'))).toBe(false);
  });

  it('rejects an over-limit request before running aggregate queries', async () => {
    const query = fakeQuery();
    const { service } = harness(query, () => new Date('2026-01-20T12:00:00.000Z'), {
      maxPeriodDays: 7,
      maxChartPoints: 96,
      maxPageSize: 50,
    });

    let rejected: unknown;
    try {
      await runWithRequestContext(context(dashboardPermissions()), () =>
        service.get({ ...defaultQuery, period: 'month' }),
      );
    } catch (error: unknown) {
      rejected = error;
    }

    expect(rejected).toBeInstanceOf(ValidationError);
    expect((rejected as ValidationError).details).toEqual({
      field: 'period',
      reason: 'period_too_long',
    });
    expect(query.mock.calls.some(([sql]) => String(sql).includes('dashboard:summary'))).toBe(false);
  });

  it('fails closed before opening the database when either permission is missing', async () => {
    const { service, connect } = harness(fakeQuery());

    await expect(
      runWithRequestContext(context([permission('orders:read')]), () => service.get(defaultQuery)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects a forged cursor before opening the database', async () => {
    const { service, connect } = harness(fakeQuery());
    const cursorRes = encodeCursor(branchId, cursorSecret);
    expect(cursorRes.ok).toBe(true);
    if (!cursorRes.ok) throw cursorRes.error;
    const cursor = cursorRes.value;
    const forged = `${cursor.slice(0, -1)}${cursor.endsWith('A') ? 'B' : 'A'}`;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context(dashboardPermissions()), () =>
        service.get({ ...defaultQuery, branchCursor: forged as typeof cursor }),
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
    const { service, connect } = harness(fakeQuery());
    const foreignRes = encodeCursor(branchId, 'different-secret-key-at-least-32-chars!!');
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    for (const param of ['branchCursor', 'recentCursor'] as const) {
      let caughtError: unknown;
      try {
        await runWithRequestContext(context(dashboardPermissions()), () =>
          service.get({ ...defaultQuery, [param]: foreignRes.value }),
        );
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(ValidationError);
      expect((caughtError as ValidationError).details).toEqual({
        field: 'cursor',
        reason: 'forged_cursor',
      });
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects corrupted cursors (empty, truncated, extra delimiter) before opening the database', async () => {
    const { service, connect } = harness(fakeQuery());
    const validRes = encodeCursor(branchId, cursorSecret);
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
        await runWithRequestContext(context(dashboardPermissions()), () =>
          service.get({ ...defaultQuery, branchCursor: badCursor as unknown as typeof valid }),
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

  it('successful path: accepts valid branchCursor and recentCursor and does not leak field, reason, or cursor secrets', async () => {
    const branchCursorRes = encodeCursor(branchId, cursorSecret);
    expect(branchCursorRes.ok).toBe(true);
    if (!branchCursorRes.ok) throw branchCursorRes.error;

    const recentCursorRes = encodeCursor(orderId, cursorSecret);
    expect(recentCursorRes.ok).toBe(true);
    if (!recentCursorRes.ok) throw recentCursorRes.error;

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('dashboard:branch-anchor')) {
        return { rows: [{ id: branchId, current_revenue_minor: '100', name: 'Main' }], rowCount: 1 };
      }
      if (sql.includes('dashboard:recent-anchor')) {
        return { rows: [{ id: orderId, created_at: new Date('2026-09-06T10:00:00.000Z') }], rowCount: 1 };
      }
      return fakeQuery()(sql);
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(context(dashboardPermissions()), () =>
      service.get({
        ...defaultQuery,
        branchCursor: branchCursorRes.value,
        recentCursor: recentCursorRes.value,
      }),
    );

    expect(result).not.toHaveProperty('field');
    expect(result).not.toHaveProperty('reason');
    expect(result.branches).not.toHaveProperty('field');
    expect(result.recent_orders).not.toHaveProperty('field');
  });

  it('re-throws ValidationError with field and reason when branchLimit is invalid (FND-API-22-AMEND)', async () => {
    const { service } = harness(
      fakeQuery({
        branches: [
          {
            id: branchId,
            name: 'Main',
            current_revenue_minor: '100',
            previous_revenue_minor: '50',
            current_orders: 1,
            previous_orders: 1,
          },
        ],
      }),
    );

    let caughtError: unknown;
    try {
      await runWithRequestContext(context(dashboardPermissions()), () =>
        service.get({ ...defaultQuery, branchLimit: -1 as unknown as number }),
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
    const { service } = harness(
      fakeQuery({
        branches: [
          {
            id: branchId,
            name: 'Main',
            current_revenue_minor: '100',
            previous_revenue_minor: '50',
            current_orders: 1,
            previous_orders: 1,
          },
        ],
      }),
    );

    const spy = vi
      .spyOn(core, 'buildPage')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context(dashboardPermissions()), () =>
        service.get(defaultQuery),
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
    expect(caughtError).not.toHaveProperty('branches');
    expect(caughtError).not.toHaveProperty('items');
    expect(caughtError).not.toHaveProperty('hasMore');
    expect((caughtError as Record<string, unknown>).field).toBeUndefined();
    expect((caughtError as Record<string, unknown>).reason).toBeUndefined();
    expect((caughtError as Record<string, unknown>).details).toBeUndefined();
  });

  it('throws generic paging_failed Error and does not leak internal error details when decodeCursor fails internally', async () => {
    const branchCursorRes = encodeCursor(branchId, cursorSecret);
    expect(branchCursorRes.ok).toBe(true);
    if (!branchCursorRes.ok) throw branchCursorRes.error;

    const { service } = harness(fakeQuery());

    const spy = vi
      .spyOn(core, 'decodeCursor')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context(dashboardPermissions()), () =>
        service.get({ ...defaultQuery, branchCursor: branchCursorRes.value }),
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
