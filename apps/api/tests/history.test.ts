import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import { assertUlid, encodeCursor, err, permission, ValidationError } from '@krona/core';

import { HistoryService, parseHistoryListOptions, type HistoryEntityType } from '../src/history.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'history-test-cursor-secret-at-least-32-bytes';
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const entityId = assertUlid('01J00000000000000000000002');
const firstEventId = assertUlid('01J00000000000000000000010');
const secondEventId = assertUlid('01J00000000000000000000011');

const context: RequestContext = {
  tenantId,
  userId,
  roles: [],
  permissions: [permission('contacts:read')],
  locale: 'en-US',
  requestId: '01J00000000000000000000003',
};

function row(
  id: string,
  action: string,
  at: string,
  payload: Readonly<Record<string, unknown>>,
  targetType: HistoryEntityType = 'contact',
) {
  return {
    id,
    tenant_id: tenantId,
    actor_user_id: userId,
    action,
    target_type: targetType,
    target_id: entityId,
    request_id: context.requestId,
    occurred_at: new Date(at),
    payload,
  };
}

function harness(query: TransactionClient['query']) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  return {
    connect,
    query,
    service: new HistoryService(new ApplicationTransaction({ connect }), cursorSecret),
  };
}

describe('history list query parsing', () => {
  it('accepts cursor pagination and rejects offsets or unsafe limits', () => {
    expect(parseHistoryListOptions(new URLSearchParams('per_page=25'))).toEqual({ limit: 25 });
    expect(() => parseHistoryListOptions(new URLSearchParams('page=2'))).toThrowError(
      ValidationError,
    );
    expect(() => parseHistoryListOptions(new URLSearchParams('limit=201'))).toThrowError(
      ValidationError,
    );
  });
});

