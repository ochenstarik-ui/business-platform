import { describe, expect, it, vi } from 'vitest';

import { assertUlid } from '@krona/core';

import { runWithRequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

describe('ApplicationTransaction', () => {
  it('sets transaction-local RLS context before running the use case', async () => {
    const query = vi.fn(async (_sql: string, _parameters?: readonly unknown[]) => undefined);
    const client: TransactionClient = { query, release: vi.fn() };
    const transaction = new ApplicationTransaction({ connect: async () => client });
    const result = await runWithRequestContext(
      {
        tenantId: assertUlid('01J00000000000000000000000'),
        userId: assertUlid('01J00000000000000000000001'),
        roles: [],
        permissions: [],
        locale: 'en-US',
        requestId: 'request-1',
      },
      () => transaction.execute(async () => 'done'),
    );
    expect(result).toBe('done');
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      'COMMIT',
    ]);
  });
});
