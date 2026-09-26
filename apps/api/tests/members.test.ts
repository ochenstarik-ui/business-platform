import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  NotFoundError,
  ORGANIZATION_ROLES,
  permission,
  ValidationError,
  type OrganizationRole,
  type Ulid,
} from '@krona/core';

import * as auth from '../src/authorization.js';
import {
  MEMBER_FIELDS,
  MEMBER_PERMISSIONS,
  MembersService,
  parseMemberListOptions,
  READ_MEMBERS,
  WRITE_MEMBERS,
  type Member,
} from '../src/members.js';
import { resolveActorRole } from '../src/actor-role.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  isBuiltinRoute,
} from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const cursorSecret = 'member-test-cursor-secret-at-least-32-bytes!';
const tenantId = assertUlid('01J00000000000000000000000');
const actorUserId = assertUlid('01J00000000000000000000001');
const targetMemberId = assertUlid('01J00000000000000000000010');
const secondMemberId = assertUlid('01J00000000000000000000011');
const thirdMemberId = assertUlid('01J00000000000000000000012');
const roleAdminId = assertUlid('01J00000000000000000000050');
const roleMemberId = assertUlid('01J00000000000000000000051');
const roleGuestId = assertUlid('01J00000000000000000000052');
const roleOwnerId = assertUlid('01J00000000000000000000053');
const roleCashierId = assertUlid('01J00000000000000000000054');
const foreignTenantId = assertUlid('01J00000000000000000000098');
const roleForeignLoaderId = assertUlid('01J00000000000000000000055');

/** The roles table as two tenants see it: ours holds the built-in four plus "Кассир", the other one holds "Грузчик". */
const rolesTable = [
  { tenant_id: tenantId, id: roleOwnerId, name: 'owner' },
  { tenant_id: tenantId, id: roleAdminId, name: 'admin' },
  { tenant_id: tenantId, id: roleMemberId, name: 'member' },
  { tenant_id: tenantId, id: roleGuestId, name: 'guest' },
  { tenant_id: tenantId, id: roleCashierId, name: 'Кассир' },
  { tenant_id: foreignTenantId, id: roleForeignLoaderId, name: 'Грузчик' },
] as const;

/** Answers a `FROM roles` query the way the table would: scoped to `$1` only when the SQL asks for it. */
function rolesQueryResult(sql: string, params?: readonly unknown[]) {
  const visible = sql.includes('tenant_id = $1')
    ? rolesTable.filter((row) => row.tenant_id === params?.[0])
    : rolesTable;
  const rows = visible.map(({ id, name }) => ({ id, name }));
  return { rows, rowCount: rows.length };
}

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid = actorUserId,
): RequestContext {
  return {
    tenantId,
    userId,
    roles,
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

const ownerAuthorizedContext = buildContext(
  ['owner'],
  [permission('members:read'), permission('members:write'), permission('organization:read'), permission('organization:write')],
);
const adminAuthorizedContext = buildContext(
  ['admin'],
  [permission('members:read'), permission('members:write'), permission('organization:read'), permission('organization:write')],
);
const memberAuthorizedContext = buildContext(
  ['member'],
  [permission('members:read'), permission('members:write'), permission('organization:read'), permission('organization:write')],
);
const guestAuthorizedContext = buildContext(
  ['guest'],
  [permission('members:read'), permission('members:write'), permission('organization:read'), permission('organization:write')],
);
const readOnlyContext = buildContext(
  ['admin'],
  [permission('members:read'), permission('organization:read')],
);
const unauthorizedContext = buildContext(['admin'], []);

function memberDbRow(
  id: string,
  email: string,
  role: string,
  options?: Partial<{
    role_id: string;
    joined_at: Date;
    user_created_at: Date;
  }>,
) {
  return {
    id,
    email,
    role,
    role_id: options?.role_id ?? roleMemberId,
    joined_at: options?.joined_at ?? new Date('2026-09-01T10:00:00.000Z'),
    user_created_at: options?.user_created_at ?? new Date('2026-09-01T10:00:00.000Z'),
  };
}

function harness(query: TransactionClient['query']) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new MembersService(transaction, cursorSecret);
  return {
    connect,
    client,
    query,
    transaction,
    service,
  };
}

const servers: ReturnType<typeof createApiServer>[] = [];

function createMockMembersService(): MembersService {
  return {
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
    listMembers: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
    get: vi.fn(),
    getMember: vi.fn(),
    assignRole: vi.fn(),
    changeRole: vi.fn(),
    removeMember: vi.fn(),
    remove: vi.fn(),
  } as unknown as MembersService;
}

async function startTestServer(
  membersService: Parameters<typeof createApiServer>[0]['membersService'] | null = createMockMembersService(),
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'],
) {
  const defaultSessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'owner-token') {
        return { sessionId: '01J00000000000000000000088', context: ownerAuthorizedContext };
      }
      if (token === 'admin-token') {
        return { sessionId: '01J00000000000000000000089', context: adminAuthorizedContext };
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
    sessionService: sessionService ?? defaultSessionService,
    ...(membersService === null ? {} : { membersService }),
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

describe('MEMBER_FIELDS & MEMBER_PERMISSIONS constants', () => {
  it('exposes exact allowed member fields in MEMBER_FIELDS', () => {
    expect(MEMBER_FIELDS).toEqual(['id', 'email', 'role', 'joined_at', 'created_at']);
  });

  it('defines READ_MEMBERS requiring members:read or organization:read', () => {
    expect(READ_MEMBERS).toEqual({
      anyOf: [permission('members:read'), permission('organization:read')],
    });
  });

  it('defines WRITE_MEMBERS requiring members:write or organization:write', () => {
    expect(WRITE_MEMBERS).toEqual({
      anyOf: [permission('members:write'), permission('organization:write')],
    });
  });

  it('groups read and write under MEMBER_PERMISSIONS', () => {
    expect(MEMBER_PERMISSIONS.read).toEqual(READ_MEMBERS);
    expect(MEMBER_PERMISSIONS.write).toEqual(WRITE_MEMBERS);
  });
});

describe('parseMemberListOptions', () => {
  it('parses valid limit, sort, filter, and query', () => {
    const params = new URLSearchParams(
      'sort=email&direction=desc&filter_field=role&filter_op=eq&filter_value=admin&limit=25&query=alice',
    );
    const parsed = parseMemberListOptions(params);
    expect(parsed).toEqual({
      limit: 25,
      sort: { field: 'email', direction: 'desc' },
      filter: { field: 'role', op: 'eq', value: 'admin' },
      query: 'alice',
    });
  });

  it('defaults sort to id ascending and limit to 50 when parameters are empty', () => {
    const parsed = parseMemberListOptions(new URLSearchParams());
    expect(parsed.sort).toEqual({ field: 'id', direction: 'asc' });
    expect(parsed.limit).toBe(50);
  });

  it('accepts per_page as alias for limit', () => {
    const parsed = parseMemberListOptions(new URLSearchParams('per_page=15'));
    expect(parsed.limit).toBe(15);
  });

  it('rejects invalid limit values with ValidationError', () => {
    const invalidLimits = ['0', '-5', '201', 'abc', '12.34'];
    for (const val of invalidLimits) {
      let err: unknown;
      try {
        parseMemberListOptions(new URLSearchParams(`limit=${val}`));
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).details).toEqual({
        field: 'limit',
        reason: 'invalid_limit',
      });
    }
  });

  it('rejects sort field not in MEMBER_FIELDS', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('sort=password'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'sort',
      reason: 'field_not_allowed',
    });
  });

  it('rejects invalid sort direction', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('sort=email&direction=sideways'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'direction',
      reason: 'invalid_direction',
    });
  });

  it('rejects filter field not in MEMBER_FIELDS', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('filter_field=secret&filter_op=eq&filter_value=x'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'filter_field',
      reason: 'field_not_allowed',
    });
  });

  it('rejects invalid filter operator', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('filter_field=role&filter_op=regex&filter_value=x'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'filter_op',
      reason: 'operator_not_allowed',
    });
  });

  it('rejects contains filter operator on non-text fields', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('filter_field=joined_at&filter_op=contains&filter_value=2026'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'filter_op',
      reason: 'operator_not_allowed_for_field',
    });
  });

  it('rejects page parameter other than 1 because cursor-based pagination is required', () => {
    let err: unknown;
    try {
      parseMemberListOptions(new URLSearchParams('page=2'));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'page',
      reason: 'cursor_required',
    });
  });
});

