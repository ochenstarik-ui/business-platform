import { describe, expect, it, vi } from 'vitest';

import { assertUlid, NotFoundError, permission } from '@krona/core';

import { AuthorizedActionExecutor } from '../src/audit.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const targetId = assertUlid('01J00000000000000000000002');
const auditId = assertUlid('01J00000000000000000000003');

function context(
  permissions: RequestContext['permissions'],
  deniedPermissions?: RequestContext['deniedPermissions'],
): RequestContext {
  return {
    tenantId,
    userId,
    roles: [],
    permissions,
    ...(deniedPermissions === undefined ? {} : { deniedPermissions }),
    locale: 'en-US',
    requestId: '01J00000000000000000000004',
  };
}

function harness(
  query = vi.fn(async (_sql: string, _parameters?: readonly unknown[]) => undefined),
) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  return {
    query,
    connect,
    executor: new AuthorizedActionExecutor(new ApplicationTransaction({ connect }), () => auditId),
  };
}

const target = { action: 'order.updated', targetType: 'order', targetId } as const;
const required = permission('orders:update');

describe('AuthorizedActionExecutor', () => {
  it('allows a permitted action and appends actor, target, tenant, time source, and request id', async () => {
    const { executor, query } = harness();
    const result = await runWithRequestContext(context([required]), () =>
      executor.execute(required, target, async (client) => {
        await client.query('UPDATE orders SET status = $1 WHERE id = $2', ['confirmed', targetId]);
        return 'confirmed';
      }),
    );

    expect(result).toBe('confirmed');
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      expect.stringContaining('UPDATE orders'),
      expect.stringContaining('INSERT INTO audit_log'),
      'COMMIT',
    ]);
    expect(query.mock.calls[3]?.[1]).toEqual([
      auditId,
      tenantId,
      userId,
      'order.updated',
      'order',
      targetId,
      '01J00000000000000000000004',
      '{}',
    ]);
  });

  it('serializes a result-derived field-change payload into the same append', async () => {
    const { executor, query } = harness();
    await runWithRequestContext(context([required]), () =>
      executor.execute(
        required,
        {
          ...target,
          payload: (status: string) => ({
            changes: [{ field: 'status', old_value: 'draft', new_value: status }],
          }),
        },
        async () => 'confirmed',
      ),
    );

    expect(JSON.parse(String(query.mock.calls[2]?.[1]?.[7]))).toEqual({
      changes: [{ field: 'status', old_value: 'draft', new_value: 'confirmed' }],
    });
  });

  it('denies before opening a database connection when permission is absent', async () => {
    const { executor, connect } = harness();
    const action = vi.fn(async () => undefined);

    await expect(
      runWithRequestContext(context([]), () => executor.execute(required, target, action)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });

  it('lets an explicit denial override an allowance before database access', async () => {
    const { executor, connect } = harness();

    await expect(
      runWithRequestContext(context([required], [required]), () =>
        executor.execute(required, target, async () => undefined),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('rolls back the business change when the audit append fails', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO audit_log')) throw new Error('audit unavailable');
    });
    const { executor } = harness(query);

    await expect(
      runWithRequestContext(context([required]), () =>
        executor.execute(required, target, async (client) => {
          await client.query('UPDATE orders SET status = $1', ['confirmed']);
        }),
      ),
    ).rejects.toThrow('audit unavailable');
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      expect.stringContaining('UPDATE orders'),
      expect.stringContaining('INSERT INTO audit_log'),
      'ROLLBACK',
    ]);
  });
});
