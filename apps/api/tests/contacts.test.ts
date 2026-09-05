import { describe, expect, it, vi } from 'vitest';

import { assertUlid, encodeCursor, NotFoundError, permission, ValidationError } from '@krona/core';

import {
  ContactsService,
  parseContactListOptions,
  type ContactListOptions,
} from '../src/contacts.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'contact-test-cursor-secret-at-least-32-bytes';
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

function row(id: string, firstName: string) {
  return {
    id,
    company_id: null,
    first_name: firstName,
    last_name: 'Contact',
    email: `${firstName.toLowerCase()}@example.test`,
    phone: null,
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
    service: new ContactsService(
      new ApplicationTransaction({ connect }),
      cursorSecret,
      () => newId,
    ),
  };
}

const defaultList: ContactListOptions = {
  limit: 2,
  sort: { field: 'id', direction: 'asc' },
};

describe('contact list query parsing', () => {
  it('builds core sort/filter specs only after runtime whitelist checks', () => {
    expect(
      parseContactListOptions(
        new URLSearchParams(
          'sort=last_name&direction=desc&filter_field=email&filter_op=contains&filter_value=example&per_page=20',
        ),
      ),
    ).toMatchObject({
      limit: 20,
      sort: { field: 'last_name', direction: 'desc' },
      filter: { field: 'email', op: 'contains', value: 'example' },
    });
  });

  it('rejects a sort field outside the whitelist instead of ignoring it', () => {
    expect(() => parseContactListOptions(new URLSearchParams('sort=tenant_id'))).toThrowError(
      ValidationError,
    );
    try {
      parseContactListOptions(new URLSearchParams('sort=tenant_id'));
    } catch (error: unknown) {
      expect((error as ValidationError).details).toEqual({
        field: 'sort',
        reason: 'field_not_allowed',
      });
    }
  });
});

describe('ContactsService', () => {
  it('handles the exact page boundary and over-fetches one row for the next cursor', async () => {
    const exact = harness(
      vi.fn(async (sql: string) =>
        sql.includes('FROM contacts')
          ? { rows: [row(firstId, 'Ada'), row(secondId, 'Grace')], rowCount: 2 }
          : { rows: [], rowCount: null },
      ),
    );
    const exactPage = await runWithRequestContext(context([permission('contacts:read')]), () =>
      exact.service.list(defaultList),
    );
    expect(exactPage).toMatchObject({ hasMore: false, nextCursor: null });
    expect(exactPage.items).toHaveLength(2);

    const overflow = harness(
      vi.fn(async (sql: string) =>
        sql.includes('FROM contacts')
          ? {
              rows: [row(firstId, 'Ada'), row(secondId, 'Grace'), row(thirdId, 'Linus')],
              rowCount: 3,
            }
          : { rows: [], rowCount: null },
      ),
    );
    const overflowPage = await runWithRequestContext(context([permission('contacts:read')]), () =>
      overflow.service.list(defaultList),
    );
    expect(overflowPage.items.map((contact) => contact.id)).toEqual([firstId, secondId]);
    expect(overflowPage.hasMore).toBe(true);
    expect(overflowPage.nextCursor).toBe(encodeCursor(secondId, cursorSecret));
  });

  it('returns validation error for a forged cursor before opening the database', async () => {
    const { service, connect } = harness(vi.fn());
    const valid = encodeCursor(firstId, cursorSecret);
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
      runWithRequestContext(context([]), () =>
        service.create({ first_name: 'Ada', last_name: 'Lovelace' }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('rolls back the contact insert when its audit append fails', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO contacts')) {
        return { rows: [row(newId, 'Ada')], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO audit_log')) throw new Error('audit unavailable');
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    await expect(
      runWithRequestContext(context([permission('contacts:write')]), () =>
        service.create({ first_name: 'Ada', last_name: 'Lovelace' }),
      ),
    ).rejects.toThrow('audit unavailable');
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      expect.stringContaining('INSERT INTO contacts'),
      expect.stringContaining('INSERT INTO audit_log'),
      'ROLLBACK',
    ]);
  });
});
