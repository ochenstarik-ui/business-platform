import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  encodeCursor,
  hashOneTimeSecret,
  INVITE_MAX_PENDING_PER_EMAIL,
  INVITE_TTL_MS,
  issueOneTimeSecret,
  NotFoundError,
  permission,
  ValidationError,
  type InviteRole,
  type InviteState,
} from '@krona/core';

import * as auth from '../src/authorization.js';
import {
  INVITE_FIELDS,
  InvitesService,
  parseInviteListOptions,
  READ_INVITES,
  WRITE_INVITES,
  type Invite,
  type InviteListOptions,
} from '../src/invites.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { createApiServer } from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const cursorSecret = 'invite-test-cursor-secret-at-least-32-bytes!';
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const firstInviteId = assertUlid('01J00000000000000000000010');
const secondInviteId = assertUlid('01J00000000000000000000011');
const thirdInviteId = assertUlid('01J00000000000000000000012');
const newInviteId = assertUlid('01J00000000000000000000099');
const roleId = assertUlid('01J00000000000000000000050');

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

const authorizedPermissions = [
  permission('contacts:read'),
  permission('contacts:write'),
  permission('invites:read'),
  permission('invites:write'),
  permission('organization:read'),
  permission('organization:write'),
];
const authorizedContext = context(authorizedPermissions);
const readOnlyPermissions = [
  permission('contacts:read'),
  permission('invites:read'),
  permission('organization:read'),
];
const readOnlyContext = context(readOnlyPermissions);
const unauthorizedContext = context([]);

function generateValidSecretAndHash(): { secret: string; hash: string } {
  const issued = issueOneTimeSecret((size) => randomBytes(size));
  return { secret: issued.secret, hash: issued.secretHash };
}

function inviteDbRow(
  id: string,
  email: string,
  options?: Partial<{
    role: InviteRole;
    role_id: string;
    invited_by: string;
    state: InviteState;
    token_hash: string;
    expires_at: Date;
    created_at: Date;
    accepted_at: Date | null;
  }>,
) {
  const { hash } = generateValidSecretAndHash();
  return {
    id,
    tenant_id: tenantId,
    email,
    email_lower: email.toLowerCase(),
    role: options?.role ?? 'member',
    role_id: options?.role_id ?? roleId,
    invited_by: options?.invited_by ?? userId,
    state: options?.state ?? 'pending',
    token_hash: options?.token_hash ?? hash,
    expires_at: options?.expires_at ?? new Date(Date.now() + INVITE_TTL_MS),
    created_at: options?.created_at ?? new Date('2026-09-17T00:00:00.000Z'),
    accepted_at: options?.accepted_at ?? null,
  };
}

function harness(query: TransactionClient['query']) {
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const createId = vi.fn(() => newInviteId);
  const service = new InvitesService(
    transaction,
    cursorSecret,
    createId,
  );
  return {
    connect,
    client,
    transaction,
    createId,
    service,
  };
}

const defaultListOptions: InviteListOptions = {
  limit: 2,
  sort: { field: 'id', direction: 'asc' },
};

const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
  );
});

// Сроки приглашений в образцах ниже записаны датами (создано 17.09, истекает 24.09), а сервис
// берёт текущее время сам. Без закреплённых часов проверки начинают падать по календарю.
// Подменяется только Date: таймеры и сокеты проверок маршрутов работают как обычно.
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-17T12:00:00.000Z'));
});

afterAll(() => {
  vi.useRealTimers();
});

describe('parseInviteListOptions', () => {
  it('exposes the exact allowed whitelist of invite fields', () => {
    expect(INVITE_FIELDS).toEqual([
      'id',
      'email',
      'role_id',
      'state',
      'created_at',
      'expires_at',
      'accepted_at',
    ]);
  });

  it('builds valid sort, filter, and pagination options from URL query parameters', () => {
    const params = new URLSearchParams(
      'sort=email&direction=desc&filter_field=state&filter_op=eq&filter_value=pending&limit=15&query=user%40test',
    );
    const options = parseInviteListOptions(params);
    expect(options).toMatchObject({
      limit: 15,
      sort: { field: 'email', direction: 'desc' },
      filter: { field: 'state', op: 'eq', value: 'pending' },
      query: 'user@test',
    });
  });

  it('defaults sort to id ascending and limit when query parameters are empty', () => {
    const options = parseInviteListOptions(new URLSearchParams());
    expect(options.sort).toEqual({ field: 'id', direction: 'asc' });
    expect(options.limit).toBeGreaterThanOrEqual(1);
    expect(options.limit).toBeLessThanOrEqual(200);
  });

  it('rejects forbidden sort fields outside whitelist with ValidationError', () => {
    const forbidden = ['tenant_id', 'token_hash', 'invited_by', 'secret', 'password'];
    for (const field of forbidden) {
      expect(() => parseInviteListOptions(new URLSearchParams(`sort=${field}`))).toThrowError(
        ValidationError,
      );
      try {
        parseInviteListOptions(new URLSearchParams(`sort=${field}`));
      } catch (error: unknown) {
        expect((error as ValidationError).details).toEqual({
          field: 'sort',
          reason: 'field_not_allowed',
        });
      }
    }
  });

  it('rejects invalid sort direction with ValidationError', () => {
    expect(() =>
      parseInviteListOptions(new URLSearchParams('sort=email&direction=sideways')),
    ).toThrowError(ValidationError);
    try {
      parseInviteListOptions(new URLSearchParams('sort=email&direction=sideways'));
    } catch (error: unknown) {
      expect((error as ValidationError).details).toEqual({
        field: 'direction',
        reason: 'invalid_direction',
      });
    }
  });

  it('rejects offset pagination (page parameter) with ValidationError requiring cursor', () => {
    expect(() => parseInviteListOptions(new URLSearchParams('page=2'))).toThrowError(
      ValidationError,
    );
    try {
      parseInviteListOptions(new URLSearchParams('page=2'));
    } catch (error: unknown) {
      expect((error as ValidationError).details).toEqual({
        field: 'page',
        reason: 'cursor_required',
      });
    }
  });

  it('rejects non-positive and out-of-range limits with ValidationError', () => {
    for (const badLimit of ['0', '-5', '999999']) {
      expect(() => parseInviteListOptions(new URLSearchParams(`limit=${badLimit}`))).toThrowError(
        ValidationError,
      );
      try {
        parseInviteListOptions(new URLSearchParams(`limit=${badLimit}`));
      } catch (error: unknown) {
        expect((error as ValidationError).details).toEqual({
          field: 'limit',
          reason: 'invalid_limit',
        });
      }
    }
  });
});

