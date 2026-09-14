import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  ConflictError,
  encodeCursor,
  err,
  NotFoundError,
  permission,
  ValidationError,
} from '@krona/core';

import {
  CompaniesService,
  parseCompanyListOptions,
  type CompanyListOptions,
} from '../src/companies.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'company-test-cursor-secret-at-least-32-bytes';
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const firstId = assertUlid('01J00000000000000000000010');
const secondId = assertUlid('01J00000000000000000000011');
const thirdId = assertUlid('01J00000000000000000000012');
const newId = assertUlid('01J00000000000000000000013');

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

function row(id: string, name: string) {
  return {
    id,
    name,
    tax_number: null,
    custom_fields: {},
    created_at: new Date('2026-09-05T12:00:00.000Z'),
    updated_at: new Date('2026-09-05T12:00:00.000Z'),
  };
}

function harness(query: TransactionClient['query']) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  return {
    connect,
    service: new CompaniesService(
      new ApplicationTransaction({ connect }),
      cursorSecret,
      () => newId,
    ),
  };
}

const defaultList: CompanyListOptions = {
  limit: 2,
  sort: { field: 'id', direction: 'asc' },
};

describe('company list query parsing', () => {
  it('builds core sort/filter specs only after runtime whitelist checks', () => {
    expect(
      parseCompanyListOptions(
        new URLSearchParams(
          'sort=name&direction=desc&filter_field=tax_number&filter_op=contains&filter_value=77&per_page=20',
        ),
      ),
    ).toMatchObject({
      limit: 20,
      sort: { field: 'name', direction: 'desc' },
      filter: { field: 'tax_number', op: 'contains', value: '77' },
    });
  });

  it('rejects fields outside the whitelist and offset pages', () => {
    expect(() => parseCompanyListOptions(new URLSearchParams('sort=tenant_id'))).toThrowError(
      ValidationError,
    );
    expect(() => parseCompanyListOptions(new URLSearchParams('page=2'))).toThrowError(
      ValidationError,
    );
  });
});

describe('CompaniesService', () => {
  it('over-fetches one row and seals the final returned id into the next cursor', async () => {
    const { service } = harness(
      vi.fn(async (sql: string) =>
        sql.includes('FROM companies')
          ? {
              rows: [row(firstId, 'Ada'), row(secondId, 'Grace'), row(thirdId, 'Linus')],
              rowCount: 3,
            }
          : { rows: [], rowCount: null },
      ),
    );

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list(defaultList),
    );

    expect(page.items.map((company) => company.id)).toEqual([firstId, secondId]);
    expect(page.hasMore).toBe(true);
    const secondCursor = encodeCursor(secondId, cursorSecret);
    expect(secondCursor.ok).toBe(true);
    if (!secondCursor.ok) throw secondCursor.error;
    expect(page.nextCursor).toBe(secondCursor.value);
  });

  it('rejects a forged cursor before opening the database', async () => {
    const { service, connect } = harness(vi.fn());
    const validRes = encodeCursor(firstId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;
    const valid = validRes.value;
    const forged = `${valid.slice(0, -1)}${valid.endsWith('A') ? 'B' : 'A'}`;

    await expect(
      runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list({ ...defaultList, cursor: forged as typeof valid }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('denies reads and writes before opening a database connection', async () => {
    const { service, connect } = harness(vi.fn());

    await expect(
      runWithRequestContext(context([]), () => service.list(defaultList)),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      runWithRequestContext(context([]), () => service.create({ name: 'Krona' })),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects deletion while an active contact is linked and rolls back without auditing', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM companies') && sql.includes('FOR UPDATE')) {
        return { rows: [row(firstId, 'Krona')], rowCount: 1 };
      }
      if (sql.includes('SELECT id FROM contacts')) {
        return { rows: [{ id: secondId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    await expect(
      runWithRequestContext(context([permission('contacts:write')]), () => service.delete(firstId)),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      expect.stringContaining('FROM companies'),
      expect.stringContaining('SELECT id FROM contacts'),
      'ROLLBACK',
    ]);
  });

  it('re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)', async () => {
    const { service } = harness(
      vi.fn(async (sql: string) =>
        sql.includes('FROM companies')
          ? {
              rows: [row(firstId, 'Ada'), row(secondId, 'Grace')],
              rowCount: 2,
            }
          : { rows: [], rowCount: null },
      ),
    );

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list({ ...defaultList, limit: -1 as unknown as number }),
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
      vi.fn(async (sql: string) =>
        sql.includes('FROM companies')
          ? {
              rows: [row(firstId, 'Ada'), row(secondId, 'Grace')],
              rowCount: 2,
            }
          : { rows: [], rowCount: null },
      ),
    );

    const spy = vi
      .spyOn(core, 'buildPage')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list(defaultList),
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
});
