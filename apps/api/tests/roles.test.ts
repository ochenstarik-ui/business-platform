import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  ConflictError,
  NotFoundError,
  permission,
  ValidationError,
  type Ulid,
} from '@krona/core';

import * as auth from '../src/authorization.js';
import { ALL_API_PERMISSIONS } from '../src/permissions.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  normalizeRoleName,
  normalizeRolePermissions,
  OWNER_ROLE_NAME,
  parseRoleListOptions,
  READ_ROLES,
  ROLE_FIELDS,
  ROLE_PERMISSIONS,
  RolesService,
  WRITE_ROLES,
  type Role,
} from '../src/roles.js';
import { BUILTIN_ROUTE_ROOTS, createApiServer, isBuiltinRoute } from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const cursorSecret = 'role-test-cursor-secret-at-least-32-bytes!!';
const tenantId = assertUlid('01J00000000000000000000000');
const actorUserId = assertUlid('01J00000000000000000000001');
const ownerRoleId = assertUlid('01J00000000000000000000050');
const adminRoleId = assertUlid('01J00000000000000000000051');
const managerRoleId = assertUlid('01J00000000000000000000052');
const freshRoleId = assertUlid('01J00000000000000000000053');

function buildContext(permissions: RequestContext['permissions']): RequestContext {
  return {
    tenantId,
    userId: actorUserId,
    roles: ['owner'],
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

const writeContext = buildContext([permission('members:read'), permission('members:write')]);
const readOnlyContext = buildContext([permission('members:read')]);
const unauthorizedContext = buildContext([]);

function roleDbRow(
  id: string,
  name: string,
  permissions: readonly string[],
  usage: Partial<{ members_count: number | string; invites_count: number | string }> = {},
) {
  return {
    id,
    name,
    permissions: [...permissions],
    created_at: new Date('2026-09-01T10:00:00.000Z'),
    members_count: usage.members_count ?? 0,
    invites_count: usage.invites_count ?? 0,
  };
}

function harness(query: TransactionClient['query'], createId?: () => Ulid) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new RolesService(transaction, cursorSecret, createId ?? (() => freshRoleId));
  return { connect, client, query, transaction, service };
}

async function catchError(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  return undefined;
}

function sqlOf(query: ReturnType<typeof vi.fn>): string[] {
  return query.mock.calls.map(([sql]) => String(sql));
}

type StoredRole = { id: string; name: string; permissions: string[]; members: number; invites: number };

/**
 * A tiny in-memory stand-in for the roles table: enough for the service's SELECT / INSERT /
 * UPDATE / DELETE statements, so a test asserts on what the service actually did.
 */
function storeHarness(initial: readonly StoredRole[], createId?: () => Ulid) {
  const store: StoredRole[] = initial.map((role) => ({ ...role, permissions: [...role.permissions] }));
  const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    const p = params ?? [];
    if (sql.includes('INSERT INTO audit_log')) return { rows: [], rowCount: 1 };
    if (sql.includes('FROM roles r') && sql.includes('WHERE r.tenant_id = $1 AND r.id = $2')) {
      const rows = store
        .filter((r) => r.id === p[1])
        .map((r) => roleDbRow(r.id, r.name, r.permissions, { members_count: r.members, invites_count: r.invites }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM roles r')) {
      const rows = store.map((r) =>
        roleDbRow(r.id, r.name, r.permissions, { members_count: r.members, invites_count: r.invites }),
      );
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('SELECT id FROM roles WHERE tenant_id = $1 AND name = $2 AND id <> $3')) {
      const rows = store.filter((r) => r.name === p[1] && r.id !== p[2]).map((r) => ({ id: r.id }));
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('SELECT id FROM roles WHERE tenant_id = $1 AND name = $2')) {
      const rows = store.filter((r) => r.name === p[1]).map((r) => ({ id: r.id }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM roles') && sql.includes('FOR UPDATE')) {
      const rows = store.filter((r) => r.id === p[1]).map((r) => roleDbRow(r.id, r.name, r.permissions));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('INSERT INTO roles')) {
      const created: StoredRole = {
        id: String(p[0]),
        name: String(p[2]),
        permissions: [...(p[3] as string[])],
        members: 0,
        invites: 0,
      };
      store.push(created);
      return { rows: [roleDbRow(created.id, created.name, created.permissions)], rowCount: 1 };
    }
    if (sql.includes('UPDATE roles')) {
      const target = store.find((r) => r.id === p[1]);
      if (target === undefined) return { rows: [], rowCount: 0 };
      target.name = String(p[2]);
      target.permissions = [...(p[3] as string[])];
      return { rows: [roleDbRow(target.id, target.name, target.permissions)], rowCount: 1 };
    }
    if (sql.includes('DELETE FROM roles')) {
      const index = store.findIndex((r) => r.id === p[1]);
      if (index !== -1) store.splice(index, 1);
      return { rows: [], rowCount: index === -1 ? 0 : 1 };
    }
    if (sql.includes('AS members_count')) {
      const target = store.find((r) => r.id === p[1]);
      return {
        rows: [{ members_count: String(target?.members ?? 0), invites_count: String(target?.invites ?? 0) }],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });
  return { ...harness(query, createId), store };
}

const OWNER: StoredRole = { id: ownerRoleId, name: 'owner', permissions: [...ALL_API_PERMISSIONS], members: 1, invites: 0 };
const ADMIN: StoredRole = {
  id: adminRoleId,
  name: 'admin',
  permissions: ['contacts:read', 'contacts:write', 'members:read'],
  members: 2,
  invites: 1,
};
const MANAGER: StoredRole = { id: managerRoleId, name: 'Менеджер', permissions: ['contacts:read'], members: 0, invites: 0 };

const servers: ReturnType<typeof createApiServer>[] = [];

function mockRolesService(overrides: Partial<Record<'list' | 'get' | 'create' | 'update' | 'remove', unknown>> = {}) {
  return {
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
    get: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    ...overrides,
  } as unknown as RolesService;
}

async function startTestServer(rolesService: RolesService | null = mockRolesService()) {
  const sessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'owner-token') {
        return { sessionId: '01J00000000000000000000088', context: writeContext };
      }
      if (token === 'readonly-token') {
        return { sessionId: '01J00000000000000000000090', context: readOnlyContext };
      }
      if (token === 'unauthorized-token') {
        return { sessionId: '01J00000000000000000000091', context: unauthorizedContext };
      }
      return null;
    }),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };
  const server = createApiServer({
    readinessCheck: async () => ({ postgres: true, redis: true }),
    sessionService,
    ...(rolesService === null ? {} : { rolesService }),
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
  );
});

describe('ADM-ROLES constants', () => {
  it('exposes the sortable role fields', () => {
    expect(ROLE_FIELDS).toEqual(['id', 'name', 'created_at']);
  });

  it('reads the section with members:read (or organization:read) and writes it with members:write (or organization:write)', () => {
    expect(READ_ROLES).toEqual({
      anyOf: [permission('members:read'), permission('organization:read')],
    });
    expect(WRITE_ROLES).toEqual({
      anyOf: [permission('members:write'), permission('organization:write')],
    });
    expect(ROLE_PERMISSIONS).toEqual({ read: READ_ROLES, write: WRITE_ROLES });
    expect(OWNER_ROLE_NAME).toBe('owner');
  });
});

describe('normalizeRoleName', () => {
  it('trims the name at both ends', () => {
    expect(normalizeRoleName('  Менеджер  ')).toBe('Менеджер');
  });

  it('refuses an empty, blank or missing name with name/required', () => {
    for (const bad of ['', '   ', undefined, null, 42]) {
      let caught: unknown;
      try {
        normalizeRoleName(bad);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).details).toEqual({ field: 'name', reason: 'required' });
    }
  });

  it('refuses a name longer than the column allows', () => {
    let caught: unknown;
    try {
      normalizeRoleName('x'.repeat(101));
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({ field: 'name', reason: 'too_long' });
    expect(normalizeRoleName('x'.repeat(100))).toHaveLength(100);
  });
});

describe('normalizeRolePermissions: the single source is ALL_API_PERMISSIONS', () => {
  it('accepts every permission of the single source and nothing else', () => {
    expect(normalizeRolePermissions([...ALL_API_PERMISSIONS])).toEqual([...ALL_API_PERMISSIONS]);
    expect(ALL_API_PERMISSIONS.length).toBeGreaterThan(10);
  });

  it('refuses a permission outside the set, naming it in the reason', () => {
    let caught: unknown;
    try {
      normalizeRolePermissions(['contacts:read', 'rockets:launch']);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'permissions',
      reason: 'unknown_permission',
      permission: 'rockets:launch',
    });
  });

  it('refuses a near miss (wrong case, wrong action) just as firmly', () => {
    for (const bad of ['Contacts:read', 'contacts:delete', 'contacts', 'members:write ']) {
      const caught = ((): unknown => {
        try {
          normalizeRolePermissions([bad]);
        } catch (error) {
          return error;
        }
        return undefined;
      })();
      expect(caught, bad).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).details).toMatchObject({ reason: 'unknown_permission', permission: bad });
    }
  });

  it('refuses a non-list and a non-string entry', () => {
    const notList = ((): unknown => {
      try {
        normalizeRolePermissions('contacts:read');
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect((notList as ValidationError).details).toEqual({ field: 'permissions', reason: 'invalid_list' });
    const notString = ((): unknown => {
      try {
        normalizeRolePermissions([7]);
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect((notString as ValidationError).details).toEqual({ field: 'permissions', reason: 'invalid_permission' });
  });

  it('drops repeats and returns the set in the order of the single source', () => {
    const normalized = normalizeRolePermissions(['orders:write', 'contacts:read', 'orders:write', 'contacts:read']);
    expect(normalized).toEqual(['contacts:read', 'orders:write']);
    expect(ALL_API_PERMISSIONS.indexOf(normalized[0]!)).toBeLessThan(ALL_API_PERMISSIONS.indexOf(normalized[1]!));
  });
});

describe('parseRoleListOptions', () => {
  it('parses limit, sort, filter and query', () => {
    const parsed = parseRoleListOptions(
      new URLSearchParams('sort=created_at&direction=desc&filter_field=name&filter_op=contains&filter_value=адм&limit=25&query=мен'),
    );
    expect(parsed).toEqual({
      limit: 25,
      sort: { field: 'created_at', direction: 'desc' },
      filter: { field: 'name', op: 'contains', value: 'адм' },
      query: 'мен',
    });
  });

  it('defaults to sorting by name ascending with limit 50', () => {
    const parsed = parseRoleListOptions(new URLSearchParams());
    expect(parsed.sort).toEqual({ field: 'name', direction: 'asc' });
    expect(parsed.limit).toBe(50);
  });

  it('refuses a sort field outside ROLE_FIELDS and a page number', () => {
    const badSort = ((): unknown => {
      try {
        parseRoleListOptions(new URLSearchParams('sort=permissions'));
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect((badSort as ValidationError).details).toEqual({ field: 'sort', reason: 'field_not_allowed' });
    const badPage = ((): unknown => {
      try {
        parseRoleListOptions(new URLSearchParams('page=2'));
      } catch (error) {
        return error;
      }
      return undefined;
    })();
    expect((badPage as ValidationError).details).toEqual({ field: 'page', reason: 'cursor_required' });
  });
});

describe('RolesService constructor', () => {
  it('refuses a cursor secret shorter than 32 bytes', () => {
    const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
    const transaction = new ApplicationTransaction({ connect: async () => client });
    expect(() => new RolesService(transaction, 'too-short')).toThrow(/at least 32 bytes/i);
  });
});

describe('RolesService.list and get', () => {
  it('lists the tenant roles with their permissions and usage counts', async () => {
    const { service } = storeHarness([OWNER, ADMIN, MANAGER]);
    const page = await runWithRequestContext(readOnlyContext, () =>
      service.list({ limit: 10, sort: { field: 'name', direction: 'asc' } }),
    );
    expect(page.items).toHaveLength(3);
    expect(page.items[1]).toEqual({
      id: adminRoleId,
      name: 'admin',
      permissions: ['contacts:read', 'contacts:write', 'members:read'],
      members_count: 2,
      invites_count: 1,
      created_at: '2026-09-01T10:00:00.000Z',
    });
    expect(page.hasMore).toBe(false);
  });

  it('turns bigint counts that arrive as strings into numbers', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM roles r')) {
        return { rows: [roleDbRow(adminRoleId, 'admin', ['contacts:read'], { members_count: '12', invites_count: '3' })], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);
    const role = await runWithRequestContext(readOnlyContext, () => service.get(adminRoleId));
    expect(role.members_count).toBe(12);
    expect(role.invites_count).toBe(3);
  });

  it('searches by name with ILIKE and never sorts in memory', async () => {
    let executedSql = '';
    let executedParams: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
      if (sql.includes('FROM roles r')) {
        executedSql = sql;
        executedParams = params ?? [];
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);
    await runWithRequestContext(readOnlyContext, () =>
      service.list({ limit: 10, sort: { field: 'name', direction: 'desc' }, query: 'мен' }),
    );
    expect(executedSql).toContain('ILIKE');
    expect(executedSql).toContain('ORDER BY r.name desc, r.id desc');
    expect(executedParams).toContain('%мен%');
  });

  it('paginates: nextCursor appears when the rows exceed the limit', async () => {
    const { service } = storeHarness([OWNER, ADMIN, MANAGER]);
    const page = await runWithRequestContext(readOnlyContext, () =>
      service.list({ limit: 2, sort: { field: 'name', direction: 'asc' } }),
    );
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBeTypeOf('string');
  });

  it('get throws NotFoundError for a role of another tenant or a missing one', async () => {
    const { service } = storeHarness([OWNER]);
    const caught = await catchError(() => runWithRequestContext(readOnlyContext, () => service.get(managerRoleId)));
    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('list and get fail closed without members:read and never touch the database', async () => {
    const { service, connect } = storeHarness([OWNER]);
    const spy = vi.spyOn(auth, 'requirePermission');
    const listCaught = await catchError(() =>
      runWithRequestContext(unauthorizedContext, () =>
        service.list({ limit: 10, sort: { field: 'name', direction: 'asc' } }),
      ),
    );
    const getCaught = await catchError(() => runWithRequestContext(unauthorizedContext, () => service.get(ownerRoleId)));
    expect(listCaught).toBeInstanceOf(NotFoundError);
    expect(getCaught).toBeInstanceOf(NotFoundError);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tenantId }), READ_ROLES);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('RolesService.create', () => {
  it('creates a role with a trimmed name and the normalized permission set, and writes the audit record', async () => {
    const { service, store, query } = storeHarness([OWNER]);
    const role = await runWithRequestContext(writeContext, () =>
      service.create({ name: '  Менеджер ', permissions: ['orders:write', 'contacts:read', 'orders:write'] }),
    );
    expect(role).toEqual({
      id: freshRoleId,
      name: 'Менеджер',
      permissions: ['contacts:read', 'orders:write'],
      members_count: 0,
      invites_count: 0,
      created_at: '2026-09-01T10:00:00.000Z',
    });
    expect(store.map((r) => r.name)).toEqual(['owner', 'Менеджер']);
    expect(store[1]!.permissions).toEqual(['contacts:read', 'orders:write']);
    const audit = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO audit_log'));
    expect(audit).toBeDefined();
    expect(audit![1]![3]).toBe('role.created');
    expect(audit![1]![4]).toBe('role');
    expect(audit![1]![5]).toBe(freshRoleId);
  });

  it('a role created without permissions holds an empty set', async () => {
    const { service, store } = storeHarness([OWNER]);
    const role = await runWithRequestContext(writeContext, () => service.create({ name: 'Стажёр' }));
    expect(role.permissions).toEqual([]);
    expect(store[1]!.permissions).toEqual([]);
  });

  it('refuses a permission outside the single source before any database access', async () => {
    const { service, store, connect } = storeHarness([OWNER]);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () =>
        service.create({ name: 'Менеджер', permissions: ['contacts:read', 'billing:refund'] }),
      ),
    );
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'permissions',
      reason: 'unknown_permission',
      permission: 'billing:refund',
    });
    expect(connect).not.toHaveBeenCalled();
    expect(store).toHaveLength(1);
  });

  it('refuses an empty name and a non-object body', async () => {
    const { service, connect } = storeHarness([OWNER]);
    const blank = await catchError(() => runWithRequestContext(writeContext, () => service.create({ name: '   ' })));
    expect((blank as ValidationError).details).toEqual({ field: 'name', reason: 'required' });
    const array = await catchError(() => runWithRequestContext(writeContext, () => service.create(['x'])));
    expect((array as ValidationError).details).toEqual({ field: 'body', reason: 'invalid_object' });
    expect(connect).not.toHaveBeenCalled();
  });

  it('refuses a repeated name with a clear conflict instead of a database error', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.create({ name: ' Менеджер ', permissions: [] })),
    );
    expect(caught).toBeInstanceOf(ConflictError);
    expect((caught as ConflictError).details).toEqual({
      entity: 'role',
      field: 'name',
      reason: 'name_taken',
      name: 'Менеджер',
    });
    expect(store).toHaveLength(2);
    expect(sqlOf(query).some((sql) => sql.includes('INSERT INTO roles'))).toBe(false);
  });

  it('turns a unique violation raced past the pre-check into the same conflict', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO roles')) {
        throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' });
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.create({ name: 'admin', permissions: [] })),
    );
    expect(caught).toBeInstanceOf(ConflictError);
    expect((caught as ConflictError).details).toMatchObject({ reason: 'name_taken', name: 'admin' });
    expect(sqlOf(query)).toContain('ROLLBACK');
  });

  it('fails closed without members:write before validation and before the database', async () => {
    const { service, connect } = storeHarness([OWNER]);
    const spy = vi.spyOn(auth, 'requirePermission');
    const caught = await catchError(() =>
      runWithRequestContext(readOnlyContext, () => service.create({ name: '', permissions: ['nope'] })),
    );
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tenantId }), WRITE_ROLES);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('RolesService.update', () => {
  it('renames a role and keeps its permissions', async () => {
    const { service, store } = storeHarness([OWNER, MANAGER]);
    const role = await runWithRequestContext(writeContext, () =>
      service.update(managerRoleId, { name: ' Старший менеджер ' }),
    );
    expect(role.name).toBe('Старший менеджер');
    expect(role.permissions).toEqual(['contacts:read']);
    expect(store[1]).toMatchObject({ name: 'Старший менеджер', permissions: ['contacts:read'] });
  });

  it('replaces the permission set and records the change in the audit log', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const role = await runWithRequestContext(writeContext, () =>
      service.update({ id: managerRoleId, permissions: ['orders:read', 'orders:write', 'contacts:read'] }),
    );
    expect(role.permissions).toEqual(['contacts:read', 'orders:read', 'orders:write']);
    expect(store[1]!.permissions).toEqual(['contacts:read', 'orders:read', 'orders:write']);
    const audit = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO audit_log'));
    expect(audit![1]![3]).toBe('role.updated');
    const payload = JSON.parse(String(audit![1]![7])) as { changes: { field: string }[] };
    expect(payload.changes.map((c) => c.field)).toEqual(['permissions']);
  });

  it('refuses a permission outside the single source and leaves the row untouched', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.update(managerRoleId, { permissions: ['contacts:read', 'root:all'] })),
    );
    expect((caught as ValidationError).details).toEqual({
      field: 'permissions',
      reason: 'unknown_permission',
      permission: 'root:all',
    });
    expect(store[1]!.permissions).toEqual(['contacts:read']);
    expect(sqlOf(query).some((sql) => sql.includes('UPDATE roles'))).toBe(false);
  });

  it('refuses renaming the owner role', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.update(ownerRoleId, { name: 'Хозяин' })),
    );
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({ field: 'name', reason: 'owner_protected' });
    expect(store[0]!.name).toBe('owner');
    expect(sqlOf(query).some((sql) => sql.includes('UPDATE roles'))).toBe(false);
    expect(sqlOf(query)).toContain('ROLLBACK');
  });

  it('refuses taking any permission away from the owner role', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const reduced = ALL_API_PERMISSIONS.filter((p) => p !== 'members:write');
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.update(ownerRoleId, { permissions: reduced })),
    );
    expect((caught as ValidationError).details).toEqual({ field: 'permissions', reason: 'owner_protected' });
    expect(store[0]!.permissions).toEqual([...ALL_API_PERMISSIONS]);
    expect(sqlOf(query).some((sql) => sql.includes('UPDATE roles'))).toBe(false);
  });

  it('the owner role sent with its full set and its own name is accepted unchanged', async () => {
    const { service, store } = storeHarness([OWNER]);
    const role = await runWithRequestContext(writeContext, () =>
      service.update(ownerRoleId, { name: 'owner', permissions: [...ALL_API_PERMISSIONS].reverse() }),
    );
    expect(role.name).toBe('owner');
    expect(role.permissions).toEqual([...ALL_API_PERMISSIONS]);
    expect(store[0]!.permissions).toEqual([...ALL_API_PERMISSIONS]);
  });

  it('refuses renaming to a name another role already has', async () => {
    const { service, store } = storeHarness([OWNER, ADMIN, MANAGER]);
    const caught = await catchError(() =>
      runWithRequestContext(writeContext, () => service.update(managerRoleId, { name: 'admin' })),
    );
    expect(caught).toBeInstanceOf(ConflictError);
    expect((caught as ConflictError).details).toMatchObject({ reason: 'name_taken', name: 'admin' });
    expect(store[2]!.name).toBe('Менеджер');
  });

  it('refuses a body with nothing to update, a missing role, and a missing id', async () => {
    const { service } = storeHarness([OWNER]);
    const empty = await catchError(() => runWithRequestContext(writeContext, () => service.update(ownerRoleId, {})));
    expect((empty as ValidationError).details).toEqual({ field: 'body', reason: 'nothing_to_update' });
    const missing = await catchError(() =>
      runWithRequestContext(writeContext, () => service.update(managerRoleId, { name: 'x' })),
    );
    expect(missing).toBeInstanceOf(NotFoundError);
    const noId = await catchError(() => runWithRequestContext(writeContext, () => service.update({ name: 'x' })));
    expect((noId as ValidationError).details).toEqual({ field: 'id', reason: 'required' });
  });

  it('fails closed without members:write before the database', async () => {
    const { service, connect } = storeHarness([OWNER]);
    const spy = vi.spyOn(auth, 'requirePermission');
    const caught = await catchError(() =>
      runWithRequestContext(readOnlyContext, () => service.update(ownerRoleId, { name: 'x' })),
    );
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tenantId }), WRITE_ROLES);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('RolesService.remove', () => {
  it('deletes a free role and records the deletion', async () => {
    const { service, store, query } = storeHarness([OWNER, MANAGER]);
    const role = await runWithRequestContext(writeContext, () => service.remove(managerRoleId));
    expect(role.id).toBe(managerRoleId);
    expect(role.name).toBe('Менеджер');
    expect(store.map((r) => r.id)).toEqual([ownerRoleId]);
    const audit = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO audit_log'));
    expect(audit![1]![3]).toBe('role.deleted');
    expect(audit![1]![5]).toBe(managerRoleId);
  });

  it('refuses deleting the owner role', async () => {
    const { service, store, query } = storeHarness([OWNER]);
    const caught = await catchError(() => runWithRequestContext(writeContext, () => service.remove(ownerRoleId)));
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({ field: 'role', reason: 'owner_protected' });
    expect(store).toHaveLength(1);
    expect(sqlOf(query).some((sql) => sql.includes('DELETE FROM roles'))).toBe(false);
  });

  it('refuses deleting a role that members hold, reporting how many', async () => {
    const { service, store, query } = storeHarness([OWNER, ADMIN]);
    const caught = await catchError(() => runWithRequestContext(writeContext, () => service.remove({ id: adminRoleId })));
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'role',
      reason: 'in_use',
      members_count: 2,
      invites_count: 1,
    });
    expect(store).toHaveLength(2);
    expect(sqlOf(query).some((sql) => sql.includes('DELETE FROM roles'))).toBe(false);
    expect(sqlOf(query)).toContain('ROLLBACK');
  });

  it('refuses deleting a role only invites refer to', async () => {
    const invited: StoredRole = { ...MANAGER, invites: 1 };
    const { service, store } = storeHarness([OWNER, invited]);
    const caught = await catchError(() => runWithRequestContext(writeContext, () => service.remove(managerRoleId)));
    expect((caught as ValidationError).details).toEqual({
      field: 'role',
      reason: 'in_use',
      members_count: 0,
      invites_count: 1,
    });
    expect(store).toHaveLength(2);
  });

  it('throws NotFoundError for a missing role and fails closed without members:write', async () => {
    const { service, connect } = storeHarness([OWNER]);
    const missing = await catchError(() => runWithRequestContext(writeContext, () => service.remove(managerRoleId)));
    expect(missing).toBeInstanceOf(NotFoundError);
    connect.mockClear();
    const denied = await catchError(() => runWithRequestContext(readOnlyContext, () => service.remove(ownerRoleId)));
    expect(denied).toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe('HTTP: /roles routes', () => {
  const sample: Role = {
    id: managerRoleId,
    name: 'Менеджер',
    permissions: [permission('contacts:read')],
    members_count: 0,
    invites_count: 0,
    created_at: '2026-09-01T10:00:00.000Z',
  };

  it('GET /roles returns the page with meta', async () => {
    const list = vi.fn(async () => ({ items: [sample], nextCursor: null, hasMore: false }));
    const baseUrl = await startTestServer(mockRolesService({ list }));
    const res = await fetch(`${baseUrl}/roles?limit=10`, { headers: { authorization: 'Bearer owner-token' } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Role[]; meta: { has_more: boolean } };
    expect(body.data[0]!.name).toBe('Менеджер');
    expect(body.meta.has_more).toBe(false);
    expect(list.mock.calls[0]![0]).toMatchObject({ limit: 10, sort: { field: 'name', direction: 'asc' } });
  });

  it('POST /roles creates and answers 201', async () => {
    const create = vi.fn(async () => sample);
    const baseUrl = await startTestServer(mockRolesService({ create }));
    const res = await fetch(`${baseUrl}/roles`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-token', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Менеджер', permissions: ['contacts:read'] }),
    });
    expect(res.status).toBe(201);
    expect(create).toHaveBeenCalledWith({ name: 'Менеджер', permissions: ['contacts:read'] });
    const body = (await res.json()) as { data: Role };
    expect(body.data.id).toBe(managerRoleId);
  });

  it('PATCH /roles/:id updates and DELETE /roles/:id removes', async () => {
    const update = vi.fn(async () => ({ ...sample, name: 'Старший' }));
    const remove = vi.fn(async () => sample);
    const baseUrl = await startTestServer(mockRolesService({ update, remove }));
    const patched = await fetch(`${baseUrl}/roles/${managerRoleId}`, {
      method: 'PATCH',
      headers: { authorization: 'Bearer owner-token', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Старший' }),
    });
    expect(patched.status).toBe(200);
    expect(update).toHaveBeenCalledWith(managerRoleId, { name: 'Старший' });
    expect(((await patched.json()) as { data: Role }).data.name).toBe('Старший');

    const deleted = await fetch(`${baseUrl}/roles/${managerRoleId}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer owner-token' },
    });
    expect(deleted.status).toBe(200);
    expect(remove).toHaveBeenCalledWith(managerRoleId);
  });

  it('a refused permission comes back as 422 with the reason and the offending permission', async () => {
    const create = vi.fn(async () => {
      throw new ValidationError({ field: 'permissions', reason: 'unknown_permission', permission: 'root:all' });
    });
    const baseUrl = await startTestServer(mockRolesService({ create }));
    const res = await fetch(`${baseUrl}/roles`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-token', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x', permissions: ['root:all'] }),
    });
    expect(res.status).toBe(422);
    const body = (await res.json()) as { errors: { details: Record<string, unknown> }[] };
    expect(body.errors[0]!.details).toEqual({ field: 'permissions', reason: 'unknown_permission', permission: 'root:all' });
  });

  it('a repeated name comes back as 409 with reason name_taken', async () => {
    const create = vi.fn(async () => {
      throw new ConflictError({ entity: 'role', field: 'name', reason: 'name_taken', name: 'admin' });
    });
    const baseUrl = await startTestServer(mockRolesService({ create }));
    const res = await fetch(`${baseUrl}/roles`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-token', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'admin' }),
    });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { errors: { details: Record<string, unknown> }[] };
    expect(body.errors[0]!.details).toMatchObject({ reason: 'name_taken' });
  });

  it('answers 401 without a token, 404 closed without the right, and never calls the service', async () => {
    const service = mockRolesService();
    const baseUrl = await startTestServer(service);
    expect((await fetch(`${baseUrl}/roles`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/roles`, { headers: { authorization: 'Bearer unauthorized-token' } })).status).toBe(404);
    const write = await fetch(`${baseUrl}/roles`, {
      method: 'POST',
      headers: { authorization: 'Bearer readonly-token', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    });
    expect(write.status).toBe(404);
    const del = await fetch(`${baseUrl}/roles/${managerRoleId}`, {
      method: 'DELETE',
      headers: { authorization: 'Bearer readonly-token' },
    });
    expect(del.status).toBe(404);
    expect((service as unknown as { list: ReturnType<typeof vi.fn> }).list).not.toHaveBeenCalled();
    expect((service as unknown as { create: ReturnType<typeof vi.fn> }).create).not.toHaveBeenCalled();
    expect((service as unknown as { remove: ReturnType<typeof vi.fn> }).remove).not.toHaveBeenCalled();
  });

  it('answers 415 for a non-json body and 503 when the service is absent', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/roles`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-token', 'content-type': 'text/plain' },
      body: 'name=x',
    });
    expect(res.status).toBe(415);
    const absent = await startTestServer(null);
    const unavailable = await fetch(`${absent}/roles`, { headers: { authorization: 'Bearer owner-token' } });
    expect(unavailable.status).toBe(503);
    expect(((await unavailable.json()) as { status: string }).status).toBe('roles_unavailable');
  });

  it('registers /roles as a built-in root and in the Caddy api matcher', () => {
    expect(BUILTIN_ROUTE_ROOTS).toContain('/roles');
    expect(isBuiltinRoute('/roles')).toBe(true);
    expect(isBuiltinRoute(`/roles/${managerRoleId}`)).toBe(true);
    expect(isBuiltinRoute('/rolesx')).toBe(false);
    const caddyContent = readFileSync(caddyfilePath, 'utf8');
    const apiLine = caddyContent.split('\n').find((line) => line.includes('@api path')) ?? '';
    const paths = apiLine.replace('@api path', '').trim().split(/\s+/);
    expect(paths).toContain('/roles');
    expect(paths).toContain('/roles/*');
  });

  it('gives every action of the service exactly one name', () => {
    const names = Object.getOwnPropertyNames(RolesService.prototype)
      .filter((name) => name !== 'constructor')
      .filter((name) => !name.startsWith('_'))
      .filter((name) => {
        const descriptor = Object.getOwnPropertyDescriptor(RolesService.prototype, name);
        return typeof descriptor?.value === 'function';
      })
      .sort();

    // One action, one name: no alias such as listRoles next to list. Private helpers stay, they
    // are not actions of the service; each name below is the one the routes really call.
    expect(names).toEqual(['create', 'get', 'list', 'remove', 'update', 'usageOf']);
  });
});