describe('HistoryService', () => {
  it('folds audit payloads through core and preserves absent versus redacted values', async () => {
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      if (sql.includes('ORDER BY occurred_at')) {
        expect(sql).toContain('tenant_id = $1');
        expect(parameters?.slice(0, 3)).toEqual([tenantId, 'contact', entityId]);
        return {
          rows: [
            row(secondEventId, 'contact.updated', '2026-09-06T11:00:00.000Z', {
              changes: [
                {
                  field: 'first_name',
                  from: { kind: 'value', value: 'Ada' },
                  to: { kind: 'value', value: 'Augusta' },
                },
              ],
            }),
            row(firstEventId, 'contact.created', '2026-09-06T10:00:00.000Z', {
              changes: [
                {
                  field: 'first_name',
                  from: { kind: 'absent' },
                  to: { kind: 'value', value: 'Ada' },
                },
                {
                  field: 'email',
                  from: { kind: 'absent' },
                  to: { kind: 'value', value: 'ada@example.test' },
                },
              ],
            }),
          ],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('contact', entityId, { limit: 10 }),
    );

    expect(page).toMatchObject({ hasMore: false, nextCursor: null });
    expect(page.items.map((item) => [item.field, item.eventId])).toEqual([
      ['first_name', secondEventId],
      ['email', firstEventId],
      ['first_name', firstEventId],
    ]);
    expect(page.items[2]).toMatchObject({
      from: { kind: 'absent' },
      to: { kind: 'value', value: 'Ada' },
    });
    expect(page.items[1]).toMatchObject({
      from: { kind: 'redacted' },
      to: { kind: 'redacted' },
    });
    expect(JSON.stringify(page.items)).not.toContain('ada@example.test');
  });

  it('uses the company target on the same query path and seals the last raw event', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      if (sql.includes('ORDER BY occurred_at')) {
        expect(parameters?.slice(0, 3)).toEqual([tenantId, 'company', entityId]);
        return { rows: [overflow, { ...overflow, id: secondEventId }], rowCount: 2 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('company', entityId, { limit: 1 }),
    );
    expect(page.hasMore).toBe(true);
    const expectedCursor = encodeCursor(firstEventId, cursorSecret);
    expect(expectedCursor.ok).toBe(true);
    if (!expectedCursor.ok) throw expectedCursor.error;
    expect(page.nextCursor).toBe(expectedCursor.value);
  });

  it('rejects a forged cursor and missing request context before opening the database', async () => {
    const { service, connect } = harness(vi.fn());
    const cursorRes = encodeCursor(firstEventId, cursorSecret);
    expect(cursorRes.ok).toBe(true);
    if (!cursorRes.ok) throw cursorRes.error;
    const cursor = cursorRes.value;
    const forged = `${cursor.slice(0, -1)}${cursor.endsWith('A') ? 'B' : 'A'}`;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('contact', entityId, { limit: 10, cursor: forged as typeof cursor }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'forged_cursor',
    });
    await expect(service.list('contact', entityId, { limit: 10 })).rejects.toThrow(
      'Request context is not available',
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects a cursor signed with a different key before opening the database', async () => {
    const { service, connect } = harness(vi.fn());
    const foreignRes = encodeCursor(firstEventId, 'different-secret-key-at-least-32-chars!!');
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('contact', entityId, { limit: 10, cursor: foreignRes.value }),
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
    const { service, connect } = harness(vi.fn());
    const validRes = encodeCursor(firstEventId, cursorSecret);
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
        await runWithRequestContext(context, () =>
          service.list('contact', entityId, { limit: 10, cursor: badCursor as unknown as typeof valid }),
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
    const validRes = encodeCursor(firstEventId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const anchorRow = row(firstEventId, 'contact.created', '2026-09-06T10:00:00.000Z', {
      changes: [{ field: 'first_name', from: { kind: 'absent' }, to: { kind: 'value', value: 'Ada' } }],
    });
    const nextRow = row(secondEventId, 'contact.updated', '2026-09-06T11:00:00.000Z', {
      changes: [{ field: 'first_name', from: { kind: 'value', value: 'Ada' }, to: { kind: 'value', value: 'Augusta' } }],
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('AND id = $4')) {
        return { rows: [anchorRow], rowCount: 1 };
      }
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [nextRow],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('contact', entityId, { limit: 10, cursor: validRes.value }),
    );

    expect(page.items).toHaveLength(1);
    expect(page).not.toHaveProperty('reason');
    for (const item of page.items) {
      expect(item).not.toHaveProperty('reason');
    }
    expect(JSON.stringify(page)).not.toContain(cursorSecret);
  });

  it('re-throws ValidationError with field and reason when encodeCursor returns ValidationError (FND-API-22-AMEND)', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [overflow, { ...overflow, id: secondEventId }],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const spy = vi.spyOn(core, 'encodeCursor').mockReturnValueOnce(
      err(new ValidationError({ field: 'cursor', reason: 'invalid_ulid' })),
    );

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('company', entityId, { limit: 1 }),
      );
    } catch (err) {
      caughtError = err;
    } finally {
      spy.mockRestore();
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'cursor',
      reason: 'invalid_ulid',
    });
    expect((caughtError as ValidationError).details?.field).toBe('cursor');
    expect((caughtError as ValidationError).details?.reason).toBe('invalid_ulid');
  });

  it('throws generic paging_failed Error and does not leak internal error details when encodeCursor fails internally', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [overflow, { ...overflow, id: secondEventId }],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const spy = vi.spyOn(core, 'encodeCursor').mockReturnValueOnce(
      err(new Error('internal cursor signing failed') as unknown as ValidationError),
    );

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('company', entityId, { limit: 1 }),
      );
    } catch (err) {
      caughtError = err;
    } finally {
      spy.mockRestore();
    }

    expect(caughtError).toBeInstanceOf(Error);
    expect(caughtError).not.toBeInstanceOf(ValidationError);
    expect((caughtError as Error).message).toBe('paging_failed');
    expect((caughtError as Error).message).not.toContain('signing');
    expect((caughtError as Error).message).not.toContain('cursor');
    expect(caughtError).not.toHaveProperty('items');
    expect(caughtError).not.toHaveProperty('hasMore');
    expect((caughtError as Record<string, unknown>).field).toBeUndefined();
    expect((caughtError as Record<string, unknown>).reason).toBeUndefined();
    expect((caughtError as Record<string, unknown>).details).toBeUndefined();
  });

  it('throws ValidationError with exact field and reason when id in a page row is invalid and not a valid ULID (FND-API-22-AMEND, FND-API-25-AMEND)', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [{ ...overflow, id: 'not-a-valid-ulid' }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('company', entityId, { limit: 1 }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'ulid',
      reason: 'invalid_ulid',
    });
    expect((caughtError as ValidationError).details?.field).toBe('ulid');
    expect((caughtError as ValidationError).details?.reason).toBe('invalid_ulid');

    // Also verify when invalid id is on the second row of a 2-item page
    const queryMulti = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [overflow, { ...overflow, id: 'not-a-valid-ulid' }],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service: serviceMulti } = harness(queryMulti);

    let caughtErrorMulti: unknown;
    try {
      await runWithRequestContext(context, () =>
        serviceMulti.list('company', entityId, { limit: 2 }),
      );
    } catch (err) {
      caughtErrorMulti = err;
    }

    expect(caughtErrorMulti).toBeInstanceOf(ValidationError);
    expect((caughtErrorMulti as ValidationError).details).toEqual({
      field: 'ulid',
      reason: 'invalid_ulid',
    });
    expect((caughtErrorMulti as ValidationError).details?.field).toBe('ulid');
    expect((caughtErrorMulti as ValidationError).details?.reason).toBe('invalid_ulid');
  });

  it('returns page successfully with hasMore: true and cursor built from last page row when invalid id is only in peek row (FND-API-25-AMEND)', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [overflow, { ...overflow, id: 'not-a-valid-ulid' }],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('company', entityId, { limit: 1 }),
    );

    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(1);
    const expectedCursor = encodeCursor(firstEventId, cursorSecret);
    expect(expectedCursor.ok).toBe(true);
    if (!expectedCursor.ok) throw expectedCursor.error;
    expect(page.nextCursor).toBe(expectedCursor.value);
  });

  it('returns page with hasMore: false and nextCursor: null when query returns exactly limit rows without peek row (FND-API-25-AMEND)', async () => {
    const overflow = row(
      firstEventId,
      'company.created',
      '2026-09-06T10:00:00.000Z',
      {
        changes: [
          {
            field: 'name',
            from: { kind: 'absent' },
            to: { kind: 'value', value: 'Krona' },
          },
        ],
      },
      'company',
    );
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return {
          rows: [overflow],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('company', entityId, { limit: 1 }),
    );

    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
    expect(page.items).toHaveLength(1);
  });

  it('throws generic paging_failed Error and does not leak internal error details when decodeCursor fails internally', async () => {
    const validRes = encodeCursor(firstEventId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const { service } = harness(vi.fn());

    const spy = vi
      .spyOn(core, 'decodeCursor')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context, () =>
        service.list('contact', entityId, { limit: 10, cursor: validRes.value }),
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