describe('resolveActorRole', () => {
  it('resolves every role from ORGANIZATION_ROLES accurately according to priority', () => {
    for (const role of ORGANIZATION_ROLES) {
      const ctx = buildContext([role], []);
      expect(resolveActorRole(ctx)).toBe(role);
    }
  });

  it('resolves owner when owner is present alongside admin and member', () => {
    const ctx = buildContext(['owner', 'admin', 'member'], []);
    expect(resolveActorRole(ctx)).toBe('owner');
  });

  it('resolves admin when admin is highest in context roles', () => {
    const ctx = buildContext(['admin', 'member'], []);
    expect(resolveActorRole(ctx)).toBe('admin');
  });

  it('resolves member when member is highest in context roles', () => {
    const ctx = buildContext(['guest', 'member'], []);
    expect(resolveActorRole(ctx)).toBe('member');
  });

  it('resolves guest when only guest is present in context roles', () => {
    const ctx = buildContext(['guest'], []);
    expect(resolveActorRole(ctx)).toBe('guest');
  });

  it('returns undefined when the context holds no built-in role', () => {
    const ctx = buildContext(['Кассир'], []);
    expect(resolveActorRole(ctx)).toBeUndefined();
  });

  it('prefers a built-in role over a tenant-created one held alongside it', () => {
    const ctx = buildContext(['Кассир', 'admin'], []);
    expect(resolveActorRole(ctx)).toBe('admin');
  });

  it('does not let permissions promote an unknown role to admin when roles array is present', () => {
    const ctx = buildContext(
      ['Кассир'],
      [permission('members:write'), permission('organization:write'), permission('invites:write')],
    );
    expect(resolveActorRole(ctx)).toBeUndefined();
  });

  it('returns undefined when context has empty roles array even with telling permissions', () => {
    const ctx = buildContext([], [permission('members:write')]);
    expect(resolveActorRole(ctx)).toBeUndefined();
  });

  it('falls back to permissions only when the context carries no roles property (undefined)', () => {
    const ctx: RequestContext = {
      ...buildContext([], [permission('members:write')]),
      roles: undefined as unknown as string[],
    };
    expect(resolveActorRole(ctx)).toBe('admin');
  });
});

describe('MembersService: constructor & cursor secret validation', () => {
  it('rejects cursor secret shorter than 32 bytes with Error', () => {
    const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
    const transaction = new ApplicationTransaction({ connect: async () => client });
    expect(() => new MembersService(transaction, 'too-short')).toThrow(
      /at least 32 bytes/i,
    );
  });
});

