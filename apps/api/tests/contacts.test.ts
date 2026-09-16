import { describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import { assertUlid, encodeCursor, err, NotFoundError, permission, ValidationError } from '@krona/core';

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

function row(id: string, firstName: string, companyId: string | null = null) {
  return {
    id,
    company_id: companyId,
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

  it('rejects a sort direction outside the allowlist', () => {
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=last_name&direction=invalid')),
    ).toThrowError(ValidationError);
    let caughtError: unknown;
    try {
      parseContactListOptions(new URLSearchParams('sort=last_name&direction=invalid'));
    } catch (error: unknown) {
      caughtError = error;
    }
    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details?.reason).toBe('invalid_direction');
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
    const secondCursor = encodeCursor(secondId, cursorSecret);
    expect(secondCursor.ok).toBe(true);
    if (!secondCursor.ok) throw secondCursor.error;
    expect(overflowPage.nextCursor).toBe(secondCursor.value);
  });

  it('returns validation error for a forged cursor before opening the database', async () => {
    const { service, connect } = harness(vi.fn());
    const validRes = encodeCursor(firstId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;
    const valid = validRes.value;
    const forged = `${valid.slice(0, -1)}${valid.endsWith('A') ? 'B' : 'A'}`;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list({ ...defaultList, cursor: forged as typeof valid }),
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
    const { service, connect } = harness(vi.fn());
    const foreignRes = encodeCursor(firstId, 'different-secret-key-at-least-32-chars!!');
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list({ ...defaultList, cursor: foreignRes.value }),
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
    const validRes = encodeCursor(firstId, cursorSecret);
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
        await runWithRequestContext(context([permission('contacts:read')]), () =>
          service.list({ ...defaultList, cursor: badCursor as unknown as typeof valid }),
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
    const validRes = encodeCursor(firstId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(secondId, 'Grace'), row(thirdId, 'Linus')],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ ...defaultList, cursor: validRes.value }),
    );

    expect(page.items.map((c) => c.id)).toEqual([secondId, thirdId]);
    expect(page).not.toHaveProperty('field');
    expect(page).not.toHaveProperty('reason');
    for (const item of page.items) {
      expect(item).not.toHaveProperty('field');
      expect(item).not.toHaveProperty('reason');
    }
  });

  it('uses the normal cursor query while constraining a company contact list', async () => {
    const companyId = assertUlid('01J00000000000000000000020');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM companies')) return { rows: [{ id: companyId }], rowCount: 1 };
      if (sql.includes('FROM contacts')) {
        return { rows: [row(firstId, 'Ada', companyId)], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.listForCompany(companyId, defaultList),
    );

    expect(page.items.map((contact) => contact.id)).toEqual([firstId]);
    const listCall = query.mock.calls.find(
      ([sql]) => sql.includes('FROM contacts') && sql.includes('ORDER BY'),
    );
    expect(listCall?.[0]).toContain('company_id = $1');
    expect(listCall?.[1]).toEqual([companyId, 3]);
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

  it('locks an active same-tenant company before linking a new contact', async () => {
    const companyId = assertUlid('01J00000000000000000000020');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT id FROM companies')) {
        return { rows: [{ id: companyId }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO contacts')) {
        return { rows: [row(newId, 'Ada', companyId)], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const contact = await runWithRequestContext(context([permission('contacts:write')]), () =>
      service.create({
        company_id: companyId,
        first_name: 'Ada',
        last_name: 'Lovelace',
      }),
    );

    expect(contact.company_id).toBe(companyId);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      expect.stringContaining("set_config('app.tenant_id', $1, true)"),
      expect.stringContaining('FOR KEY SHARE'),
      expect.stringContaining('INSERT INTO contacts'),
      expect.stringContaining('INSERT INTO audit_log'),
      'COMMIT',
    ]);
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

  it('re-throws ValidationError with field and reason when limit is invalid (FND-API-22-AMEND)', async () => {
    const query = vi.fn(async (sql: string) =>
      sql.includes('FROM contacts')
        ? { rows: [row(firstId, 'Ada'), row(secondId, 'Grace')], rowCount: 2 }
        : { rows: [], rowCount: null },
    );
    const { service } = harness(query);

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
    const query = vi.fn(async (sql: string) =>
      sql.includes('FROM contacts')
        ? { rows: [row(firstId, 'Ada'), row(secondId, 'Grace')], rowCount: 2 }
        : { rows: [], rowCount: null },
    );
    const { service } = harness(query);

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

  it('throws generic paging_failed Error and does not leak internal error details when decodeCursor fails internally', async () => {
    const validRes = encodeCursor(firstId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;

    const { service } = harness(vi.fn());

    const spy = vi
      .spyOn(core, 'decodeCursor')
      .mockReturnValueOnce(err(new Error('internal secret or signature breakdown') as unknown as ValidationError));

    let caughtError: unknown;
    try {
      await runWithRequestContext(context([permission('contacts:read')]), () =>
        service.list({ ...defaultList, cursor: validRes.value }),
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

describe('ContactsService - FND-CFG-28 contacts query validation and pagination', () => {
  it('rejects sort direction outside the allowlist in parseContactListOptions', () => {
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=last_name&direction=invalid')),
    ).toThrowError(ValidationError);
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=last_name&direction=desc;DROP')),
    ).toThrowError(ValidationError);
  });

  it('rejects column names outside the whitelist in parseContactListOptions', () => {
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=unwhitelisted_column')),
    ).toThrowError(ValidationError);
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=password')),
    ).toThrowError(ValidationError);
    expect(() =>
      parseContactListOptions(new URLSearchParams('sort=first_name;--')),
    ).toThrowError(ValidationError);
  });

  it('enforces tenant isolation in transaction session during listing', async () => {
    const customTenantId = assertUlid('01J00000000000000000000099');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM contacts')) {
        return { rows: [row(firstId, 'Ada')], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    await runWithRequestContext(
      { ...context([permission('contacts:read')]), tenantId: customTenantId },
      () => service.list(defaultList),
    );

    const setConfigCall = query.mock.calls.find(([sql]) =>
      sql.includes("set_config('app.tenant_id'"),
    );
    if (!setConfigCall) throw new Error('set_config tenant call was not executed');
    expect(setConfigCall[1]?.[0]).toBe(customTenantId);
    expect(setConfigCall[1]?.[0]).not.toBe(tenantId);
  });

  it('requests strictly limit + 1 rows from database and correctly calculates hasMore and nextCursor', async () => {
    const testLimit = 5;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM contacts')) {
        return {
          rows: [
            row(assertUlid('01J00000000000000000000010'), 'User1'),
            row(assertUlid('01J00000000000000000000011'), 'User2'),
            row(assertUlid('01J00000000000000000000012'), 'User3'),
            row(assertUlid('01J00000000000000000000013'), 'User4'),
            row(assertUlid('01J00000000000000000000014'), 'User5'),
            row(assertUlid('01J00000000000000000000015'), 'User6'),
          ],
          rowCount: 6,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: testLimit, sort: { field: 'id', direction: 'asc' } }),
    );

    const listCall = query.mock.calls.find(([sql]) => sql.includes('FROM contacts'));
    if (!listCall) throw new Error('Contacts query was not executed');
    const [sql, params] = listCall;
    const queryParams = params ?? [];

    const hasLimitSixInParams = queryParams.includes(6);
    const hasLimitSixInSql = /\bLIMIT\s+6\b/i.test(sql);
    expect(hasLimitSixInParams || hasLimitSixInSql).toBe(true);
    expect(queryParams).not.toContain(5);

    expect(page.items).toHaveLength(testLimit);
    expect(page.hasMore).toBe(true);
    const expectedCursor = encodeCursor(assertUlid('01J00000000000000000000014'), cursorSecret);
    if (!expectedCursor.ok) throw expectedCursor.error;
    expect(page.nextCursor).toBe(expectedCursor.value);
  });

  it('handles exactly limit rows without off-by-one hasMore', async () => {
    const testLimit = 3;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM contacts')) {
        return {
          rows: [
            row(firstId, 'Ada'),
            row(secondId, 'Grace'),
            row(thirdId, 'Linus'),
          ],
          rowCount: 3,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: testLimit, sort: { field: 'id', direction: 'asc' } }),
    );

    expect(page.items).toHaveLength(3);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });
});

describe('ContactsService - FND-CFG-29 cursor pagination with desc direction', () => {
  it('fetches first page with descending order, over-fetches limit + 1 rows, and correctly computes hasMore and nextCursor', async () => {
    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(thirdId, 'Linus'), row(secondId, 'Grace'), row(firstId, 'Ada')],
          rowCount: 3,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: 2, sort: { field: 'id', direction: 'desc' } }),
    );

    const listQuery = queries.find((q) => q.sql.includes('FROM contacts'));
    if (!listQuery) throw new Error('List query was not executed');

    expect(listQuery.sql).toMatch(/ORDER BY id desc, id desc/i);
    expect(listQuery.parameters).toContain(3);
    expect(listQuery.parameters).not.toContain(2);
    expect(listQuery.sql).not.toContain('<');
    expect(listQuery.sql).not.toContain('>');

    expect(page.items.map((c) => c.id)).toEqual([thirdId, secondId]);
    expect(page.hasMore).toBe(true);
    const expectedCursor = encodeCursor(secondId, cursorSecret);
    if (!expectedCursor.ok) throw expectedCursor.error;
    expect(page.nextCursor).toBe(expectedCursor.value);
  });

  it('fetches next page with cursor in descending order, using < comparator in tuple comparison', async () => {
    const validCursor = encodeCursor(secondId, cursorSecret);
    if (!validCursor.ok) throw validCursor.error;

    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('WHERE id = $1')) {
        return {
          rows: [row(secondId, 'Grace')],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(firstId, 'Ada')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: 2, sort: { field: 'id', direction: 'desc' }, cursor: validCursor.value }),
    );

    const anchorQuery = queries.find((q) => q.sql.includes('WHERE id = $1'));
    if (!anchorQuery) throw new Error('Anchor query was not executed');
    expect(anchorQuery.parameters).toEqual([secondId]);

    const pageQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('ORDER BY'),
    );
    if (!pageQuery) throw new Error('Page query was not executed');

    expect(pageQuery.sql).toMatch(/\(id,\s*id\)\s*<\s*\(\$1,\s*\$2\)/);
    expect(pageQuery.sql).not.toMatch(/\(id,\s*id\)\s*>\s*\(\$1,\s*\$2\)/);
    expect(pageQuery.sql).toMatch(/ORDER BY id desc, id desc/i);
    expect(pageQuery.parameters).toEqual([secondId, secondId, 3]);

    expect(page.items.map((c) => c.id)).toEqual([firstId]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('fetches next page with cursor in ascending order, using > comparator in tuple comparison', async () => {
    const validCursor = encodeCursor(firstId, cursorSecret);
    if (!validCursor.ok) throw validCursor.error;

    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('WHERE id = $1')) {
        return {
          rows: [row(firstId, 'Ada')],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(secondId, 'Grace'), row(thirdId, 'Linus')],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: 2, sort: { field: 'id', direction: 'asc' }, cursor: validCursor.value }),
    );

    const pageQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('ORDER BY'),
    );
    if (!pageQuery) throw new Error('Page query was not executed');

    expect(pageQuery.sql).toMatch(/\(id,\s*id\)\s*>\s*\(\$1,\s*\$2\)/);
    expect(pageQuery.sql).not.toMatch(/\(id,\s*id\)\s*<\s*\(\$1,\s*\$2\)/);
    expect(pageQuery.sql).toMatch(/ORDER BY id asc, id asc/i);
    expect(pageQuery.parameters).toEqual([firstId, firstId, 3]);

    expect(page.items.map((c) => c.id)).toEqual([secondId, thirdId]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('handles descending cursor pagination for nullable field wrapped in COALESCE (email)', async () => {
    const validCursor = encodeCursor(thirdId, cursorSecret);
    if (!validCursor.ok) throw validCursor.error;

    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('WHERE id = $1')) {
        return {
          rows: [row(thirdId, 'Linus')],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(secondId, 'Grace'), row(firstId, 'Ada')],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: 2, sort: { field: 'email', direction: 'desc' }, cursor: validCursor.value }),
    );

    const pageQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('ORDER BY'),
    );
    if (!pageQuery) throw new Error('Page query was not executed');

    expect(pageQuery.sql).toContain("(COALESCE(email, ''), id) < (COALESCE($1::text, ''), $2)");
    expect(pageQuery.sql).not.toContain("(COALESCE(email, ''), id) > (COALESCE($1::text, ''), $2)");
    expect(pageQuery.sql).toMatch(/ORDER BY COALESCE\(email,\s*''\)\s+desc,\s+id\s+desc/i);
    expect(pageQuery.parameters).toEqual(['linus@example.test', thirdId, 3]);

    expect(page.items.map((c) => c.id)).toEqual([secondId, firstId]);
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('handles descending cursor pagination for nullable field with null anchor value', async () => {
    const validCursor = encodeCursor(secondId, cursorSecret);
    if (!validCursor.ok) throw validCursor.error;

    const nullEmailRow = { ...row(secondId, 'Grace'), email: null };
    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('WHERE id = $1')) {
        return {
          rows: [nullEmailRow],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(firstId, 'Ada')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.list({ limit: 2, sort: { field: 'email', direction: 'desc' }, cursor: validCursor.value }),
    );

    const pageQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('ORDER BY'),
    );
    if (!pageQuery) throw new Error('Page query was not executed');

    expect(pageQuery.sql).toContain("(COALESCE(email, ''), id) < (COALESCE($1::text, ''), $2)");
    expect(pageQuery.parameters).toEqual([null, secondId, 3]);
    expect(page.items.map((c) => c.id)).toEqual([firstId]);
  });

  it('enforces company scope in both anchor query and list query during descending cursor pagination', async () => {
    const companyId = assertUlid('01J00000000000000000000020');
    const validCursor = encodeCursor(secondId, cursorSecret);
    if (!validCursor.ok) throw validCursor.error;

    const queries: { sql: string; parameters?: readonly unknown[] }[] = [];
    const query = vi.fn(async (sql: string, parameters?: readonly unknown[]) => {
      queries.push({ sql, parameters });
      if (sql.includes('FROM companies')) {
        return { rows: [{ id: companyId }], rowCount: 1 };
      }
      if (sql.includes('WHERE id = $1')) {
        return {
          rows: [row(secondId, 'Grace', companyId)],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM contacts')) {
        return {
          rows: [row(firstId, 'Ada', companyId)],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(context([permission('contacts:read')]), () =>
      service.listForCompany(companyId, {
        limit: 2,
        sort: { field: 'id', direction: 'desc' },
        cursor: validCursor.value,
      }),
    );

    const anchorQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('WHERE id = $1'),
    );
    if (!anchorQuery) throw new Error('Anchor query was not executed');
    expect(anchorQuery.sql).toContain('company_id = $2');
    expect(anchorQuery.parameters).toEqual([secondId, companyId]);

    const pageQuery = queries.find(
      (q) => q.sql.includes('FROM contacts') && q.sql.includes('ORDER BY'),
    );
    if (!pageQuery) throw new Error('Page query was not executed');
    expect(pageQuery.sql).toContain('company_id = $1');
    expect(pageQuery.sql).toMatch(/\(id,\s*id\)\s*<\s*\(\$2,\s*\$3\)/);
    expect(pageQuery.sql).toMatch(/ORDER BY id desc, id desc/i);
    expect(pageQuery.parameters).toEqual([companyId, secondId, secondId, 3]);

    expect(page.items.map((c) => c.id)).toEqual([firstId]);
    expect(page.hasMore).toBe(false);
  });
});

