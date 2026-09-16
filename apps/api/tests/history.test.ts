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
    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('FROM audit_log')) {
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

    const auditQueries = queries.filter((q) => q.sql.includes('audit_log'));
    expect(auditQueries).toHaveLength(1);
    expect(auditQueries[0].sql).toContain('FROM audit_log');
    expect(auditQueries[0].sql).toContain('tenant_id = $1');
    expect(auditQueries[0].sql).toContain('target_type = $2');
    expect(auditQueries[0].sql).toContain('ORDER BY occurred_at DESC, id DESC');
    expect(auditQueries[0].parameters?.slice(0, 3)).toEqual([tenantId, 'contact', entityId]);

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
    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('FROM audit_log')) {
        return { rows: [overflow, { ...overflow, id: secondEventId }], rowCount: 2 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('company', entityId, { limit: 1 }),
    );

    const auditQueries = queries.filter((q) => q.sql.includes('audit_log'));
    expect(auditQueries).toHaveLength(1);
    expect(auditQueries[0].sql).toContain('FROM audit_log');
    expect(auditQueries[0].sql).toContain('tenant_id = $1');
    expect(auditQueries[0].sql).toContain('target_type = $2');
    expect(auditQueries[0].sql).toContain('ORDER BY occurred_at DESC, id DESC');
    expect(auditQueries[0].parameters?.slice(0, 3)).toEqual([tenantId, 'company', entityId]);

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

  it('sorts field names strictly by UTF-16 code units (< / >) and not by locale collation (FND-API-26)', async () => {
    // In code units: 'Z' (90) < 'a' (97) < 'а' (1072) < 'е' (1077) < 'ж' (1078) < 'ё' (1105)
    // In locale collation:
    //   - English: 'a' precedes 'Z'
    //   - Russian: 'ё' precedes 'ж', Cyrillic precedes Latin ('а' precedes 'Z')
    const testFields = ['ё', 'a', 'ж', 'Z', 'а', 'е'];
    const testRow = row(firstEventId, 'contact.updated', '2026-09-06T10:00:00.000Z', {
      changes: testFields.map((field) => ({
        field,
        from: { kind: 'absent' },
        to: { kind: 'value', value: `val_${field}` },
      })),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return { rows: [testRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('contact', entityId, { limit: 10 }),
    );

    expect(page.items.map((item) => item.field)).toEqual(['Z', 'a', 'а', 'е', 'ж', 'ё']);

    // Also verify with prefixed field names
    const prefixedFields = ['field_ё', 'field_a', 'field_ж', 'field_Z', 'field_а', 'field_е'];
    const prefixedRow = row(firstEventId, 'contact.updated', '2026-09-06T10:00:00.000Z', {
      changes: prefixedFields.map((field) => ({
        field,
        from: { kind: 'absent' },
        to: { kind: 'value', value: `val_${field}` },
      })),
    });
    const queryPrefixed = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return { rows: [prefixedRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service: servicePrefixed } = harness(queryPrefixed);

    const pagePrefixed = await runWithRequestContext(context, () =>
      servicePrefixed.list('contact', entityId, { limit: 10 }),
    );

    expect(pagePrefixed.items.map((item) => item.field)).toEqual([
      'field_Z',
      'field_a',
      'field_а',
      'field_е',
      'field_ж',
      'field_ё',
    ]);
  });

  it('preserves relative order of other items when equal keys are present (FND-API-26)', async () => {
    // Input changes containing duplicate fields with different values
    const duplicateRow = row(firstEventId, 'contact.updated', '2026-09-06T10:00:00.000Z', {
      changes: [
        { field: 'field_ё', from: { kind: 'absent' }, to: { kind: 'value', value: 'yo' } },
        { field: 'field_dup', from: { kind: 'absent' }, to: { kind: 'value', value: 'dup1' } },
        { field: 'field_a', from: { kind: 'absent' }, to: { kind: 'value', value: 'a' } },
        { field: 'field_dup', from: { kind: 'absent' }, to: { kind: 'value', value: 'dup2' } },
        { field: 'field_Z', from: { kind: 'absent' }, to: { kind: 'value', value: 'Z' } },
        { field: 'field_е', from: { kind: 'absent' }, to: { kind: 'value', value: 'e' } },
      ],
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return { rows: [duplicateRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('contact', entityId, { limit: 10 }),
    );

    expect(page.items.map((item) => item.field)).toEqual([
      'field_Z',
      'field_a',
      'field_dup',
      'field_dup',
      'field_е',
      'field_ё',
    ]);
    // The relative order of non-duplicate keys (field_Z, field_a, field_е, field_ё) is intact
    const nonDuplicates = page.items
      .filter((item) => item.field !== 'field_dup')
      .map((item) => item.field);
    expect(nonDuplicates).toEqual(['field_Z', 'field_a', 'field_е', 'field_ё']);
  });

  it('preserves sorting priority by occurred_at timestamp and eventId over field names (FND-API-26)', async () => {
    // Newer event has field that sorts alphabetically later in code units
    const newerEvent = row(secondEventId, 'contact.updated', '2026-09-06T12:00:00.000Z', {
      changes: [{ field: 'z_last', from: { kind: 'absent' }, to: { kind: 'value', value: '1' } }],
    });
    // Older event has field that sorts alphabetically earlier in code units
    const olderEvent = row(firstEventId, 'contact.created', '2026-09-06T10:00:00.000Z', {
      changes: [{ field: 'a_first', from: { kind: 'absent' }, to: { kind: 'value', value: '2' } }],
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return { rows: [newerEvent, olderEvent], rowCount: 2 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context, () =>
      service.list('contact', entityId, { limit: 10 }),
    );

    // Event order takes precedence over field name: 'z_last' (from 12:00) comes before 'a_first' (from 10:00)
    expect(page.items.map((item) => [item.eventId, item.field])).toEqual([
      [secondEventId, 'z_last'],
      [firstEventId, 'a_first'],
    ]);

    // When timestamp is identical, eventId takes precedence over field names
    const eventWithHigherId = row(secondEventId, 'contact.updated', '2026-09-06T10:00:00.000Z', {
      changes: [{ field: 'z_field', from: { kind: 'absent' }, to: { kind: 'value', value: '1' } }],
    });
    const eventWithLowerId = row(firstEventId, 'contact.updated', '2026-09-06T10:00:00.000Z', {
      changes: [{ field: 'a_field', from: { kind: 'absent' }, to: { kind: 'value', value: '2' } }],
    });

    const querySameTime = vi.fn(async (sql: string) => {
      if (sql.includes('ORDER BY occurred_at')) {
        return { rows: [eventWithHigherId, eventWithLowerId], rowCount: 2 };
      }
      return { rows: [], rowCount: null };
    });
    const { service: serviceSameTime } = harness(querySameTime);

    const pageSameTime = await runWithRequestContext(context, () =>
      serviceSameTime.list('contact', entityId, { limit: 10 }),
    );

    expect(pageSameTime.items.map((item) => [item.eventId, item.field])).toEqual([
      [secondEventId, 'z_field'],
      [firstEventId, 'a_field'],
    ]);
  });
});