describe('InvitesService constructor', () => {
  it('rejects cursor secrets shorter than 32 bytes to enforce cursor security', () => {
    const transaction = new ApplicationTransaction({ connect: vi.fn() });
    expect(() => new InvitesService(transaction, 'short-secret-under-32-chars')).toThrow();
  });

  it('accepts cursor secrets of 32 bytes or more', () => {
    const transaction = new ApplicationTransaction({ connect: vi.fn() });
    expect(
      () => new InvitesService(transaction, '0123456789abcdef0123456789abcdef!'),
    ).not.toThrow();
  });
});

describe('InvitesService.issue: issuance, secrets, hashing, and authorization', () => {
  it('Mutation guard 1 & 2: checks actor permission BEFORE database access and rejects closed with NotFoundError', async () => {
    const executedQueries: string[] = [];
    const query = vi.fn(async (sql: string) => {
      executedQueries.push(sql);
      if (sql.includes('FROM roles')) return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
      if (sql.includes('FROM invites') && sql.includes('SELECT')) return { rows: [], rowCount: 0 };
      if (sql.includes('INSERT INTO invites')) {
        return {
          rows: [
            inviteDbRow(newInviteId, 'newbie@example.com', {
              role: 'member',
              token_hash: 'hash-placeholder',
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });
    const { service, connect, createId } = harness(query);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Case A: Read-only context (has contacts:read, invites:read, etc. but NOT WRITE_INVITES)
    await expect(
      runWithRequestContext(readOnlyContext, () =>
        service.issue({ email: 'newbie@example.com', role: 'member', role_id: roleId }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(requirePermissionSpy).toHaveBeenCalled();
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      WRITE_INVITES,
    );
    expect(createId).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(executedQueries).toHaveLength(0);

    // Case B: Completely unauthorized context (no permissions at all)
    await expect(
      runWithRequestContext(unauthorizedContext, () =>
        service.issue({ email: 'newbie@example.com', role: 'member', role_id: roleId }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(createId).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 1 & 2 ordering: checks permission BEFORE body validation and rejects unauthorized even on non-object body', async () => {
    const query = vi.fn();
    const { service, connect, createId } = harness(query);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Passing null. If actor had WRITE_INVITES, body validation would throw ValidationError('body', 'invalid_object').
    // But because actor lacks permission and permission guard MUST run first before body validation,
    // it MUST reject closed with NotFoundError without reaching body validation.
    await expect(
      runWithRequestContext(unauthorizedContext, () => service.issue(null)),
    ).rejects.toBeInstanceOf(NotFoundError);

    try {
      await runWithRequestContext(unauthorizedContext, () => service.issue(null));
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error).not.toBeInstanceOf(ValidationError);
    }

    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      WRITE_INVITES,
    );
    expect(createId).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 1 differentiating: with WRITE_INVITES writes to database, without WRITE_INVITES never reaches database or ID generation', async () => {
    let authorizedDbWrites = 0;
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO invites')) {
        authorizedDbWrites += 1;
        const row = inviteDbRow(newInviteId, 'diff@example.com', {
          role: 'member',
          token_hash: (params?.[6] ?? params?.[7]) as string,
        });
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service, connect, createId } = harness(query);
    const payload = { email: 'diff@example.com', role: 'member' as InviteRole, role_id: roleId };

    // 1. Without WRITE_INVITES: fails closed, DB write count remains 0, connect and createId not called.
    await expect(
      runWithRequestContext(readOnlyContext, () => service.issue(payload)),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(authorizedDbWrites).toBe(0);
    expect(createId).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();

    // 2. With WRITE_INVITES: succeeds, DB write count increments to 1, ID generated.
    const result = await runWithRequestContext(authorizedContext, () => service.issue(payload));
    expect(result.id).toBe(newInviteId);
    expect(authorizedDbWrites).toBe(1);
    expect(createId).toHaveBeenCalledTimes(1);
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('Mutation guard 3 & 4: writes secret hash into token_hash, NEVER raw secret into DB, and does NOT leak hash in return', async () => {
    const existingInvitesInDb: unknown[] = [];
    const insertedRows: unknown[] = [];

    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: existingInvitesInDb, rowCount: existingInvitesInDb.length };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO invites')) {
        const row = inviteDbRow(newInviteId, 'newbie@example.com', {
          role: 'member',
          token_hash: (params?.[6] ?? params?.[7]) as string,
        });
        insertedRows.push(row);
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const result = await runWithRequestContext(authorizedContext, () =>
      service.issue({ email: 'newbie@example.com', role: 'member', role_id: roleId }),
    );

    const secretValue = result.secret ?? result.token;
    expect(typeof secretValue).toBe('string');
    expect(secretValue.length).toBeGreaterThanOrEqual(32);

    const hashRes = hashOneTimeSecret(secretValue);
    expect(hashRes.ok).toBe(true);
    if (!hashRes.ok) throw hashRes.error;
    const computedHash = hashRes.value;

    const insertCall = query.mock.calls.find(([sql]) => sql.includes('INSERT INTO invites'));
    expect(insertCall).toBeDefined();
    const [insertSql, insertParams] = insertCall!;

    expect(insertSql).not.toContain(secretValue);
    expect(insertParams).not.toContain(secretValue);
    expect(insertParams).toContain(computedHash);

    expect(result).not.toHaveProperty('token_hash');
    expect(result).not.toHaveProperty('secretHash');
    expect(result).not.toHaveProperty('secret_hash');
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(computedHash);

    expect(result.id).toBe(newInviteId);
    expect(result.email).toBe('newbie@example.com');
    expect(result.role).toBe('member');
    expect(result.state).toBe('pending');
    expect(result.accepted_at).toBeNull();
  });

  it('Mutation guard 5: delegates issuance rules to core.issueInvite (rejects owner role, invalid email, limits)', async () => {
    const issueSpy = vi.spyOn(core, 'issueInvite');

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM roles')) {
        return { rows: [{ id: roleId, name: 'owner' }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.issue({ email: 'owner@example.com', role: 'owner' }),
      ),
    ).rejects.toThrowError(ValidationError);

    expect(issueSpy).toHaveBeenCalled();
    try {
      await runWithRequestContext(authorizedContext, () =>
        service.issue({ email: 'owner@example.com', role: 'owner' }),
      );
    } catch (err) {
      expect((err as ValidationError).details).toEqual({
        field: 'role',
        reason: 'not_allowed',
      });
    }

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.issue({ email: 'invalid-email-address', role: 'member' }),
      ),
    ).rejects.toThrowError(ValidationError);
  });

  it('Mutation guard 5: delegates pending invitations limit to core (INVITE_MAX_PENDING_PER_EMAIL)', async () => {
    const pendingInvites = [
      inviteDbRow(firstInviteId, 'capped@example.com', { state: 'pending' }),
      inviteDbRow(secondInviteId, 'capped@example.com', { state: 'pending' }),
      inviteDbRow(thirdInviteId, 'capped@example.com', { state: 'pending' }),
    ];

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites') && sql.includes('SELECT')) {
        return { rows: pendingInvites, rowCount: pendingInvites.length };
      }
      if (sql.includes('FROM roles')) {
        return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    expect(pendingInvites.length).toBe(INVITE_MAX_PENDING_PER_EMAIL);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.issue({ email: 'capped@example.com', role: 'member' }),
      ),
    ).rejects.toThrowError(ValidationError);

    try {
      await runWithRequestContext(authorizedContext, () =>
        service.issue({ email: 'capped@example.com', role: 'member' }),
      );
    } catch (err) {
      expect((err as ValidationError).details).toEqual({
        field: 'email',
        reason: 'too_many_pending',
      });
    }
  });

  it('Mutation guard 7: executes issuance strictly via ApplicationTransaction', async () => {
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM roles')) return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
      if (sql.includes('FROM invites') && sql.includes('SELECT')) return { rows: [], rowCount: 0 };
      if (sql.includes('INSERT INTO invites')) {
        return {
          rows: [
            inviteDbRow(newInviteId, 'tx@example.com', {
              role: 'member',
              token_hash: (params?.[6] ?? params?.[7]) as string,
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });

    const { service, transaction } = harness(query);
    const txSpy = vi.spyOn(transaction, 'execute');

    await runWithRequestContext(authorizedContext, () =>
      service.issue({ email: 'tx@example.com', role: 'member' }),
    );

    expect(txSpy).toHaveBeenCalled();
  });
});

describe('InvitesService.accept: verification, state transition, and core delegation', () => {
  it('Mutation guard 5: delegates acceptance validation to core.acceptInvite', async () => {
    const acceptSpy = vi.spyOn(core, 'acceptInvite');
    const { secret, hash: secretHash } = generateValidSecretAndHash();

    const existingRow = inviteDbRow(firstInviteId, 'alice@example.com', {
      token_hash: secretHash,
      state: 'pending',
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...existingRow, state: 'accepted', accepted_at: new Date() }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await runWithRequestContext(authorizedContext, () =>
      service.accept({ email: 'alice@example.com', secret }),
    );
    expect(acceptSpy).toHaveBeenCalled();
  });

  it('Mutation guard 6: updates state to accepted with accepted_at timestamp in database and return', async () => {
    const { secret, hash: secretHash } = generateValidSecretAndHash();

    const existingRow = inviteDbRow(firstInviteId, 'alice@example.com', {
      token_hash: secretHash,
      state: 'pending',
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...existingRow, state: 'accepted', accepted_at: new Date('2026-09-17T01:00:00.000Z') }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const accepted = await runWithRequestContext(authorizedContext, () =>
      service.accept({ email: 'alice@example.com', secret }),
    );

    const updateCall = query.mock.calls.find(([sql]) => sql.includes('UPDATE invites'));
    expect(updateCall).toBeDefined();
    const [updateSql, updateParams] = updateCall!;

    expect(updateSql).toMatch(/state\s*=\s*'accepted'|state\s*=\s*\$/);
    if (/state\s*=\s*\$/.test(updateSql)) {
      expect(updateParams).toContain('accepted');
    }
    expect(updateSql).toMatch(/accepted_at/);

    expect(accepted.state).toBe('accepted');
    expect(accepted.accepted_at).not.toBeNull();
    expect(accepted).not.toHaveProperty('token_hash');
    expect(accepted).not.toHaveProperty('secretHash');
  });

  it('rejects acceptance when invitation has expired with ValidationError', async () => {
    const { secret, hash: secretHash } = generateValidSecretAndHash();

    const expiredRow = inviteDbRow(firstInviteId, 'expired@example.com', {
      token_hash: secretHash,
      state: 'pending',
      created_at: new Date(Date.now() - 2 * INVITE_TTL_MS),
      expires_at: new Date(Date.now() - INVITE_TTL_MS),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [expiredRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'expired@example.com', secret }),
      ),
    ).rejects.toThrowError(ValidationError);

    try {
      await runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'expired@example.com', secret }),
      );
    } catch (err) {
      expect((err as ValidationError).details).toEqual({
        field: 'invite',
        reason: 'expired',
      });
    }
  });

  it('rejects acceptance when invitation is already accepted with ValidationError', async () => {
    const { secret, hash: secretHash } = generateValidSecretAndHash();

    const alreadyAcceptedRow = inviteDbRow(firstInviteId, 'bob@example.com', {
      token_hash: secretHash,
      state: 'accepted',
      accepted_at: new Date('2026-09-17T00:10:00.000Z'),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [alreadyAcceptedRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'bob@example.com', secret }),
      ),
    ).rejects.toThrowError(ValidationError);

    try {
      await runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'bob@example.com', secret }),
      );
    } catch (err) {
      expect((err as ValidationError).details).toEqual({
        field: 'invite',
        reason: 'already_accepted',
      });
    }
  });

  it('rejects acceptance when email does not match invitation with ValidationError', async () => {
    const { secret, hash: secretHash } = generateValidSecretAndHash();

    const targetRow = inviteDbRow(firstInviteId, 'original@example.com', {
      token_hash: secretHash,
      state: 'pending',
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [targetRow], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'different@example.com', secret }),
      ),
    ).rejects.toThrowError(ValidationError);

    try {
      await runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'different@example.com', secret }),
      );
    } catch (err) {
      expect((err as ValidationError).details).toEqual({
        field: 'email',
        reason: 'mismatch',
      });
    }
  });

  it('throws NotFoundError when secret token hash does not match any invite in database', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.accept({ email: 'nobody@example.com', secret: 'A'.repeat(43) }),
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('InvitesService.list and cursor pagination', () => {
  it('requires read permission before opening a database connection', async () => {
    const { service, connect } = harness(vi.fn());
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    await expect(
      runWithRequestContext(unauthorizedContext, () => service.list(defaultListOptions)),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      READ_INVITES,
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it('lists invites with cursor pagination and does not leak token_hash in returned items', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites')) {
        return {
          rows: [
            inviteDbRow(firstInviteId, 'first@example.com'),
            inviteDbRow(secondInviteId, 'second@example.com'),
            inviteDbRow(thirdInviteId, 'third@example.com'),
          ],
          rowCount: 3,
        };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const page = await runWithRequestContext(authorizedContext, () =>
      service.list(defaultListOptions),
    );

    expect(page.items.map((inv) => inv.id)).toEqual([firstInviteId, secondInviteId]);
    expect(page.hasMore).toBe(true);

    const secondCursor = encodeCursor(secondInviteId, cursorSecret);
    expect(secondCursor.ok).toBe(true);
    if (!secondCursor.ok) throw secondCursor.error;
    expect(page.nextCursor).toBe(secondCursor.value);

    for (const item of page.items) {
      expect(item).not.toHaveProperty('token_hash');
      expect(item).not.toHaveProperty('secretHash');
      expect(item).not.toHaveProperty('token');
      expect(item).not.toHaveProperty('secret');
    }
  });

  it('rejects forged cursors before opening a database connection', async () => {
    const { service, connect } = harness(vi.fn());
    const validRes = encodeCursor(firstInviteId, cursorSecret);
    expect(validRes.ok).toBe(true);
    if (!validRes.ok) throw validRes.error;
    const valid = validRes.value;
    const forged = `${valid.slice(0, -1)}${valid.endsWith('A') ? 'B' : 'A'}`;

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.list({ ...defaultListOptions, cursor: forged as typeof valid }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(connect).not.toHaveBeenCalled();
  });

  it('rejects cursors encrypted with foreign secret key before opening database connection', async () => {
    const { service, connect } = harness(vi.fn());
    const foreignRes = encodeCursor(firstInviteId, 'foreign-secret-at-least-32-chars-long!');
    expect(foreignRes.ok).toBe(true);
    if (!foreignRes.ok) throw foreignRes.error;

    await expect(
      runWithRequestContext(authorizedContext, () =>
        service.list({ ...defaultListOptions, cursor: foreignRes.value }),
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    expect(connect).not.toHaveBeenCalled();
  });
});

describe('InvitesService.get', () => {
  it('requires read permission before opening a database connection', async () => {
    const { service, connect } = harness(vi.fn());
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    await expect(
      runWithRequestContext(unauthorizedContext, () => service.get(firstInviteId)),
    ).rejects.toBeInstanceOf(NotFoundError);

    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      READ_INVITES,
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it('throws NotFoundError when invite does not exist', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    await expect(
      runWithRequestContext(authorizedContext, () => service.get(firstInviteId)),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('returns invite record without leaking token_hash or secret', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites')) {
        return {
          rows: [inviteDbRow(firstInviteId, 'view@example.com')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const invite = await runWithRequestContext(authorizedContext, () =>
      service.get(firstInviteId),
    );

    expect(invite.id).toBe(firstInviteId);
    expect(invite.email).toBe('view@example.com');
    expect(invite).not.toHaveProperty('token_hash');
    expect(invite).not.toHaveProperty('secretHash');
    expect(invite).not.toHaveProperty('token');
    expect(invite).not.toHaveProperty('secret');
  });

  it('handles database row with null token_hash without crashing or leaking', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites')) {
        const row = inviteDbRow(firstInviteId, 'nohash@example.com');
        (row as Record<string, unknown>).token_hash = null;
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const invite = await runWithRequestContext(authorizedContext, () =>
      service.get(firstInviteId),
    );

    expect(invite.id).toBe(firstInviteId);
    expect(invite.email).toBe('nohash@example.com');
    expect(invite).not.toHaveProperty('token_hash');
  });

  it('preserves terminal revoked state and dates without corruption', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites')) {
        const row = inviteDbRow(firstInviteId, 'revoked@example.com', {
          state: 'revoked',
        });
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const invite = await runWithRequestContext(authorizedContext, () =>
      service.get(firstInviteId),
    );

    expect(invite.id).toBe(firstInviteId);
    expect(invite.state).toBe('revoked');
  });
});

describe('API server routes integration: /invites', () => {
  function createMockSessionService() {
    return {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context: {
          tenantId,
          userId,
          roles: [],
          permissions: authorizedPermissions,
          locale: 'en-US',
          requestId: '01J00000000000000000000003',
        },
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
  }

  async function startTestServer(
    invitesService?: Parameters<typeof createApiServer>[0]['invitesService'],
    sessionService = createMockSessionService(),
  ) {
    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService,
      ...(invitesService === undefined ? {} : { invitesService }),
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    return `http://127.0.0.1:${address.port}`;
  }

  it('returns 503 when invitesService is not configured on server', async () => {
    const baseUrl = await startTestServer(undefined);
    const response = await fetch(`${baseUrl}/invites`, {
      headers: { authorization: 'Bearer test' },
    });
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: 'invites_unavailable' });
  });

  it('GET /invites delegates to invitesService.list and returns 200 with meta', async () => {
    const mockList = vi.fn(async () => ({
      items: [
        {
          id: firstInviteId,
          email: 'srv@example.com',
          role: 'member' as InviteRole,
          role_id: roleId,
          invited_by: userId,
          state: 'pending' as InviteState,
          expires_at: '2026-09-24T00:00:00.000Z',
          created_at: '2026-09-17T00:00:00.000Z',
          accepted_at: null,
        },
      ],
      nextCursor: 'next-cur',
      hasMore: false,
    }));

    const baseUrl = await startTestServer({
      list: mockList,
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
    });

    const response = await fetch(`${baseUrl}/invites?sort=email&direction=desc`, {
      headers: { authorization: 'Bearer test' },
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: Invite[]; meta: Record<string, unknown> };
    expect(payload.data).toHaveLength(1);
    expect(payload.data[0].id).toBe(firstInviteId);
    expect(payload.meta.next_cursor).toBe('next-cur');
    expect(payload.meta.has_more).toBe(false);
    expect(mockList).toHaveBeenCalled();
  });

  it('POST /invites rejects requests without application/json content-type with 415', async () => {
    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
    });

    const response = await fetch(`${baseUrl}/invites`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'text/plain',
      },
      body: 'email=alice@example.com',
    });
    expect(response.status).toBe(415);
  });

  it('POST /invites creates invite via invitesService.issue and returns 201 with data and meta', async () => {
    const mockIssue = vi.fn(async () => ({
      id: newInviteId,
      email: 'new@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'pending' as InviteState,
      expires_at: '2026-09-24T00:00:00.000Z',
      created_at: '2026-09-17T00:00:00.000Z',
      accepted_at: null,
      secret: 'secret-token-value-here-32-chars!',
      token: 'secret-token-value-here-32-chars!',
    }));

    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: mockIssue,
      create: mockIssue,
      accept: vi.fn(),
      acceptInvite: vi.fn(),
    });

    const response = await fetch(`${baseUrl}/invites`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: 'new@example.com', role: 'member' }),
    });

    expect(response.status).toBe(201);
    const payload = (await response.json()) as { data: Invite; meta: Record<string, unknown> };
    expect(payload.data.id).toBe(newInviteId);
    expect(payload.meta.request_id).toBeDefined();
    expect(mockIssue).toHaveBeenCalled();
  });

  it('POST /invites/accept accepts invite via invitesService.accept and returns 200', async () => {
    const mockAccept = vi.fn(async () => ({
      id: firstInviteId,
      email: 'alice@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'accepted' as InviteState,
      expires_at: '2026-09-24T00:00:00.000Z',
      created_at: '2026-09-17T00:00:00.000Z',
      accepted_at: '2026-09-17T01:00:00.000Z',
    }));

    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: mockAccept,
      acceptInvite: mockAccept,
    });

    const response = await fetch(`${baseUrl}/invites/accept`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: 'alice@example.com', secret: 'valid-secret-32-chars-long-here!' }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: Invite; meta: Record<string, unknown> };
    expect(payload.data.state).toBe('accepted');
    expect(mockAccept).toHaveBeenCalled();
  });

  it('GET /invites/:id returns 200 with single invite record', async () => {
    const mockGet = vi.fn(async (id: string) => ({
      id: assertUlid(id),
      email: 'get@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'pending' as InviteState,
      expires_at: '2026-09-24T00:00:00.000Z',
      created_at: '2026-09-17T00:00:00.000Z',
      accepted_at: null,
    }));

    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: mockGet,
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
    });

    const response = await fetch(`${baseUrl}/invites/${firstInviteId}`, {
      headers: { authorization: 'Bearer test' },
    });
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: Invite };
    expect(payload.data.id).toBe(firstInviteId);
    expect(mockGet).toHaveBeenCalledWith(firstInviteId);
  });
});