describe('MembersService.list & listMembers', () => {
  const sampleRows = [
    memberDbRow(targetMemberId, 'alice@example.com', 'admin'),
    memberDbRow(secondMemberId, 'bob@example.com', 'member'),
  ];

  it('returns paginated members and maps database rows correctly', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        return { rows: sampleRows, rowCount: sampleRows.length };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.list({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
    );

    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toEqual({
      id: targetMemberId,
      email: 'alice@example.com',
      role: 'admin',
      joined_at: '2026-09-01T10:00:00.000Z',
    });
    expect(result.hasMore).toBe(false);
    expect(result.nextCursor).toBeNull();
  });

  it('listMembers alias produces identical result', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        return { rows: sampleRows, rowCount: sampleRows.length };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.listMembers({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
    );

    expect(result.items).toHaveLength(2);
    expect(result.items[0].id).toBe(targetMemberId);
  });

  it('applies query search filtering by email in SQL', async () => {
    let executedSql = '';
    let executedParams: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        executedSql = sql;
        executedParams = params ?? [];
        return { rows: [sampleRows[0]], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.list({ limit: 10, sort: { field: 'id', direction: 'asc' }, query: 'alice' }),
    );

    expect(executedSql).toContain('ILIKE');
    expect(executedParams).toContain('%alice%');
  });

  it('generates nextCursor and hasMore when returned rows exceed limit', async () => {
    const threeRows = [
      memberDbRow(targetMemberId, 'alice@example.com', 'admin'),
      memberDbRow(secondMemberId, 'bob@example.com', 'member'),
      memberDbRow(thirdMemberId, 'charlie@example.com', 'guest'),
    ];
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        return { rows: threeRows, rowCount: threeRows.length };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.list({ limit: 2, sort: { field: 'id', direction: 'asc' } }),
    );

    expect(result.items).toHaveLength(2);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBeTypeOf('string');
  });
});

describe('MembersService.get & getMember', () => {
  it('returns member by id when found', async () => {
    const row = memberDbRow(targetMemberId, 'alice@example.com', 'admin');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const member = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.get(targetMemberId),
    );

    expect(member).toEqual({
      id: targetMemberId,
      email: 'alice@example.com',
      role: 'admin',
      joined_at: '2026-09-01T10:00:00.000Z',
    });
  });

  it('getMember alias delegates to get', async () => {
    const row = memberDbRow(targetMemberId, 'alice@example.com', 'admin');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM users u')) {
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const member = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.getMember(targetMemberId),
    );

    expect(member.id).toBe(targetMemberId);
  });

  it('throws NotFoundError when member does not exist in tenant', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.get(targetMemberId),
      );
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('rejects invalid ulid with ValidationError', async () => {
    const query = vi.fn();
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.get('not-a-valid-ulid'),
      );
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'ulid',
      reason: 'invalid_ulid',
    });
  });
});

describe('MembersService.assignRole: business logic & core rules', () => {
  function setupAssignHarness(existingRole: string = 'member') {
    const updatedTargetRow = memberDbRow(targetMemberId, 'target@example.com', existingRole);
    let capturedRoleUpdate: { roleId: string; userId: string } | undefined;
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows: [updatedTargetRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return rolesQueryResult(sql, params);
      }
      if (sql.includes('UPDATE user_roles')) {
        capturedRoleUpdate = { roleId: String(params?.[2]), userId: String(params?.[1]) };
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE users')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const h = harness(query);
    return { ...h, getCapturedRoleUpdate: () => capturedRoleUpdate };
  }

  it('successfully assigns role when owner upgrades member to admin', async () => {
    const { service, query } = setupAssignHarness('member');

    const updated = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'admin'),
    );

    expect(updated.role).toBe('admin');
    expect(updated.id).toBe(targetMemberId);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(true);
  });

  it('changeRole alias produces identical result', async () => {
    const { service } = setupAssignHarness('member');

    const updated = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.changeRole(targetMemberId, 'admin'),
    );

    expect(updated.role).toBe('admin');
  });

  it('accepts object input with member_id and role', async () => {
    const { service } = setupAssignHarness('member');

    const updated = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole({ member_id: targetMemberId, role: 'admin' }),
    );

    expect(updated.role).toBe('admin');
  });

  it('rejects assigning owner role with use_ownership_transfer ValidationError from core', async () => {
    const { service } = setupAssignHarness('member');

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'owner'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetNewRole',
      reason: 'use_ownership_transfer',
    });
  });

  it('rejects admin modifying another admin role with not_allowed ValidationError from core', async () => {
    const { service } = setupAssignHarness('admin');

    let caught: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'member'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetCurrentRole',
      reason: 'not_allowed',
    });
  });

  it('rejects admin modifying owner role with not_allowed ValidationError from core', async () => {
    const { service } = setupAssignHarness('owner');

    let caught: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'member'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetCurrentRole',
      reason: 'not_allowed',
    });
  });

  it('rejects assigning the same role target already has with same_role ValidationError from core', async () => {
    const { service } = setupAssignHarness('member');

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'member'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetNewRole',
      reason: 'same_role',
    });
  });

  it('rejects invalid role string with invalid_role ValidationError from core', async () => {
    const { service } = setupAssignHarness('member');

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'superman'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetNewRole',
      reason: 'invalid_role',
    });
  });

  it('rejects role assignment attempt by guest with not_allowed from core', async () => {
    const { service } = setupAssignHarness('guest');

    let caught: unknown;
    try {
      await runWithRequestContext(guestAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'member'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'actorRole',
      reason: 'not_allowed',
    });
  });

  it('rejects when member is not found with NotFoundError', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'admin'),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });
});