describe('FND-API-57: Migration 202609170040_invites_revoked_at', () => {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const upSqlPath = resolve(currentDir, '../migrations/202609170040_invites_revoked_at.up.sql');
  const downSqlPath = resolve(currentDir, '../migrations/202609170040_invites_revoked_at.down.sql');

  const upSql = readFileSync(upSqlPath, 'utf8');
  const downSql = readFileSync(downSqlPath, 'utf8');

  it('loads non-empty up and down SQL migration files wrapped in BEGIN and COMMIT transactions', () => {
    expect(existsSync(upSqlPath)).toBe(true);
    expect(existsSync(downSqlPath)).toBe(true);
    expect(upSql.trim().length).toBeGreaterThan(0);
    expect(downSql.trim().length).toBeGreaterThan(0);
    expect(upSql.trim()).toMatch(/^BEGIN;/i);
    expect(upSql.trim()).toMatch(/COMMIT;$/i);
    expect(downSql.trim()).toMatch(/^BEGIN;/i);
    expect(downSql.trim()).toMatch(/COMMIT;$/i);
  });

  it('Mutation guard: up.sql adds revoked_at TIMESTAMPTZ NULL column to invites without default', () => {
    expect(upSql).toMatch(/ALTER\s+TABLE\s+invites\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?revoked_at\s+TIMESTAMPTZ(?:\s+NULL)?/i);
    const alterLine = upSql.split('\n').find((line) => line.includes('revoked_at')) ?? '';
    expect(alterLine).not.toMatch(/DEFAULT/i);
  });

  it('Mutation guard: up.sql records version 202609170040 in schema_migrations', () => {
    expect(upSql).toMatch(
      /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609170040'\s*\);/i,
    );
  });

  it('down.sql drops revoked_at column from invites and deletes version 202609170040 from schema_migrations', () => {
    expect(downSql).toMatch(/ALTER\s+TABLE\s+invites\s+DROP\s+COLUMN\s+(?:IF\s+EXISTS\s+)?revoked_at/i);
    expect(downSql).toMatch(
      /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609170040';/i,
    );
  });
});

describe('InvitesService.revoke: authorization and permission guards', () => {
  const adminAuthorizedContext: RequestContext = {
    tenantId,
    userId,
    roles: ['admin'],
    permissions: authorizedPermissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };

  it('Mutation guard 1 & 2: checks actor permission BEFORE database access and rejects closed with NotFoundError', async () => {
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
    const service = new InvitesService(transaction, cursorSecret, () => newInviteId);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtError: unknown;
    try {
      await runWithRequestContext(readOnlyContext, () => service.revoke(firstInviteId));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      WRITE_INVITES,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(dbConnected).toBe(false);
    expect(dbQueried).toBe(false);
  });

  it('Mutation guard 1 & 2 ordering: checks permission BEFORE body validation and rejects unauthorized even on non-object body', async () => {
    const query = vi.fn();
    const { service, connect } = harness(query);
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caughtError: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () => service.revoke(null));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
    expect(caughtError).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId, userId }),
      WRITE_INVITES,
    );
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 1 differentiating: with WRITE_INVITES writes to database, without WRITE_INVITES never reaches database', async () => {
    let authorizedDbUpdates = 0;
    const pendingRow = {
      id: firstInviteId,
      tenant_id: tenantId,
      email: 'diff-revoke@example.com',
      email_lower: 'diff-revoke@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'pending' as InviteState,
      token_hash: 'hash-placeholder',
      expires_at: new Date(Date.now() + INVITE_TTL_MS),
      created_at: new Date('2026-09-17T00:00:00.000Z'),
      accepted_at: null,
      revoked_at: null,
    };

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [pendingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        authorizedDbUpdates += 1;
        return {
          rows: [{ ...pendingRow, state: 'revoked', revoked_at: new Date('2026-09-17T02:00:00.000Z') }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service, connect } = harness(query);

    let unauthError: unknown;
    try {
      await runWithRequestContext(readOnlyContext, () => service.revoke(firstInviteId));
    } catch (err) {
      unauthError = err;
    }
    expect(unauthError).toBeInstanceOf(NotFoundError);
    expect(authorizedDbUpdates).toBe(0);
    expect(connect).not.toHaveBeenCalled();

    const result = await runWithRequestContext(adminAuthorizedContext, () =>
      service.revoke(firstInviteId),
    );
    expect(result.id).toBe(firstInviteId);
    expect(result.state).toBe('revoked');
    expect(authorizedDbUpdates).toBe(1);
    expect(connect).toHaveBeenCalled();
  });
});