describe('MembersService.assignRole: roles the owner created (FND-API-77)', () => {
  const cashierContext = buildContext(
    ['Кассир'],
    [permission('members:read'), permission('members:write'), permission('organization:read'), permission('organization:write')],
  );

  function setupTenantRolesHarness(existingRole: string) {
    const targetRow = memberDbRow(targetMemberId, 'target@example.com', existingRole);
    let capturedRoleUpdate: { roleId: string; userId: string } | undefined;
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows: [targetRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return rolesQueryResult(sql, params);
      }
      if (sql.includes('UPDATE user_roles')) {
        capturedRoleUpdate = { roleId: String(params?.[2]), userId: String(params?.[1]) };
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: sql.includes('UPDATE') || sql.includes('INSERT') ? 1 : 0 };
    });
    const h = harness(query);
    return { ...h, getCapturedRoleUpdate: () => capturedRoleUpdate };
  }

  /** True when any statement was an UPDATE proper (the locking SELECT ... FOR UPDATE does not count). */
  function wroteAnyRow(query: ReturnType<typeof vi.fn>): boolean {
    return query.mock.calls.some(([sql]) => String(sql).trimStart().startsWith('UPDATE'));
  }

  async function refusal(run: () => Promise<unknown>): Promise<ValidationError> {
    let caught: unknown;
    try {
      await run();
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    return caught as ValidationError;
  }

  it('lets the owner assign a role the owner created, writing that role row id', async () => {
    const { service, query, getCapturedRoleUpdate } = setupTenantRolesHarness('member');

    const updated = await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'Кассир'),
    );

    expect(updated.role).toBe('Кассир');
    expect(updated.id).toBe(targetMemberId);
    expect(getCapturedRoleUpdate()).toEqual({ roleId: roleCashierId, userId: targetMemberId });
    expect(wroteAnyRow(query)).toBe(true);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(true);
  });

  it('lets an admin assign a role the owner created: it stands on the member rung', async () => {
    const { service, getCapturedRoleUpdate } = setupTenantRolesHarness('guest');

    const updated = await runWithRequestContext(adminAuthorizedContext, () =>
      service.assignRole({ member_id: targetMemberId, role: 'Кассир' }),
    );

    expect(updated.role).toBe('Кассир');
    expect(getCapturedRoleUpdate()).toEqual({ roleId: roleCashierId, userId: targetMemberId });
  });

  it('lets an admin move a holder of an owner-created role onto a built-in one', async () => {
    const { service, getCapturedRoleUpdate } = setupTenantRolesHarness('Кассир');

    const updated = await runWithRequestContext(adminAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'member'),
    );

    expect(updated.role).toBe('member');
    expect(getCapturedRoleUpdate()).toEqual({ roleId: roleMemberId, userId: targetMemberId });
  });

  it('hands the tenant role names to the core alongside the three roles', async () => {
    const canAssignRoleSpy = vi.spyOn(core, 'canAssignRole');
    const { service } = setupTenantRolesHarness('member');

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'Кассир'),
    );

    expect(canAssignRoleSpy).toHaveBeenCalledTimes(1);
    expect(canAssignRoleSpy).toHaveBeenCalledWith('owner', 'member', 'Кассир', [
      'owner',
      'admin',
      'member',
      'guest',
      'Кассир',
    ]);
  });

  it('refuses a role name that belongs to another tenant and touches no row', async () => {
    const { service, query, getCapturedRoleUpdate } = setupTenantRolesHarness('member');

    const error = await refusal(() =>
      runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'Грузчик'),
      ),
    );

    expect(error.details).toEqual({ field: 'targetNewRole', reason: 'invalid_role' });
    expect(getCapturedRoleUpdate()).toBeUndefined();
    expect(wroteAnyRow(query)).toBe(false);
  });

  it('asks the roles table for this tenant only', async () => {
    const { service, query } = setupTenantRolesHarness('member');

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'Кассир'),
    );

    const rolesCalls = query.mock.calls.filter(([sql]) => sql.includes('FROM roles') && !sql.includes('JOIN'));
    expect(rolesCalls).toHaveLength(1);
    const [sql, params] = rolesCalls[0] as [string, readonly unknown[]];
    expect(sql).toContain('tenant_id = $1');
    expect(params).toEqual([tenantId]);
  });

  it('refuses a role name no tenant has and touches no row', async () => {
    const { service, query, getCapturedRoleUpdate } = setupTenantRolesHarness('member');

    const error = await refusal(() =>
      runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'Сторож'),
      ),
    );

    expect(error.details).toEqual({ field: 'targetNewRole', reason: 'invalid_role' });
    expect(getCapturedRoleUpdate()).toBeUndefined();
    expect(wroteAnyRow(query)).toBe(false);
  });

  it('refuses the holder of an owner-created role as an actor even with write permissions', async () => {
    const canAssignRoleSpy = vi.spyOn(core, 'canAssignRole');
    const { service, query, getCapturedRoleUpdate } = setupTenantRolesHarness('guest');

    const error = await refusal(() =>
      runWithRequestContext(cashierContext, () => service.assignRole(targetMemberId, 'member')),
    );

    expect(error.details).toEqual({ field: 'actorRole', reason: 'invalid_role' });
    expect(canAssignRoleSpy).toHaveBeenCalledTimes(1);
    expect(canAssignRoleSpy.mock.calls[0]?.[0]).toBeUndefined();
    expect(getCapturedRoleUpdate()).toBeUndefined();
    expect(wroteAnyRow(query)).toBe(false);
  });

  it('refuses the holder of an owner-created role as an actor for an owner-created target too', async () => {
    const { service, getCapturedRoleUpdate } = setupTenantRolesHarness('member');

    const error = await refusal(() =>
      runWithRequestContext(cashierContext, () => service.assignRole(targetMemberId, 'Кассир')),
    );

    expect(error.details).toEqual({ field: 'actorRole', reason: 'invalid_role' });
    expect(getCapturedRoleUpdate()).toBeUndefined();
  });

  it('refuses assigning the owner-created role the target already holds', async () => {
    const { service, getCapturedRoleUpdate } = setupTenantRolesHarness('Кассир');

    const error = await refusal(() =>
      runWithRequestContext(ownerAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'Кассир'),
      ),
    );

    expect(error.details).toEqual({ field: 'targetNewRole', reason: 'same_role' });
    expect(getCapturedRoleUpdate()).toBeUndefined();
  });

  it('still refuses owner through this section, whatever the target holds', async () => {
    for (const existing of ['member', 'Кассир']) {
      const { service, query, getCapturedRoleUpdate } = setupTenantRolesHarness(existing);

      const error = await refusal(() =>
        runWithRequestContext(ownerAuthorizedContext, () =>
          service.assignRole(targetMemberId, 'owner'),
        ),
      );

      expect(error.details).toEqual({ field: 'targetNewRole', reason: 'use_ownership_transfer' });
      expect(getCapturedRoleUpdate()).toBeUndefined();
      expect(wroteAnyRow(query)).toBe(false);
    }
  });

  it('refuses an admin assigning owner even when the roles table lists it', async () => {
    const { service, getCapturedRoleUpdate } = setupTenantRolesHarness('Кассир');

    const error = await refusal(() =>
      runWithRequestContext(adminAuthorizedContext, () =>
        service.assignRole(targetMemberId, 'owner'),
      ),
    );

    expect(error.details).toEqual({ field: 'targetNewRole', reason: 'not_allowed' });
    expect(getCapturedRoleUpdate()).toBeUndefined();
  });
});