describe('InvitesService.revoke: core delegation and business rules', () => {
  const adminAuthorizedContext: RequestContext = {
    tenantId,
    userId,
    roles: ['admin'],
    permissions: authorizedPermissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };

  const memberAuthorizedContext: RequestContext = {
    tenantId,
    userId,
    roles: ['member'],
    permissions: authorizedPermissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };

  function createRevokeRow(overrides?: Partial<{
    id: string;
    state: InviteState;
    created_at: Date;
    accepted_at: Date | null;
    revoked_at: Date | null;
    expires_at: Date;
  }>) {
    return {
      id: overrides?.id ?? firstInviteId,
      tenant_id: tenantId,
      email: 'revoke-target@example.com',
      email_lower: 'revoke-target@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: overrides?.state ?? 'pending',
      token_hash: 'hash-for-revoke-testing',
      expires_at: overrides?.expires_at ?? new Date(Date.now() + INVITE_TTL_MS),
      created_at: overrides?.created_at ?? new Date('2026-09-17T00:00:00.000Z'),
      accepted_at: overrides?.accepted_at ?? null,
      revoked_at: overrides?.revoked_at ?? null,
    };
  }

  it('Mutation guard 3: delegates decision to core.revokeInvite rather than deciding locally', async () => {
    const revokeSpy = vi.spyOn(core, 'revokeInvite');
    const existingRow = createRevokeRow({ state: 'pending' });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...existingRow, state: 'revoked', revoked_at: new Date('2026-09-17T02:00:00.000Z') }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await runWithRequestContext(adminAuthorizedContext, () => service.revoke(firstInviteId));

    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        invite: expect.objectContaining({ id: firstInviteId, email: 'revoke-target@example.com' }),
        actorRole: 'admin',
      }),
    );
  });

  it('Mutation guard 4: actor role is taken from context/membership, NEVER from request body', async () => {
    const revokeSpy = vi.spyOn(core, 'revokeInvite');
    const existingRow = createRevokeRow({ state: 'pending' });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...existingRow, state: 'revoked', revoked_at: new Date('2026-09-17T02:00:00.000Z') }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'member', role: 'member', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    await runWithRequestContext(adminAuthorizedContext, () =>
      service.revoke({ id: firstInviteId, role: 'viewer', actorRole: 'viewer' }),
    );
    expect(revokeSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorRole: 'admin',
      }),
    );

    let escalationError: unknown;
    try {
      await runWithRequestContext(memberAuthorizedContext, () =>
        service.revoke({ id: firstInviteId, role: 'owner', actorRole: 'owner' }),
      );
    } catch (err) {
      escalationError = err;
    }
    expect(escalationError).toBeInstanceOf(ValidationError);
    expect((escalationError as ValidationError).details).toEqual({
      field: 'actorRole',
      reason: 'not_allowed',
    });
  });

  it('Mutation guard 5 & 6: updates state to revoked and revoked_at strictly from timestamp returned by core', async () => {
    const coreRevokedAt = new Date('2026-09-17T05:22:33.444Z');
    vi.spyOn(core, 'revokeInvite').mockReturnValue({
      ok: true,
      value: {
        id: firstInviteId,
        email: 'revoke-target@example.com',
        role: 'member',
        secretHash: 'hash-for-revoke-testing',
        issuedAt: new Date('2026-09-17T00:00:00.000Z'),
        acceptedAt: null,
        revokedAt: coreRevokedAt,
      },
    });

    const existingRow = createRevokeRow({ state: 'pending' });
    let capturedUpdateSql = '';
    let capturedUpdateParams: unknown[] = [];

    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [existingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        capturedUpdateSql = sql;
        capturedUpdateParams = params ?? [];
        return {
          rows: [{ ...existingRow, state: 'revoked', revoked_at: coreRevokedAt }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const result = await runWithRequestContext(adminAuthorizedContext, () =>
      service.revoke(firstInviteId),
    );

    expect(capturedUpdateSql).toMatch(/UPDATE\s+invites/i);
    expect(capturedUpdateSql).toMatch(/state\s*=\s*['"]?revoked['"]?|state\s*=\s*\$/);
    const stateIsUpdated = capturedUpdateSql.includes("'revoked'") || capturedUpdateParams.includes('revoked');
    expect(stateIsUpdated).toBe(true);
    expect(capturedUpdateSql).toMatch(/revoked_at/);

    const hasExactCoreRevokedAt = capturedUpdateParams.some((param) => {
      if (param instanceof Date) {
        return param.getTime() === coreRevokedAt.getTime();
      }
      if (typeof param === 'string') {
        return new Date(param).getTime() === coreRevokedAt.getTime();
      }
      return false;
    }) || capturedUpdateSql.includes(coreRevokedAt.toISOString());
    expect(
      hasExactCoreRevokedAt,
      'UPDATE query parameters must contain the exact revokedAt timestamp provided by core.revokeInvite',
    ).toBe(true);

    expect(result.state).toBe('revoked');
    expect(result.revoked_at).toBeDefined();
    expect(new Date(result.revoked_at as string | Date).getTime()).toBe(coreRevokedAt.getTime());
    expect(result).not.toHaveProperty('token_hash');
    expect(result).not.toHaveProperty('secretHash');
    expect(result).not.toHaveProperty('token');
    expect(result).not.toHaveProperty('secret');
  });

  it('rejects revocation when invitation is already accepted with ValidationError', async () => {
    const acceptedRow = createRevokeRow({
      state: 'accepted',
      accepted_at: new Date('2026-09-17T01:00:00.000Z'),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [acceptedRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    let caughtError: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () => service.revoke(firstInviteId));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'invite',
      reason: 'already_accepted',
    });
  });

  it('rejects revocation when invitation is already revoked with ValidationError', async () => {
    const alreadyRevokedRow = createRevokeRow({
      state: 'revoked',
      revoked_at: new Date('2026-09-17T01:30:00.000Z'),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [alreadyRevokedRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    let caughtError: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () => service.revoke(firstInviteId));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ValidationError);
    expect((caughtError as ValidationError).details).toEqual({
      field: 'invite',
      reason: 'already_revoked',
    });
  });

  it('permits revoking expired invitation according to core rules', async () => {
    const expiredRow = createRevokeRow({
      state: 'pending',
      created_at: new Date(Date.now() - 2 * INVITE_TTL_MS),
      expires_at: new Date(Date.now() - INVITE_TTL_MS),
    });

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [expiredRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...expiredRow, state: 'revoked', revoked_at: new Date('2026-09-17T02:00:00.000Z') }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    const result = await runWithRequestContext(adminAuthorizedContext, () =>
      service.revoke(firstInviteId),
    );
    expect(result.state).toBe('revoked');
  });

  it('throws NotFoundError when invite does not exist in database', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    let caughtError: unknown;
    try {
      await runWithRequestContext(adminAuthorizedContext, () => service.revoke(firstInviteId));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(NotFoundError);
  });

  it('Mutation guard 7: in record assembly revokedAt is taken from revoked_at column, NOT created_at', async () => {
    const createdAt = new Date('2026-09-10T12:00:00.000Z');
    const revokedAt = new Date('2026-09-15T16:30:00.000Z');
    const dbRow = createRevokeRow({
      state: 'revoked',
      created_at: createdAt,
      revoked_at: revokedAt,
    });

    const revokeSpy = vi.spyOn(core, 'revokeInvite');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('FROM invites')) {
        return { rows: [dbRow], rowCount: 1 };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);

    try {
      await runWithRequestContext(adminAuthorizedContext, () => service.revoke(firstInviteId));
    } catch {
      // Expected already_revoked rejection from core
    }

    expect(revokeSpy).toHaveBeenCalled();
    const passedRecord = revokeSpy.mock.calls[0]?.[0]?.invite as core.InviteRecord;
    expect(passedRecord).toBeDefined();
    expect(passedRecord.revokedAt).toEqual(revokedAt);
    expect(passedRecord.revokedAt).not.toEqual(createdAt);

    const fetched = await runWithRequestContext(adminAuthorizedContext, () =>
      service.get(firstInviteId),
    );
    expect(fetched.revoked_at).toBeDefined();
    expect(new Date(fetched.revoked_at as string | Date).getTime()).toBe(revokedAt.getTime());
    expect(new Date(fetched.created_at as string | Date).getTime()).toBe(createdAt.getTime());
    expect(new Date(fetched.revoked_at as string | Date).getTime()).not.toBe(new Date(fetched.created_at as string | Date).getTime());
  });

  it('supports service.revokeInvite alias delegating to revoke', async () => {
    const pendingRow = createRevokeRow({ state: 'pending' });
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('FROM invites')) {
        return { rows: [pendingRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE invites')) {
        return {
          rows: [{ ...pendingRow, state: 'revoked', revoked_at: new Date('2026-09-17T02:00:00.000Z') }],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT') && (sql.includes('FROM roles') || sql.includes('FROM memberships'))) {
        return { rows: [{ id: roleId, name: 'admin', role: 'admin', user_id: userId }], rowCount: 1 };
      }
      return { rows: [], rowCount: null };
    });

    const { service } = harness(query);
    const revokeSpy = vi.spyOn(service, 'revoke');

    const result = await runWithRequestContext(adminAuthorizedContext, () =>
      service.revokeInvite(firstInviteId),
    );
    expect(result.state).toBe('revoked');
    expect(revokeSpy).toHaveBeenCalledTimes(1);
    expect(revokeSpy.mock.calls[0]?.[0]).toBe(firstInviteId);
  });
});

describe('API server routes integration: /invites/:id/revoke and /invites/revoke', () => {
  function createMockSessionService() {
    return {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context: {
          tenantId,
          userId,
          roles: [],
          permissions: authorizedPermissions,
          locale: 'en-US',
          requestId: '01J00000000000000000000003',
        },
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
  }

  async function startTestServer(
    invitesService?: Parameters<typeof createApiServer>[0]['invitesService'],
    sessionService = createMockSessionService(),
  ) {
    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService,
      ...(invitesService === undefined ? {} : { invitesService }),
    });
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
    return `http://127.0.0.1:${address.port}`;
  }

  it('POST /invites/:id/revoke returns 503 when invitesService is not configured', async () => {
    const baseUrl = await startTestServer(undefined);
    const response = await fetch(`${baseUrl}/invites/${firstInviteId}/revoke`, {
      method: 'POST',
      headers: { authorization: 'Bearer test', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(503);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toEqual({ status: 'invites_unavailable' });
  });

  it('POST /invites/:id/revoke rejects requests without application/json content-type with 415', async () => {
    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
      revoke: vi.fn(),
      revokeInvite: vi.fn(),
    });

    const response = await fetch(`${baseUrl}/invites/${firstInviteId}/revoke`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'text/plain',
      },
      body: 'id=' + firstInviteId,
    });
    expect(response.status).toBe(415);
  });

  it('POST /invites/:id/revoke revokes invite via invitesService.revoke and returns 200 with data and meta', async () => {
    const mockRevoke = vi.fn(async () => ({
      id: firstInviteId,
      email: 'revoked@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'revoked' as InviteState,
      expires_at: '2026-09-24T00:00:00.000Z',
      created_at: '2026-09-17T00:00:00.000Z',
      accepted_at: null,
      revoked_at: '2026-09-17T02:00:00.000Z',
    }));

    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
      revoke: mockRevoke,
      revokeInvite: mockRevoke,
    });

    const response = await fetch(`${baseUrl}/invites/${firstInviteId}/revoke`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: Invite; meta: Record<string, unknown> };
    expect(payload.data.id).toBe(firstInviteId);
    expect(payload.data.state).toBe('revoked');
    expect(payload.meta.request_id).toBeDefined();
    expect(mockRevoke).toHaveBeenCalledWith(expect.objectContaining({ id: firstInviteId }));
  });

  it('POST /invites/revoke revokes invite via invitesService.revoke with body id and returns 200', async () => {
    const mockRevoke = vi.fn(async () => ({
      id: firstInviteId,
      email: 'revoked@example.com',
      role: 'member' as InviteRole,
      role_id: roleId,
      invited_by: userId,
      state: 'revoked' as InviteState,
      expires_at: '2026-09-24T00:00:00.000Z',
      created_at: '2026-09-17T00:00:00.000Z',
      accepted_at: null,
      revoked_at: '2026-09-17T02:00:00.000Z',
    }));

    const baseUrl = await startTestServer({
      list: vi.fn(),
      get: vi.fn(),
      issue: vi.fn(),
      create: vi.fn(),
      accept: vi.fn(),
      acceptInvite: vi.fn(),
      revoke: mockRevoke,
      revokeInvite: mockRevoke,
    });

    const response = await fetch(`${baseUrl}/invites/revoke`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: firstInviteId }),
    });

    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: Invite; meta: Record<string, unknown> };
    expect(payload.data.id).toBe(firstInviteId);
    expect(payload.data.state).toBe('revoked');
    expect(mockRevoke).toHaveBeenCalledWith(expect.objectContaining({ id: firstInviteId }));
  });
});