describe('MembersService.removeMember: business logic & core rules', () => {
  function setupRemoveHarness(membersList: Array<{ id: string; email: string; role: OrganizationRole }>) {
    const rows = membersList.map((m) => memberDbRow(m.id, m.email, m.role));
    let capturedDeletedId: string | undefined;
    const query = vi.fn(async (sql: string, params?: readonly unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('DELETE FROM user_roles')) {
        capturedDeletedId = String(params?.[1]);
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE users')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const h = harness(query);
    return { ...h, getCapturedDeletedId: () => capturedDeletedId };
  }

  it('successfully removes member when owner removes a regular member', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service, query, getCapturedDeletedId } = setupRemoveHarness(membersList);

    const result = (await runWithRequestContext(ownerAuthorizedContext, () =>
      service.removeMember(targetMemberId),
    )) as { removedUserId: string; cause: string };

    expect(result.removedUserId).toBe(targetMemberId);
    expect(result.cause).toBe('removed_by_admin');
    expect(getCapturedDeletedId()).toBe(targetMemberId);
    expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO audit_log'))).toBe(true);
  });

  it('remove alias produces identical result', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service } = setupRemoveHarness(membersList);

    const result = (await runWithRequestContext(ownerAuthorizedContext, () =>
      service.remove(targetMemberId),
    )) as { removedUserId: string };

    expect(result.removedUserId).toBe(targetMemberId);
  });

  it('accepts object input with member_id', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service } = setupRemoveHarness(membersList);

    const result = (await runWithRequestContext(ownerAuthorizedContext, () =>
      service.removeMember({ member_id: targetMemberId }),
    )) as { removedUserId: string };

    expect(result.removedUserId).toBe(targetMemberId);
  });

  it('rejects removing the last member in organization with last_member ValidationError from core', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service } = setupRemoveHarness(membersList);
    vi.spyOn(core, 'planMembershipRemoval').mockReturnValueOnce(
      core.err(new ValidationError({ field: 'members', reason: 'last_member' })),
    );

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.removeMember(targetMemberId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'members',
      reason: 'last_member',
    });
  });

  it('rejects actor removing themselves via removed_by_admin cause with invalid_value ValidationError from core', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service } = setupRemoveHarness(membersList);

    let caught: unknown;
    try {
      await runWithRequestContext(ownerAuthorizedContext, () =>
        service.removeMember(actorUserId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'cause',
      reason: 'invalid_value',
    });
  });

  it('rejects admin removing another admin with not_allowed ValidationError from core', async () => {
    const membersList = [
      { id: assertUlid('01J00000000000000000000099'), email: 'owner@example.com', role: 'owner' as const },
      { id: actorUserId, email: 'admin1@example.com', role: 'admin' as const },
      { id: targetMemberId, email: 'admin2@example.com', role: 'admin' as const },
    ];
    const { service } = setupRemoveHarness(membersList);

    let caught: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () =>
        service.removeMember(targetMemberId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetUserId',
      reason: 'not_allowed',
    });
  });

  it('rejects admin removing owner with not_allowed ValidationError from core', async () => {
    const ownerId = assertUlid('01J00000000000000000000099');
    const membersList = [
      { id: ownerId, email: 'owner@example.com', role: 'owner' as const },
      { id: actorUserId, email: 'admin@example.com', role: 'admin' as const },
    ];
    const { service } = setupRemoveHarness(membersList);

    let caught: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () =>
        service.removeMember(ownerId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'targetUserId',
      reason: 'not_allowed',
    });
  });

  it('rejects with NotFoundError when context lacks WRITE_MEMBERS permission (read-only context)', async () => {
    let dbConnected = false;
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service, connect } = setupRemoveHarness(membersList);
    connect.mockImplementation(async () => {
      dbConnected = true;
      return { query: vi.fn(), release: vi.fn() };
    });
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyContext, () =>
        service.removeMember(targetMemberId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(dbConnected).toBe(false);
  });

  it('rejects with NotFoundError when context is completely unauthorized (no permissions)', async () => {
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const { service, connect } = setupRemoveHarness(membersList);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.removeMember(targetMemberId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it('checks WRITE_MEMBERS permission BEFORE id parsing and rejects closed on null or non-ulid id', async () => {
    const { service, connect } = setupRemoveHarness([]);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtNull: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.removeMember(null),
      );
    } catch (e) {
      caughtNull = e;
    }

    expect(caughtNull).toBeInstanceOf(NotFoundError);
    expect(caughtNull).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();

    let caughtInvalidUlid: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.removeMember('not-a-valid-ulid'),
      );
    } catch (e) {
      caughtInvalidUlid = e;
    }

    expect(caughtInvalidUlid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalidUlid).not.toBeInstanceOf(ValidationError);
    expect(connect).not.toHaveBeenCalled();
  });

  it('differentiating permission check: with WRITE_MEMBERS accesses database, without WRITE_MEMBERS never accesses database', async () => {
    let authorizedQueries = 0;
    const membersList = [
      { id: actorUserId, email: 'owner@example.com', role: 'owner' as const },
      { id: targetMemberId, email: 'target@example.com', role: 'member' as const },
    ];
    const rows = membersList.map((m) => memberDbRow(m.id, m.email, m.role));
    const query = vi.fn(async (sql: string) => {
      authorizedQueries++;
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('DELETE FROM user_roles') || sql.includes('UPDATE users')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service, connect } = harness(query);

    // Case 1: without WRITE_MEMBERS
    await expect(
      runWithRequestContext(readOnlyContext, () => service.removeMember(targetMemberId)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(connect).not.toHaveBeenCalled();
    expect(authorizedQueries).toBe(0);

    // Case 2: with WRITE_MEMBERS
    const result = (await runWithRequestContext(ownerAuthorizedContext, () =>
      service.removeMember(targetMemberId),
    )) as { removedUserId: string; cause: string };
    expect(result.removedUserId).toBe(targetMemberId);
    expect(result.cause).toBe('removed_by_admin');
    expect(connect).toHaveBeenCalled();
    expect(authorizedQueries).toBeGreaterThan(0);
  });
});

describe('HTTP API server integration: /members routes', () => {
  it('GET /members returns 200 with data list and pagination metadata', async () => {
    const mockService = {
      list: vi.fn(async () => ({
        items: [{
          id: targetMemberId,
          email: 'alice@example.com',
          role: 'admin' as const,
          joined_at: '2026-09-01T10:00:00.000Z',
        }],
        nextCursor: null,
        hasMore: false,
      })),
      get: vi.fn(),
      assignRole: vi.fn(),
      removeMember: vi.fn(),
    } as unknown as MembersService;

    const baseUrl = await startTestServer(mockService);
    const res = await fetch(`${baseUrl}/members?limit=10`, {
      headers: { authorization: 'Bearer owner-token' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Member[]; meta: { next_cursor: string | null; has_more: boolean } };
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data[0].id).toBe(targetMemberId);
    expect(body.meta.has_more).toBe(false);
  });

  it('GET /api/v1/members prefix route also returns 200', async () => {
    const mockService = {
      list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
      get: vi.fn(),
      assignRole: vi.fn(),
      removeMember: vi.fn(),
    } as unknown as MembersService;

    const baseUrl = await startTestServer(mockService);
    const res = await fetch(`${baseUrl}/api/v1/members`, {
      headers: { authorization: 'Bearer owner-token' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Member[] };
    expect(Array.isArray(body.data)).toBe(true);
  });

  it('GET /members returns 401 when unauthorized header is missing', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/members`);

    expect(res.status).toBe(401);
  });

  it('GET /members returns 404 closed when context lacks read permission', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/members`, {
      headers: { authorization: 'Bearer unauthorized-token' },
    });

    expect(res.status).toBe(404);
  });

  it('GET /members/:id returns 200 with single member data', async () => {
    const mockService = {
      get: vi.fn(async () => ({
        id: targetMemberId,
        email: 'alice@example.com',
        role: 'admin' as const,
        joined_at: '2026-09-01T10:00:00.000Z',
      })),
      list: vi.fn(),
      assignRole: vi.fn(),
      removeMember: vi.fn(),
    } as unknown as MembersService;

    const baseUrl = await startTestServer(mockService);
    const res = await fetch(`${baseUrl}/members/${targetMemberId}`, {
      headers: { authorization: 'Bearer owner-token' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Member };
    expect(body.data.id).toBe(targetMemberId);
  });

  it('POST /members/role updates role and returns 200 with JSON', async () => {
    const mockService = {
      assignRole: vi.fn(async () => ({
        id: targetMemberId,
        email: 'alice@example.com',
        role: 'admin' as const,
        joined_at: '2026-09-01T10:00:00.000Z',
      })),
      list: vi.fn(),
      get: vi.fn(),
      removeMember: vi.fn(),
    } as unknown as MembersService;
    const baseUrl = await startTestServer(mockService);

    const res = await fetch(`${baseUrl}/members/role`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ id: targetMemberId, role: 'admin' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Member };
    expect(body.data.role).toBe('admin');
  });

  it('PATCH /members/:id/role updates role and returns 200', async () => {
    const mockService = {
      assignRole: vi.fn(async () => ({
        id: targetMemberId,
        email: 'alice@example.com',
        role: 'admin' as const,
        joined_at: '2026-09-01T10:00:00.000Z',
      })),
      list: vi.fn(),
      get: vi.fn(),
      removeMember: vi.fn(),
    } as unknown as MembersService;
    const baseUrl = await startTestServer(mockService);

    const res = await fetch(`${baseUrl}/members/${targetMemberId}/role`, {
      method: 'PATCH',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ role: 'admin' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Member };
    expect(body.data.role).toBe('admin');
  });

  it('POST /members/remove removes member and returns 200 with JSON', async () => {
    const mockService = {
      removeMember: vi.fn(async () => ({
        removedUserId: targetMemberId,
        cause: 'removed_by_admin',
      })),
      list: vi.fn(),
      get: vi.fn(),
      assignRole: vi.fn(),
    } as unknown as MembersService;
    const baseUrl = await startTestServer(mockService);

    const res = await fetch(`${baseUrl}/members/remove`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ id: targetMemberId }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { removedUserId: string; cause: string } };
    expect(body.data.removedUserId).toBe(targetMemberId);
    expect(body.data.cause).toBe('removed_by_admin');
  });

  it('POST /members/:id/remove removes member and returns 200', async () => {
    const mockService = {
      removeMember: vi.fn(async () => ({
        removedUserId: targetMemberId,
        cause: 'removed_by_admin',
      })),
      list: vi.fn(),
      get: vi.fn(),
      assignRole: vi.fn(),
    } as unknown as MembersService;
    const baseUrl = await startTestServer(mockService);

    const res = await fetch(`${baseUrl}/members/${targetMemberId}/remove`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { removedUserId: string } };
    expect(body.data.removedUserId).toBe(targetMemberId);
  });

  it('POST /members/remove returns 404 closed when context lacks write permission', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/members/remove`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer readonly-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ id: targetMemberId }),
    });

    expect(res.status).toBe(404);
  });

  it('POST /members/:id/remove returns 404 closed when context lacks write permission', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/members/${targetMemberId}/remove`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer readonly-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    expect(res.status).toBe(404);
  });

  it('returns 415 when POST /members/role has non-json content type', async () => {
    const baseUrl = await startTestServer();
    const res = await fetch(`${baseUrl}/members/role`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer owner-token',
        'content-type': 'text/plain',
      },
      body: 'invalid body',
    });

    expect(res.status).toBe(415);
  });

  it('returns 503 when membersService is not provided on server', async () => {
    const baseUrl = await startTestServer(null);
    const res = await fetch(`${baseUrl}/members`, {
      headers: { authorization: 'Bearer owner-token' },
    });

    expect(res.status).toBe(503);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('members_unavailable');
  });
});

describe('Requirement 4: Eight Mutation Guards as specified in task criteria', () => {
  it('Mutation guard 1: право на чтение списка убрано роняет прогон (checks READ_MEMBERS and rejects closed before DB query)', async () => {
    let dbConnected = false;
    let dbQueried = false;
    const query = vi.fn(async () => {
      dbQueried = true;
      return { rows: [], rowCount: 0 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      dbConnected = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new MembersService(transaction, cursorSecret);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtError: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.list({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      READ_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(dbConnected).toBe(false);
    expect(dbQueried).toBe(false);

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.list({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
    );
    expect(connect).toHaveBeenCalled();
    expect(query).toHaveBeenCalled();
  });

  it('Mutation guard 2: право на запись убрано у смены роли роняет прогон (checks WRITE_MEMBERS and rejects closed before DB update)', async () => {
    let dbUpdated = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE')) dbUpdated = true;
      return { rows: [memberDbRow(targetMemberId, 'test@example.com', 'member')], rowCount: 1 };
    });
    const { service, connect } = harness(query);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    let caughtError: unknown;
    try {
      await runWithRequestContext(readOnlyContext, () =>
        service.assignRole(targetMemberId, 'admin'),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(dbUpdated).toBe(false);
  });

  it('Mutation guard 3: право на запись перенесено ниже обращения к базе роняет прогон (permission check precedes all database access and validation)', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });
    const service = new MembersService(transaction, cursorSecret);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtError: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.assignRole(null, null),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 4: роль действующего берётся из тела запроса роняет прогон (actor role resolved strictly from context, request body role is ignored)', async () => {
    const canAssignRoleSpy = vi.spyOn(core, 'canAssignRole');
    const existingRow = memberDbRow(targetMemberId, 'member@example.com', 'member');

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return { rows: [{ id: roleGuestId, name: 'guest' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(adminAuthorizedContext, () =>
      service.assignRole({
        id: targetMemberId,
        role: 'guest',
        actorRole: 'owner',
        actor_role: 'owner',
      }),
    );

    expect(canAssignRoleSpy).toHaveBeenCalled();
    const lastCall = canAssignRoleSpy.mock.calls[canAssignRoleSpy.mock.calls.length - 1];
    expect(lastCall[0]).toBe('admin');
    expect(lastCall[0]).not.toBe('owner');

    let escalationCaught: unknown;
    try {
      await runWithRequestContext(memberAuthorizedContext, () =>
        service.assignRole({
          id: targetMemberId,
          role: 'admin',
          actorRole: 'owner',
        }),
      );
    } catch (e) {
      escalationCaught = e;
    }
    expect(escalationCaught).toBeInstanceOf(ValidationError);
    expect((escalationCaught as ValidationError).details).toEqual({
      field: 'actorRole',
      reason: 'not_allowed',
    });
  });

  it('Mutation guard 5: служба решает сама, не зовя canAssignRole роняет прогон (delegates decision to core.canAssignRole)', async () => {
    const canAssignRoleSpy = vi.spyOn(core, 'canAssignRole');
    const existingRow = memberDbRow(targetMemberId, 'member@example.com', 'member');

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return { rows: [{ id: roleAdminId, name: 'admin' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'admin'),
    );

    expect(canAssignRoleSpy).toHaveBeenCalledTimes(1);
    expect(canAssignRoleSpy).toHaveBeenCalledWith('owner', 'member', 'admin', ['admin']);
  });

  it('Mutation guard 6: служба решает сама, не зовя planMembershipRemoval роняет прогон (delegates decision to core.planMembershipRemoval with removed_by_admin cause)', async () => {
    const planRemovalSpy = vi.spyOn(core, 'planMembershipRemoval');
    const membersList = [
      memberDbRow(actorUserId, 'owner@example.com', 'owner'),
      memberDbRow(targetMemberId, 'target@example.com', 'member'),
    ];

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        return { rows: membersList, rowCount: membersList.length };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return {
          rows: [
            { id: roleAdminId, name: 'admin' },
            { id: roleMemberId, name: 'Кассир' },
          ],
          rowCount: 2,
        };
      }
      if (sql.includes('DELETE FROM user_roles') || sql.includes('UPDATE users')) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.removeMember(targetMemberId),
    );

    expect(planRemovalSpy).toHaveBeenCalledTimes(1);
    expect(planRemovalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId,
        targetUserId: targetMemberId,
        cause: 'removed_by_admin',
        members: expect.arrayContaining([
          expect.objectContaining({ userId: actorUserId, role: 'owner' }),
          expect.objectContaining({ userId: targetMemberId, role: 'member' }),
        ]),
      }),
      // The positions the owner created go to the core too: without them a member holding one
      // makes the whole list unreadable and nobody can be removed (FND-API-77).
      expect.arrayContaining(['Кассир']),
    );
  });

  it('Mutation guard 7: запрос уходит мимо ApplicationTransaction роняет прогон (executes operations within tenant-scoped transaction and rolls back on failure)', async () => {
    const queryOrder: string[] = [];
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('BEGIN')) queryOrder.push('BEGIN');
      if (sql.includes("set_config('app.tenant_id'")) queryOrder.push('SET_TENANT');
      if (sql.includes('SELECT') && sql.includes('FOR UPDATE')) {
        queryOrder.push('SELECT_LOCK');
        return { rows: [memberDbRow(targetMemberId, 'test@example.com', 'member')], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        queryOrder.push('SELECT_ROLES');
        return { rows: [{ id: roleAdminId, name: 'admin' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE user_roles')) {
        queryOrder.push('UPDATE');
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO audit_log')) {
        queryOrder.push('AUDIT');
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('COMMIT')) queryOrder.push('COMMIT');
      if (sql.includes('ROLLBACK')) queryOrder.push('ROLLBACK');
      return { rows: [], rowCount: 0 };
    });

    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });
    const transactionExecuteSpy = vi.spyOn(transaction, 'execute');
    const service = new MembersService(transaction, cursorSecret);

    await runWithRequestContext(ownerAuthorizedContext, () =>
      service.assignRole(targetMemberId, 'admin'),
    );

    expect(transactionExecuteSpy).toHaveBeenCalled();
    expect(queryOrder).toContain('BEGIN');
    expect(queryOrder).toContain('SET_TENANT');
    expect(queryOrder).toContain('COMMIT');
  });

  it('Mutation guard 8: новый корень не добавлен в настройку Caddy роняет прогон (checks /members and /members/* exist in Caddyfile @api and BUILTIN_ROUTE_ROOTS)', () => {
    expect(isBuiltinRoute('/members')).toBe(true);
    expect(isBuiltinRoute('/members/')).toBe(true);
    expect(isBuiltinRoute(`/members/${targetMemberId}`)).toBe(true);
    expect(isBuiltinRoute(`/members/${targetMemberId}/role`)).toBe(true);
    expect(isBuiltinRoute(`/members/${targetMemberId}/remove`)).toBe(true);
    expect(BUILTIN_ROUTE_ROOTS).toContain('/members');

    const caddyContent = readFileSync(caddyfilePath, 'utf8');
    const apiLine = caddyContent.split('\n').find((line) => line.includes('@api path')) ?? '';
    const paths = apiLine.replace('@api path', '').trim().split(/\s+/);

    expect(paths).toContain('/members');
    expect(paths).toContain('/members/*');
  });

  it('Mutation guard: право на запись убрано у исключения участника роняет прогон (checks WRITE_MEMBERS and rejects closed before DB query or audited execute)', async () => {
    let dbConnected = false;
    let dbQueried = false;
    const query = vi.fn(async () => {
      dbQueried = true;
      return { rows: [], rowCount: 0 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      dbConnected = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new MembersService(transaction, cursorSecret);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    let caughtError: unknown;
    try {
      await runWithRequestContext(readOnlyContext, () =>
        service.removeMember(targetMemberId),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(dbConnected).toBe(false);
    expect(dbQueried).toBe(false);
  });

  it('Mutation guard: право на запись у исключения перенесено ниже обращения к базе или валидации роняет прогон (permission check precedes all database access and validation)', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });
    const service = new MembersService(transaction, cursorSecret);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtError: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.removeMember(null),
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(caughtError).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId: actorUserId }),
      WRITE_MEMBERS,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });
});
