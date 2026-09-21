import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  NotFoundError,
  permission,
  ValidationError,
  type Ulid,
} from '@krona/core';

import * as auth from '../src/authorization.js';
import {
  ENTITY_RECORD_PERMISSIONS,
  EntityRecordsService,
  parseEntityRecordListOptions,
  READ_ENTITY_RECORDS,
  WRITE_ENTITY_RECORDS,
  type CreateEntityRecordInput,
  type DeleteEntityRecordInput,
  type EntityRecordListOptions,
  type EntityRecordPage,
  type UpdateEntityRecordInput,
} from '../src/entity-records.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  isBuiltinRoute,
} from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const cursorSecret = 'entity-records-test-cursor-secret-at-least-32-bytes!';
const tenantId = assertUlid('01J00000000000000000000000');
const otherTenantId = assertUlid('01J00000000000000000000099');
const actorUserId = assertUlid('01J00000000000000000000001');
const entityTypeId = assertUlid('01J00000000000000000000010');
const targetRecordId = assertUlid('01J00000000000000000000020');
const secondRecordId = assertUlid('01J00000000000000000000021');

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid = actorUserId,
  currentTenantId: Ulid = tenantId,
): RequestContext {
  return {
    tenantId: currentTenantId,
    userId,
    roles,
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

const readWriteAuthorizedContext = buildContext(
  ['admin'],
  [permission(READ_ENTITY_RECORDS), permission(WRITE_ENTITY_RECORDS)],
);
const readOnlyAuthorizedContext = buildContext(
  ['member'],
  [permission(READ_ENTITY_RECORDS)],
);
const writeOnlyAuthorizedContext = buildContext(
  ['member'],
  [permission(WRITE_ENTITY_RECORDS)],
);
const unauthorizedContext = buildContext(['guest'], []);

function sampleFieldDefinitionRows(): Array<{
  key: string;
  field_type: string;
  is_required: boolean;
  label: string;
}> {
  return [
    { key: 'title', field_type: 'text', is_required: true, label: 'Title' },
    { key: 'price', field_type: 'money', is_required: false, label: 'Price' },
    { key: 'count', field_type: 'integer', is_required: false, label: 'Count' },
    { key: 'active', field_type: 'boolean', is_required: false, label: 'Active' },
    { key: 'due_date', field_type: 'date', is_required: false, label: 'Due Date' },
  ];
}

function entityRecordDbRow(
  id: string,
  typeId: string,
  fields: Record<string, unknown>,
  options?: Partial<{
    tenant_id: string;
    owner_id: string | null;
    created_at: Date;
    updated_at: Date;
    deleted_at: Date | null;
  }>,
) {
  return {
    id,
    entity_type_id: typeId,
    tenant_id: options?.tenant_id ?? tenantId,
    fields,
    owner_id: options?.owner_id ?? actorUserId,
    created_at: options?.created_at ?? new Date('2026-09-01T10:00:00.000Z'),
    updated_at: options?.updated_at ?? new Date('2026-09-01T10:00:00.000Z'),
    deleted_at: options?.deleted_at ?? null,
  };
}

type TransactionQuerySpy = ReturnType<
  typeof vi.fn<(sql: string, values?: readonly unknown[]) => Promise<{ rows: readonly unknown[]; rowCount: number }>>
>;

interface MockTransactionClient extends TransactionClient {
  query: TransactionQuerySpy;
}

function createTransactionClientDouble(
  userQuery?: TransactionClient['query'],
): { client: MockTransactionClient; query: TransactionQuerySpy } {
  const query: TransactionQuerySpy = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    const trimmed = sql.trim();
    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: values?.[0] ?? '' }], rowCount: 1 };
    }
    if (userQuery) {
      return (await userQuery(sql, values)) as { rows: readonly unknown[]; rowCount: number };
    }
    return { rows: [], rowCount: 0 };
  });
  const client: MockTransactionClient = { query, release: vi.fn() };
  return { client, query };
}

function harness(query?: TransactionClient['query']) {
  const { client, query: clientQuery } = createTransactionClientDouble(query);
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new EntityRecordsService(transaction, cursorSecret);
  return {
    connect,
    client,
    query: query ?? clientQuery,
    clientQuery,
    transaction,
    service,
  };
}

const servers: ReturnType<typeof createApiServer>[] = [];

function createMockEntityRecordsService(): EntityRecordsService {
  return {
    list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false, total: 0 })),
    listEntityRecords: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false, total: 0 })),
    get: vi.fn(),
    getEntityRecord: vi.fn(),
    create: vi.fn(),
    createEntityRecord: vi.fn(),
    update: vi.fn(),
    updateEntityRecord: vi.fn(),
    delete: vi.fn(),
    deleteEntityRecord: vi.fn(),
    count: vi.fn(async () => 0),
    countEntityRecords: vi.fn(async () => 0),
  } as unknown as EntityRecordsService;
}

async function startTestServer(
  entityRecordsService:
    | Parameters<typeof createApiServer>[0]['entityRecordsService']
    | null = createMockEntityRecordsService(),
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'],
) {
  const defaultSessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'admin-token') {
        return { sessionId: '01J00000000000000000000088', context: readWriteAuthorizedContext };
      }
      if (token === 'readonly-token') {
        return { sessionId: '01J00000000000000000000089', context: readOnlyAuthorizedContext };
      }
      if (token === 'writeonly-token') {
        return { sessionId: '01J00000000000000000000090', context: writeOnlyAuthorizedContext };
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
    ...(entityRecordsService === null ? {} : { entityRecordsService }),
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

describe('ENTITY_RECORD_PERMISSIONS constants', () => {
  it('defines READ_ENTITY_RECORDS as records:read', () => {
    expect(READ_ENTITY_RECORDS).toBe('records:read');
  });

  it('defines WRITE_ENTITY_RECORDS as records:write', () => {
    expect(WRITE_ENTITY_RECORDS).toBe('records:write');
  });

  it('exposes ENTITY_RECORD_PERMISSIONS containing both read and write', () => {
    expect(ENTITY_RECORD_PERMISSIONS).toEqual(['records:read', 'records:write']);
  });
});

describe('parseEntityRecordListOptions', () => {
  it('parses options from URLSearchParams when entity_type_id is provided', () => {
    const params = new URLSearchParams({
      entity_type_id: entityTypeId,
      limit: '25',
      direction: 'desc',
    });
    const parsed = parseEntityRecordListOptions(params);
    expect(parsed.entityTypeId).toBe(entityTypeId);
    expect(parsed.limit).toBe(25);
    expect(parsed.direction).toBe('desc');
  });

  it('parses options from plain object and camelCase parameters', () => {
    const parsed = parseEntityRecordListOptions({
      entityTypeId,
      limit: 10,
      cursor: 'cursor-token',
    });
    expect(parsed.entityTypeId).toBe(entityTypeId);
    expect(parsed.limit).toBe(10);
    expect(parsed.cursor).toBe('cursor-token');
  });

  it('rejects if entity_type_id is absent, null or whitespace', () => {
    let err1: unknown;
    try {
      parseEntityRecordListOptions(new URLSearchParams());
    } catch (e) {
      err1 = e;
    }
    expect(err1).toBeInstanceOf(ValidationError);
    expect((err1 as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let err2: unknown;
    try {
      parseEntityRecordListOptions(new URLSearchParams({ entity_type_id: '   ' }));
    } catch (e) {
      err2 = e;
    }
    expect(err2).toBeInstanceOf(ValidationError);
    expect((err2 as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let err3: unknown;
    try {
      parseEntityRecordListOptions({});
    } catch (e) {
      err3 = e;
    }
    expect(err3).toBeInstanceOf(ValidationError);
    expect((err3 as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('enforces limit boundary constraints (defaults to 50, max 200, min 1)', () => {
    const def = parseEntityRecordListOptions(new URLSearchParams({ entity_type_id: entityTypeId }));
    expect(def.limit).toBe(50);

    const validMax = parseEntityRecordListOptions(
      new URLSearchParams({ entity_type_id: entityTypeId, limit: '200' }),
    );
    expect(validMax.limit).toBe(200);

    expect(() =>
      parseEntityRecordListOptions(new URLSearchParams({ entity_type_id: entityTypeId, limit: '201' })),
    ).toThrowError(ValidationError);

    expect(() =>
      parseEntityRecordListOptions(new URLSearchParams({ entity_type_id: entityTypeId, limit: '-5' })),
    ).toThrowError(ValidationError);
  });
});

describe('EntityRecordsService constructor & cursor secret validation', () => {
  it('throws ValidationError if cursor secret is shorter than 32 characters', () => {
    const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
    const transaction = new ApplicationTransaction({ connect: vi.fn(async () => client) });
    let err: unknown;
    try {
      new EntityRecordsService(transaction, 'too-short');
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'cursor_secret',
      reason: 'invalid_secret',
    });
  });
});

describe('Requirement 1: Distinguishing Permission Checks for All 4 Actions', () => {
  it('Action 1 (list): distinguishes read permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);

    // Negative: without READ permission -> NotFoundError, 0 connect, 0 query
    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.list({ entityTypeId, limit: 10 }),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Positive: with READ permission -> DB is queried
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(connect).toHaveBeenCalled();
    expect(query).toHaveBeenCalled();
  });

  it('Action 2 (get): distinguishes read permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, {
            title: 'Sample',
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);

    // Negative: without READ permission -> NotFoundError, 0 connect, 0 query
    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.get(entityTypeId, targetRecordId),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Positive: with READ permission -> DB is queried
    const result = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, targetRecordId),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(result.id).toBe(targetRecordId);
  });

  it('Action 3 (create): distinguishes write permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async (sql: string) => {
      queryCalled = true;
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, {
            title: 'Item A',
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);

    // Negative: without WRITE permission -> NotFoundError, 0 connect, 0 query
    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { title: 'Item A' },
        }),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Positive: with WRITE permission -> DB is queried
    const created = await runWithRequestContext(writeOnlyAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'Item A' },
      }),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(created.id).toBe(targetRecordId);
  });

  it('Action 4 (update): distinguishes write permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async (sql: string) => {
      queryCalled = true;
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, {
            title: 'Item A Updated',
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    // Negative: without WRITE permission -> NotFoundError, 0 connect, 0 query, audited.execute never called
    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update(entityTypeId, targetRecordId, {
          fields: { title: 'Item A Updated' },
        }),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Negative with invalid input: without WRITE permission -> still NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update('', targetRecordId, { fields: { title: 'Item A Updated' } }),
      );
    } catch (err) {
      caughtInvalid = err;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);

    // Positive: with WRITE permission -> DB is queried and audited.execute is invoked
    const updated = await runWithRequestContext(writeOnlyAuthorizedContext, () =>
      service.update(entityTypeId, targetRecordId, {
        fields: { title: 'Item A Updated' },
      }),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(auditedSpy).toHaveBeenCalled();
    expect(updated.id).toBe(targetRecordId);
  });

  it('Action 5 (delete): distinguishes write permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'To Delete' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Negative: without WRITE permission (read-only) -> NotFoundError, 0 connect, 0 query, audited never called
    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.delete(entityTypeId, targetRecordId),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_ENTITY_RECORDS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Negative invalid input under read-only: must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.delete('', ''),
      );
    } catch (err) {
      caughtInvalid = err;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);

    // Positive: with WRITE permission -> DB is queried and audited.execute is invoked
    const deleted = await runWithRequestContext(writeOnlyAuthorizedContext, () =>
      service.delete(entityTypeId, targetRecordId),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(auditedSpy).toHaveBeenCalled();
    expect(deleted.id).toBe(targetRecordId);
  });

  it('Action 6 (count): distinguishes read permission — with permission calls DB, without permission never calls DB', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [{ count: '10' }], rowCount: 1 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Negative: without READ permission (write-only) -> NotFoundError, 0 connect, 0 query
    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.count({ entityTypeId }),
      );
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      READ_ENTITY_RECORDS,
    );
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Negative invalid input under write-only: must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.count({ entityTypeId: '' }),
      );
    } catch (err) {
      caughtInvalid = err;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);

    // Positive: with READ permission -> DB is called
    const total = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({ entityTypeId }),
    );
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
    expect(connect).toHaveBeenCalled();
    expect(query).toHaveBeenCalled();
    expect(total).toBe(10);
  });

  it('Permission check precedes all validation and DB access for invalid input', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    // Without permission, calling with invalid/empty input must reject with NotFoundError, not ValidationError
    let caughtList: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.list({ entityTypeId: '', limit: 10 }),
      );
    } catch (err) {
      caughtList = err;
    }
    expect(caughtList).toBeInstanceOf(NotFoundError);
    expect(caughtList).not.toBeInstanceOf(ValidationError);

    let caughtGet: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.get('', ''),
      );
    } catch (err) {
      caughtGet = err;
    }
    expect(caughtGet).toBeInstanceOf(NotFoundError);
    expect(caughtGet).not.toBeInstanceOf(ValidationError);

    let caughtCreate: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.create({ entityTypeId: '', fields: {} }),
      );
    } catch (err) {
      caughtCreate = err;
    }
    expect(caughtCreate).toBeInstanceOf(NotFoundError);
    expect(caughtCreate).not.toBeInstanceOf(ValidationError);

    let caughtUpdate: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.update('', '', null),
      );
    } catch (err) {
      caughtUpdate = err;
    }
    expect(caughtUpdate).toBeInstanceOf(NotFoundError);
    expect(caughtUpdate).not.toBeInstanceOf(ValidationError);

    let caughtDelete: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.delete('', ''),
      );
    } catch (err) {
      caughtDelete = err;
    }
    expect(caughtDelete).toBeInstanceOf(NotFoundError);
    expect(caughtDelete).not.toBeInstanceOf(ValidationError);

    let caughtCount: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.count({ entityTypeId: '' }),
      );
    } catch (err) {
      caughtCount = err;
    }
    expect(caughtCount).toBeInstanceOf(NotFoundError);
    expect(caughtCount).not.toBeInstanceOf(ValidationError);

    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(auditedSpy).not.toHaveBeenCalled();
  });
});

describe('EntityRecordsService.list & listEntityRecords', () => {
  it('retrieves entity records using buildEntityRecordSelect with scoped tenant isolation', async () => {
    let capturedSql = '';
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSql = sql;
      capturedValues = values ?? [];
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'First' }),
          entityRecordDbRow(secondRecordId, entityTypeId, { title: 'Second' }),
        ],
        rowCount: 2,
      };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );

    expect(page.items.length).toBe(2);
    expect(page.items[0]!.id).toBe(targetRecordId);
    expect(page.items[1]!.id).toBe(secondRecordId);
    expect(capturedSql).toContain('entity_records');
    expect(capturedSql).toContain('tenant_id');
    expect(capturedSql).toContain('entity_type_id');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
  });

  it('enforces tenant isolation in list: uses context tenantId and ignores foreign tenantId in options', async () => {
    let capturedListValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedListValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
        limit: 10,
      } as unknown as EntityRecordListOptions),
    );

    expect(capturedListValues).toContain(tenantId);
    expect(capturedListValues).not.toContain(otherTenantId);
  });

  it('rejects if entityTypeId is missing in list call', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));
    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.list({ entityTypeId: '', limit: 10 }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('supports listEntityRecords alias', async () => {
    const query = vi.fn(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Sample' })],
      rowCount: 1,
    }));
    const { service } = harness(query);

    const page = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.listEntityRecords({ entityTypeId, limit: 10 }),
    );
    expect(page.items.length).toBe(1);
    expect(page.items[0]!.id).toBe(targetRecordId);
  });
});

describe('EntityRecordsService.count & countEntityRecords', () => {
  it('counts entity records using buildEntityRecordCount with scoped tenant isolation', async () => {
    let capturedSql = '';
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSql = sql;
      capturedValues = values ?? [];
      return { rows: [{ count: '42' }], rowCount: 1 };
    });
    const { service } = harness(query);

    const total = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({ entityTypeId }),
    );

    expect(total).toBe(42);
    expect(capturedSql.toLowerCase()).toContain('count');
    expect(capturedSql).toContain('entity_records');
    expect(capturedSql).toContain('deleted_at');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
  });

  it('enforces tenant isolation in count: uses context tenantId and ignores foreign tenantId in options', async () => {
    let capturedCountValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedCountValues = values ?? [];
      return { rows: [{ count: '7' }], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as EntityRecordListOptions),
    );

    expect(capturedCountValues).toContain(tenantId);
    expect(capturedCountValues).not.toContain(otherTenantId);
  });

  it('rejects if entityTypeId is missing in count call', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));

    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.count({ entityTypeId: '' }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('supports countEntityRecords alias', async () => {
    const query = vi.fn(async () => ({ rows: [{ count: '15' }], rowCount: 1 }));
    const { service } = harness(query);

    const total = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.countEntityRecords({ entityTypeId }),
    );

    expect(total).toBe(15);
  });
});

describe('EntityRecordsService.list with count integration', () => {
  it('returns EntityRecordPage containing total matching records assembled via buildEntityRecordCount with matching conditions', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.toLowerCase().includes('count')) {
        return { rows: [{ count: '25' }], rowCount: 1 };
      }
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'First' }),
        ],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    const page = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );

    expect((page as EntityRecordPage).total).toBe(25);
    expect(page.items.length).toBe(1);
    expect(page.items[0]!.id).toBe(targetRecordId);
  });
});

describe('EntityRecordsService.get & getEntityRecord', () => {
  it('returns single entity record with decoded fields', async () => {
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      expect(values).toContain(tenantId);
      expect(values).toContain(entityTypeId);
      expect(values).toContain(targetRecordId);
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, {
            title: 'Found Item',
            price: '5000',
            active: true,
          }),
        ],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, targetRecordId),
    );
    expect(record.id).toBe(targetRecordId);
    expect(record.entityTypeId).toBe(entityTypeId);
    expect(record.tenantId).toBe(tenantId);
    expect(record.fields.title).toBe('Found Item');
  });

  it('throws NotFoundError if record does not exist or tenant does not match', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    await expect(
      runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.get(entityTypeId, targetRecordId),
      ),
    ).rejects.toThrow(NotFoundError);
  });

  it('enforces tenant isolation in get: uses context tenantId and ignores foreign tenantId in parameters', async () => {
    let capturedGetValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedGetValues = values ?? [];
      return {
        rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Found Item' })],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get({
        entityTypeId,
        id: targetRecordId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as Record<string, unknown>),
    );

    expect(capturedGetValues).toContain(tenantId);
    expect(capturedGetValues).not.toContain(otherTenantId);
  });

  it('rejects if entityTypeId is missing in get call', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));
    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () => service.get('', targetRecordId));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('supports getEntityRecord alias', async () => {
    const query = vi.fn(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Alias Item' })],
      rowCount: 1,
    }));
    const { service } = harness(query);

    const record = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.getEntityRecord(entityTypeId, targetRecordId),
    );
    expect(record.id).toBe(targetRecordId);
  });
});

describe('EntityRecordsService.create & createEntityRecord', () => {
  it('creates record assembling schema, validating, converting to storage, and inserting', async () => {
    let insertSql = '';
    let insertValues: readonly unknown[] = [];
    let auditLogged = false;

    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO "entity_records"') || sql.includes('INSERT INTO entity_records')) {
        insertSql = sql;
        insertValues = values ?? [];
        return {
          rows: [
            entityRecordDbRow(targetRecordId, entityTypeId, {
              title: 'New Widget',
              price: '15000',
              count: 42,
            }),
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO audit_log') || sql.includes('audit_log')) {
        auditLogged = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const created = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: {
          title: 'New Widget',
          price: 15000n,
          count: 42n,
        },
      }),
    );

    expect(created.id).toBe(targetRecordId);
    expect(created.entityTypeId).toBe(entityTypeId);
    expect(created.tenantId).toBe(tenantId);
    expect(insertSql).toContain('entity_records');
    expect(insertValues).toContain(tenantId);
    expect(insertValues).toContain(entityTypeId);
    expect(auditLogged).toBe(true);
  });

  it('enforces tenant isolation in create: uses context tenantId and ignores foreign tenantId in input', async () => {
    let capturedInsertValues: readonly unknown[] = [];
    let capturedFieldDefValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        capturedFieldDefValues = values ?? [];
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        capturedInsertValues = values ?? [];
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'New' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
        fields: { title: 'New' },
      } as unknown as CreateEntityRecordInput),
    );

    expect(capturedInsertValues).toContain(tenantId);
    expect(capturedInsertValues).not.toContain(otherTenantId);
    expect(capturedFieldDefValues).toContain(tenantId);
    expect(capturedFieldDefValues).not.toContain(otherTenantId);
  });

  it('rejects creation when required field is missing in input values', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    let err: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { price: 500n },
        }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'input',
      reason: 'required_field_missing',
    });
  });

  it('rejects creation if entityTypeId is missing or empty', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));
    let err: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId: '',
          fields: { title: 'Test' },
        }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('supports createEntityRecord alias', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Created via alias' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.createEntityRecord({
        entityTypeId,
        fields: { title: 'Created via alias' },
      }),
    );
    expect(record.id).toBe(targetRecordId);
  });

  it('throws NotFoundError if database insert does not return row (no fabricated record)', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { title: 'Test No Fabrication' },
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });
});

describe('EntityRecordsService.update & updateEntityRecord', () => {
  it('updates record assembling schema, validating values, converting to storage, and auditing', async () => {
    let updateSql = '';
    let updateValues: readonly unknown[] = [];
    let auditLogged = false;

    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('UPDATE "entity_records"') || sql.includes('UPDATE entity_records')) {
        updateSql = sql;
        updateValues = values ?? [];
        return {
          rows: [
            entityRecordDbRow(targetRecordId, entityTypeId, {
              title: 'Widget Updated',
              count: 99,
            }),
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('audit_log')) {
        auditLogged = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    const updated = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, targetRecordId, {
        fields: {
          title: 'Widget Updated',
          count: 99n,
        },
      }),
    );

    expect(updated.id).toBe(targetRecordId);
    expect(updateSql).toContain('entity_records');
    expect(updateValues).toContain(tenantId);
    expect(updateValues).toContain(entityTypeId);
    expect(updateValues).toContain(targetRecordId);
    expect(auditLogged).toBe(true);
  });

  it('rejects update if record does not exist', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('UPDATE')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await expect(
      runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update(entityTypeId, targetRecordId, {
          fields: { title: 'No Record' },
        }),
      ),
    ).rejects.toThrow(NotFoundError);
  });

  it('enforces tenant isolation in update: uses context tenantId and ignores foreign tenantId in input', async () => {
    let capturedUpdateValues: readonly unknown[] = [];
    let capturedFieldDefValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        capturedFieldDefValues = values ?? [];
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('UPDATE') && sql.includes('entity_records')) {
        capturedUpdateValues = values ?? [];
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Updated' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, targetRecordId, {
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
        fields: { title: 'Updated' },
      } as unknown as UpdateEntityRecordInput),
    );

    expect(capturedUpdateValues).toContain(tenantId);
    expect(capturedUpdateValues).not.toContain(otherTenantId);
    expect(capturedFieldDefValues).toContain(tenantId);
    expect(capturedFieldDefValues).not.toContain(otherTenantId);
  });

  it('rejects update if entityTypeId or recordId is missing', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));
    let err1: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update('', targetRecordId, { fields: { title: 'Test' } }),
      );
    } catch (e) {
      err1 = e;
    }
    expect(err1).toBeInstanceOf(ValidationError);
    expect((err1 as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let err2: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update(entityTypeId, '', { fields: { title: 'Test' } }),
      );
    } catch (e) {
      err2 = e;
    }
    expect(err2).toBeInstanceOf(ValidationError);
    expect((err2 as ValidationError).details).toEqual({
      field: 'id',
      reason: 'required',
    });
  });

  it('supports updateEntityRecord alias', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Updated alias' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.updateEntityRecord(entityTypeId, targetRecordId, {
        fields: { title: 'Updated alias' },
      }),
    );
    expect(record.id).toBe(targetRecordId);
  });
});

describe('EntityRecordsService.delete & deleteEntityRecord', () => {
  it('soft-deletes entity record using buildEntityRecordDelete, returning updated record', async () => {
    const capturedSqls: string[] = [];
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSqls.push(sql);
      if (sql.toUpperCase().includes('UPDATE')) {
        capturedValues = values ?? [];
      }
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Soft Deleted' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    const result = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.delete(entityTypeId, targetRecordId),
    );

    expect(result.id).toBe(targetRecordId);
    expect(result.entityTypeId).toBe(entityTypeId);
    const updateSql = capturedSqls.find((s) => s.toUpperCase().includes('UPDATE')) ?? '';
    expect(updateSql).toContain('deleted_at');
    expect(capturedSqls.every((s) => !s.toUpperCase().includes('DELETE FROM'))).toBe(true);
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
    expect(capturedValues).toContain(targetRecordId);
  });

  it('supports DeleteEntityRecordInput object parameter', async () => {
    const query = vi.fn(async () => ({
      rows: [
        entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Soft Deleted' }, {
          deleted_at: new Date('2026-09-17T12:00:00.000Z'),
        }),
      ],
      rowCount: 1,
    }));
    const { service } = harness(query);

    const result = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.delete({ entityTypeId, id: targetRecordId }),
    );

    expect(result.id).toBe(targetRecordId);
  });

  it('throws NotFoundError if record does not exist or tenant does not match during delete', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.delete(entityTypeId, targetRecordId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('enforces tenant isolation in delete: uses context tenantId and ignores foreign tenantId in input', async () => {
    let capturedDeleteValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.toUpperCase().includes('UPDATE')) {
        capturedDeleteValues = values ?? [];
      }
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Soft Deleted' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.delete({
        entityTypeId,
        id: targetRecordId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as DeleteEntityRecordInput),
    );

    expect(capturedDeleteValues).toContain(tenantId);
    expect(capturedDeleteValues).not.toContain(otherTenantId);
  });

  it('rejects delete if entityTypeId or recordId is missing', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));

    let err1: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.delete({ entityTypeId: '', id: targetRecordId }),
      );
    } catch (e) {
      err1 = e;
    }
    expect(err1).toBeInstanceOf(ValidationError);
    expect((err1 as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let err2: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.delete({ entityTypeId, id: '' }),
      );
    } catch (e) {
      err2 = e;
    }
    expect(err2).toBeInstanceOf(ValidationError);
    expect((err2 as ValidationError).details).toEqual({
      field: 'id',
      reason: 'required',
    });
  });

  it('supports deleteEntityRecord alias', async () => {
    const query = vi.fn(async () => ({
      rows: [
        entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Soft Deleted' }, {
          deleted_at: new Date('2026-09-17T12:00:00.000Z'),
        }),
      ],
      rowCount: 1,
    }));
    const { service } = harness(query);

    const result = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.deleteEntityRecord(entityTypeId, targetRecordId),
    );

    expect(result.id).toBe(targetRecordId);
  });
});

describe('EntityRecordsService field validation rules on create and update', () => {
  function sampleFieldDefsWithRules() {
    return [
      {
        key: 'title',
        field_type: 'text',
        is_required: true,
        label: 'Title',
        validation_rules: { min_length: 5 },
      },
      {
        key: 'price',
        field_type: 'money',
        is_required: false,
        label: 'Price',
        validation_rules: { min: 100n },
      },
      {
        key: 'count',
        field_type: 'integer',
        is_required: false,
        label: 'Count',
        validation_rules: {},
      },
    ];
  }

  it('create applies field validation rules: succeeds when rules pass', async () => {
    let insertCalled = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefsWithRules(), rowCount: 3 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        insertCalled = true;
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Valid Title', price: '200' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'Valid Title', price: 200n },
      }),
    );

    expect(insertCalled).toBe(true);
    expect(record.id).toBe(targetRecordId);
  });

  it('create applies field validation rules: succeeds when field has no validation rules', async () => {
    let insertCalled = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        insertCalled = true;
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'No Rules Test' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'No Rules Test' },
      }),
    );

    expect(insertCalled).toBe(true);
    expect(record.id).toBe(targetRecordId);
  });

  it('create applies field validation rules: rejects request when rule fails and does not execute INSERT', async () => {
    let insertCalled = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefsWithRules(), rowCount: 3 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        insertCalled = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { title: 'Tiny', price: 200n }, // 'Tiny' length 4 < 5
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(insertCalled).toBe(false);
  });

  it('update applies field validation rules: succeeds when rules pass', async () => {
    let updateCalled = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefsWithRules(), rowCount: 3 };
      }
      if (sql.includes('UPDATE') && sql.includes('entity_records')) {
        updateCalled = true;
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Updated Title' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const record = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, targetRecordId, {
        fields: { title: 'Updated Title' },
      }),
    );

    expect(updateCalled).toBe(true);
    expect(record.id).toBe(targetRecordId);
  });

  it('update applies field validation rules: rejects request when rule fails and does not execute UPDATE', async () => {
    let updateCalled = false;
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefsWithRules(), rowCount: 3 };
      }
      if (sql.includes('UPDATE') && sql.includes('entity_records')) {
        updateCalled = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update(entityTypeId, targetRecordId, {
          fields: { title: 'Tiny' }, // length 4 < 5
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect(updateCalled).toBe(false);
  });
});

describe('Requirement 6: Money precision on values greater than Number.MAX_SAFE_INTEGER', () => {
  it('preserves exact precision for money values above Number.MAX_SAFE_INTEGER through storage and back', async () => {
    const largeMoney = 9007199254740992000123n;
    const largeMoneyString = '9007199254740992000123';

    const toStorageRes = core.fieldValueToStorage(largeMoney, 'money');
    expect(toStorageRes.ok).toBe(true);
    if (!toStorageRes.ok) throw toStorageRes.error;
    expect(toStorageRes.value).toBe(largeMoneyString);

    const fromStorageRes = core.fieldValueFromStorage(toStorageRes.value, 'money');
    expect(fromStorageRes.ok).toBe(true);
    if (!fromStorageRes.ok) throw fromStorageRes.error;
    expect(fromStorageRes.value).toBe(largeMoney);
    expect(fromStorageRes.value).not.toBe(Number(largeMoney));

    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        return {
          rows: [
            entityRecordDbRow(targetRecordId, entityTypeId, {
              title: 'Expensive Item',
              price: largeMoneyString,
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    const created = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: {
          title: 'Expensive Item',
          price: largeMoney,
        },
      }),
    );

    expect(created.fields.price).toBe(largeMoney);
    expect(typeof created.fields.price).toBe('bigint');
    expect(created.fields.price.toString()).toBe(largeMoneyString);
  });
});

describe('HTTP API server integration: /entity-records routes', () => {
  it('GET /entity-records returns 200 with paginated list for authorized user', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.list as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      items: [
        {
          id: targetRecordId,
          entityTypeId,
          tenantId,
          fields: { title: 'Test Record' },
          createdAt: '2026-09-01T10:00:00.000Z',
          updatedAt: '2026-09-01T10:00:00.000Z',
        },
      ],
      nextCursor: 'next-page-cursor',
      hasMore: true,
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(`${baseUrl}/entity-records?entity_type_id=${entityTypeId}&limit=10`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<{ id: string }>;
      meta: { next_cursor: string; has_more: boolean };
    };
    expect(body.data.length).toBe(1);
    expect(body.data[0]!.id).toBe(targetRecordId);
    expect(body.meta.next_cursor).toBe('next-page-cursor');
    expect(body.meta.has_more).toBe(true);
  });

  it('POST /entity-records returns 201 with created record for authorized user', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.create as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Created Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(`${baseUrl}/entity-records`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        entity_type_id: entityTypeId,
        fields: { title: 'Created Record' },
      }),
    });

    expect(response.status).toBe(201);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(targetRecordId);
  });

  it('GET /entity-records/:entityTypeId/:recordId returns 200 with record', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Single Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(targetRecordId);
  });

  it('PATCH /entity-records/:entityTypeId/:recordId returns 200 with updated record', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.update as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Updated Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
      method: 'PATCH',
      headers: {
        authorization: 'Bearer admin-token',
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        fields: { title: 'Updated Record' },
      }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(targetRecordId);
  });

  it('returns 503 if entityRecordsService is not provided on server', async () => {
    const baseUrl = await startTestServer(null);
    const response = await fetch(`${baseUrl}/entity-records?entity_type_id=${entityTypeId}`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });
    expect(response.status).toBe(503);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/entity-records?entity_type_id=${entityTypeId}`, {
      headers: { accept: 'application/json' },
    });
    expect(response.status).toBe(401);
  });

  it('rejects unauthorized requests with 404 (closed refusal) when permission is missing', async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/entity-records?entity_type_id=${entityTypeId}`, {
      headers: {
        authorization: 'Bearer unauthorized-token',
        accept: 'application/json',
      },
    });
    expect(response.status).toBe(404);
  });

  it('DELETE /entity-records/:entityTypeId/:recordId returns 200 with deleted record for authorized user', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Deleted Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
      deletedAt: '2026-09-17T12:00:00.000Z',
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
      method: 'DELETE',
      headers: {
        authorization: 'Bearer admin-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(targetRecordId);
  });

  it('DELETE /entity-records?entity_type_id=...&id=... returns 200 with deleted record', async () => {
    const mockService = createMockEntityRecordsService();
    (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Deleted Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
      deletedAt: '2026-09-17T12:00:00.000Z',
    });
    const baseUrl = await startTestServer(mockService);

    const response = await fetch(
      `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=${targetRecordId}`,
      {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
        },
      },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(targetRecordId);
  });

  it('DELETE /entity-records rejects unauthorized (readonly) requests with 404', async () => {
    const baseUrl = await startTestServer();
    const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
      method: 'DELETE',
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });
    expect(response.status).toBe(404);
  });
});

describe('Requirement 4: Ten Mutation Guards as specified in task criteria', () => {
  it('Mutation guard 1: право на чтение убрано у списка роняет прогон', async () => {
    let connectCalled = false;
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.list({ entityTypeId, limit: 10 }),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      READ_ENTITY_RECORDS,
    );
    expect(connectCalled).toBe(false);
  });

  it('Mutation guard 2: право на запись убрано у создания роняет прогон', async () => {
    let connectCalled = false;
    const query = vi.fn(async () => ({ rows: sampleFieldDefinitionRows(), rowCount: 5 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.create({ entityTypeId, fields: { title: 'Widget' } }),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_ENTITY_RECORDS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
  });

  it('Mutation guard 3: право на запись убрано у правки роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Case 1: valid input under read-only context -> primary guard throws NotFoundError before audited.execute
    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update(entityTypeId, targetRecordId, { fields: { title: 'Updated' } }),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_ENTITY_RECORDS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Case 2: invalid input under read-only context -> primary guard must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update('', targetRecordId, { fields: { title: 'Updated' } }),
      );
    } catch (err) {
      caughtInvalid = err;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
  });

  it('Mutation guard 4: право на запись перенесено ниже обращения к базе роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    // Create: must fail before connect or query or audited.execute
    let caughtCreate: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.create({ entityTypeId, fields: { title: 'Should fail immediately' } }),
      );
    } catch (err) {
      caughtCreate = err;
    }

    expect(caughtCreate).toBeInstanceOf(NotFoundError);
    expect(caughtCreate).not.toBeInstanceOf(ValidationError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(auditedSpy).not.toHaveBeenCalled();

    // Update: must fail before connect or query or audited.execute
    let caughtUpdate: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update(entityTypeId, targetRecordId, { fields: { title: 'Should fail immediately' } }),
      );
    } catch (err) {
      caughtUpdate = err;
    }

    expect(caughtUpdate).toBeInstanceOf(NotFoundError);
    expect(caughtUpdate).not.toBeInstanceOf(ValidationError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(auditedSpy).not.toHaveBeenCalled();
  });

  it('Mutation guard 5: опознаватель арендатора берётся из тела запроса вместо контекста роняет прогон', async () => {
    // 1. List tenant isolation
    let capturedListValues: readonly unknown[] = [];
    const queryList = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedListValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });
    const { service: listService } = harness(queryList);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      listService.list({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
        limit: 10,
      } as unknown as EntityRecordListOptions),
    );

    expect(capturedListValues).toContain(tenantId);
    expect(capturedListValues).not.toContain(otherTenantId);

    // 2. Get tenant isolation
    let capturedGetValues: readonly unknown[] = [];
    const queryGet = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedGetValues = values ?? [];
      return {
        rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Get test' })],
        rowCount: 1,
      };
    });
    const { service: getService } = harness(queryGet);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      getService.get({
        entityTypeId,
        id: targetRecordId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as Record<string, unknown>),
    );

    expect(capturedGetValues).toContain(tenantId);
    expect(capturedGetValues).not.toContain(otherTenantId);

    // 3. Create tenant isolation
    let insertedTenantId = '';
    const queryCreate = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        insertedTenantId = (values?.find((v) => v === tenantId || v === otherTenantId) as string) ?? '';
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Tenant test' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service: createService } = harness(queryCreate);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      createService.create({
        entityTypeId,
        tenant_id: otherTenantId,
        tenantId: otherTenantId,
        fields: { title: 'Tenant test' },
      } as unknown as CreateEntityRecordInput),
    );

    expect(insertedTenantId).toBe(tenantId);
    expect(insertedTenantId).not.toBe(otherTenantId);

    // 4. Update tenant isolation
    let updatedTenantId = '';
    const queryUpdate = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('UPDATE') && sql.includes('entity_records')) {
        updatedTenantId = (values?.find((v) => v === tenantId || v === otherTenantId) as string) ?? '';
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Tenant update' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service: updateService } = harness(queryUpdate);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      updateService.update(entityTypeId, targetRecordId, {
        entityTypeId,
        tenant_id: otherTenantId,
        tenantId: otherTenantId,
        fields: { title: 'Tenant update' },
      } as unknown as UpdateEntityRecordInput),
    );

    expect(updatedTenantId).toBe(tenantId);
    expect(updatedTenantId).not.toBe(otherTenantId);
  });

  it('Mutation guard 6: тип сущности перестал быть обязательным роняет прогон', async () => {
    const { service } = harness(vi.fn(async () => ({ rows: [], rowCount: 0 })));

    let errList: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.list({ entityTypeId: '', limit: 10 }),
      );
    } catch (e) {
      errList = e;
    }
    expect(errList).toBeInstanceOf(ValidationError);
    expect((errList as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let errGet: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.get('', targetRecordId),
      );
    } catch (e) {
      errGet = e;
    }
    expect(errGet).toBeInstanceOf(ValidationError);
    expect((errGet as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let errCreate: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({ entityTypeId: '', fields: { title: 'Test' } }),
      );
    } catch (e) {
      errCreate = e;
    }
    expect(errCreate).toBeInstanceOf(ValidationError);
    expect((errCreate as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let errUpdate: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update('', targetRecordId, { fields: { title: 'Test' } }),
      );
    } catch (e) {
      errUpdate = e;
    }
    expect(errUpdate).toBeInstanceOf(ValidationError);
    expect((errUpdate as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });
  });

  it('Mutation guard 7: служба проверяет значения сама, не зовя validateEntityRecord роняет прогон', async () => {
    const validateSpy = vi.spyOn(core, 'validateEntityRecord');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Check Validation' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'Check Validation' },
      }),
    );

    expect(validateSpy).toHaveBeenCalled();
  });

  it('Mutation guard 8: значение кладётся в хранилище без перевода через fieldValueToStorage роняет прогон', async () => {
    const toStorageSpy = vi.spyOn(core, 'fieldValueToStorage');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [
            entityRecordDbRow(targetRecordId, entityTypeId, {
              title: 'Storage Check',
              price: '1000',
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'Storage Check', price: 1000n },
      }),
    );

    expect(toStorageSpy).toHaveBeenCalledWith(1000n, 'money');
  });

  it('Mutation guard 9: запрос уходит мимо ApplicationTransaction роняет прогон', async () => {
    let transactionExecuteCalled = false;
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });

    const originalExecute = transaction.execute.bind(transaction);
    vi.spyOn(transaction, 'execute').mockImplementation(async (fn) => {
      transactionExecuteCalled = true;
      return originalExecute(fn);
    });

    const service = new EntityRecordsService(transaction, cursorSecret);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );

    expect(transactionExecuteCalled).toBe(true);
  });

  it('Mutation guard 10: новый корень не добавлен в настройку Caddy роняет прогон', () => {
    const caddyContent = readFileSync(caddyfilePath, 'utf8');

    expect(BUILTIN_ROUTE_ROOTS).toContain('/entity-records');
    expect(isBuiltinRoute('/entity-records')).toBe(true);
    expect(isBuiltinRoute('/entity-records/some-type/some-id')).toBe(true);

    expect(caddyContent).toContain('/entity-records');
    expect(caddyContent).toContain('/entity-records/*');
  });

  it('Mutation guard 11: право на запись убрано у удаления роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Guard 11' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.delete(entityTypeId, targetRecordId),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_ENTITY_RECORDS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
  });

  it('Mutation guard 12: право на запись у удаления перенесено ниже обращения к базе роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Guard 12' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new EntityRecordsService(transaction, cursorSecret);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.delete(entityTypeId, targetRecordId),
      );
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    expect(auditedSpy).not.toHaveBeenCalled();

    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.delete('', ''),
      );
    } catch (err) {
      caughtInvalid = err;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
  });

  it('Mutation guard 13: удаление стало жёстким вместо мягкого роняет прогон', async () => {
    const capturedSqls: string[] = [];
    const query = vi.fn(async (sql: string) => {
      capturedSqls.push(sql);
      return {
        rows: [
          entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Guard 13' }, {
            deleted_at: new Date('2026-09-17T12:00:00.000Z'),
          }),
        ],
        rowCount: 1,
      };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.delete(entityTypeId, targetRecordId),
    );

    const updateSql = capturedSqls.find((s) => s.toUpperCase().includes('UPDATE')) ?? '';
    expect(updateSql).toContain('deleted_at');
    expect(capturedSqls.every((s) => !s.toUpperCase().includes('DELETE FROM'))).toBe(true);
  });

  it('Mutation guard 14: счёт считает без условий отбора (число расходится со строками) роняет прогон', async () => {
    let countSql = '';
    let countValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.toLowerCase().includes('count')) {
        countSql = sql;
        countValues = values ?? [];
        return { rows: [{ count: '10' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        entityTypeId,
        limit: 10,
        customFieldKeys: ['title'],
        filter: { field: 'title', op: 'eq', value: 'Specific' },
      } as unknown as EntityRecordListOptions),
    );

    expect(countSql).toContain('fields');
    expect(countValues).toContain('title');
    expect(countValues).toContain('Specific');
  });

  it('Mutation guard 15: счёт перестал отсекать удалённые роняет прогон', async () => {
    let countSql = '';
    const query = vi.fn(async (sql: string) => {
      if (sql.toLowerCase().includes('count')) {
        countSql = sql;
        return { rows: [{ count: '10' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({ entityTypeId }),
    );

    expect(countSql).toContain('deleted_at');
  });

  it('Mutation guard 16: правила перестали применяться при создании роняет прогон', async () => {
    const rulesSpy = vi.spyOn(core, 'applyFieldValidationRules');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return {
          rows: [
            {
              key: 'title',
              field_type: 'text',
              is_required: true,
              label: 'Title',
              validation_rules: { min_length: 3 },
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Guard 16' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        fields: { title: 'Guard 16' },
      }),
    );

    expect(rulesSpy).toHaveBeenCalledWith('Guard 16', 'text', { min_length: 3 });
  });

  it('Mutation guard 17: правила перестали применяться при правке роняет прогон', async () => {
    const rulesSpy = vi.spyOn(core, 'applyFieldValidationRules');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return {
          rows: [
            {
              key: 'title',
              field_type: 'text',
              is_required: true,
              label: 'Title',
              validation_rules: { min_length: 3 },
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('entity_records')) {
        return {
          rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Guard 17' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, targetRecordId, {
        fields: { title: 'Guard 17' },
      }),
    );

    expect(rulesSpy).toHaveBeenCalledWith('Guard 17', 'text', { min_length: 3 });
  });

  it('Mutation guard 18: отказ правила подменён успехом роняет прогон', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return {
          rows: [
            {
              key: 'title',
              field_type: 'text',
              is_required: true,
              label: 'Title',
              validation_rules: { min_length: 20 },
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { title: 'Too short' },
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'value',
      reason: 'rule_violated',
      rule: 'min_length',
    });
  });

  it('Mutation guard 19: арендатор для счёта берётся из параметров вместо контекста роняет прогон', async () => {
    let capturedCountValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedCountValues = values ?? [];
      return { rows: [{ count: '1' }], rowCount: 1 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as EntityRecordListOptions),
    );

    expect(capturedCountValues).toContain(tenantId);
    expect(capturedCountValues).not.toContain(otherTenantId);
  });

  it('Mutation guard 20: удалённая запись перестаёт попадать в список и в счёт, но строка не исчезает', async () => {
    let deleteSql = '';
    let selectSql = '';
    let countSql = '';
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE') && sql.includes('entity_records')) {
        deleteSql = sql;
        return {
          rows: [
            entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Soft' }, {
              deleted_at: new Date('2026-09-17T12:00:00.000Z'),
            }),
          ],
          rowCount: 1,
        };
      }
      if (sql.toLowerCase().includes('count')) {
        countSql = sql;
        return { rows: [{ count: '0' }], rowCount: 1 };
      }
      if (sql.includes('SELECT') && sql.includes('entity_records')) {
        selectSql = sql;
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.delete(entityTypeId, targetRecordId),
    );

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.count({ entityTypeId }),
    );

    expect(deleteSql).toContain('UPDATE');
    expect(deleteSql).toContain('deleted_at');
    expect(deleteSql).not.toContain('DELETE FROM');

    expect(selectSql).toContain('deleted_at');
    expect(countSql).toContain('deleted_at');
  });

  it('Mutation guard 21: возврат сочинения записи при пустом ответе базы роняет прогон', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return { rows: sampleFieldDefinitionRows(), rowCount: 5 };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = harness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          fields: { title: 'No Fabricated Item' },
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });
});

describe('FND-API-63: Transaction lifecycle and tenant isolation in EntityRecordsService', () => {
  it('служба открывает сделку, устанавливает арендатора перед рабочим запросом и завершает сделку COMMIT', async () => {
    const { service, client } = harness(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Test Record' })],
      rowCount: 1,
    }));

    const result = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, targetRecordId),
    );

    expect(result.id).toBe(targetRecordId);

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    const beginIndex = sqls.indexOf('BEGIN');
    const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
    const businessIndex = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    const commitIndex = sqls.indexOf('COMMIT');

    // 1. Служба открывает сделку: BEGIN является первым вызовом
    expect(beginIndex).toBe(0);

    // 2. Арендатор устанавливается строго перед рабочим запросом
    expect(setConfigIndex).toBeGreaterThan(beginIndex);
    expect(businessIndex).toBeGreaterThan(setConfigIndex);
    expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIndex]![1]).toContain(tenantId);

    // 3. Сделка завершается COMMIT в конце
    expect(commitIndex).toBeGreaterThan(businessIndex);
    expect(commitIndex).toBe(sqls.length - 1);
  });

  it('служба откатывает сделку ROLLBACK при ошибке рабочего запроса', async () => {
    const { service, client } = harness(async () => {
      throw new Error('db failure');
    });

    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.get(entityTypeId, targetRecordId),
      );
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    expect(sqls[0]).toBe('BEGIN');
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
  });

  it('порча: служба перестала открывать сделку роняет прогон', async () => {
    const { service, client } = harness(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Normal' })],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, targetRecordId),
    );
    const sqls = client.query.mock.calls.map(([s]) => s.trim());
    expect(sqls[0]).toBe('BEGIN');
  });

  it('порча: арендатор не устанавливается перед рабочим запросом роняет прогон', async () => {
    const { service, client } = harness(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Normal' })],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 10 }),
    );
    const calls = client.query.mock.calls;
    const setConfigIdx = calls.findIndex(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    const firstBusinessIdx = calls.findIndex(
      ([s]) => !s.trim().startsWith('BEGIN') && !s.trim().startsWith('COMMIT') && !s.trim().startsWith('SELECT set_config'),
    );
    expect(setConfigIdx).toBeGreaterThan(-1);
    expect(firstBusinessIdx).toBeGreaterThan(setConfigIdx);
    expect(calls[setConfigIdx]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIdx]![1]).toContain(tenantId);
  });

  it('порча: арендатор устанавливается не из контекста запроса, а из тела роняет прогон', async () => {
    let capturedValues: readonly unknown[] = [];
    const { service, client } = harness(async (_sql, values) => {
      capturedValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
        limit: 10,
      } as unknown as EntityRecordListOptions),
    );

    const calls = client.query.mock.calls;
    const setConfigCall = calls.find(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    expect(setConfigCall).toBeDefined();
    // set_config строго берёт context.tenantId, а не tenantId из опций
    expect(setConfigCall![1]?.[0]).toBe(tenantId);
    expect(setConfigCall![1]).toContain(tenantId);
    expect(setConfigCall![1]).not.toContain(otherTenantId);
    // В запросе отбора тоже только context.tenantId
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('порча: сделка не завершается роняет прогон', async () => {
    const { service, client } = harness(async () => ({
      rows: [entityRecordDbRow(targetRecordId, entityTypeId, { title: 'Normal' })],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, targetRecordId),
    );
    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());
    const commitIdx = sqls.indexOf('COMMIT');
    const businessIdx = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    expect(commitIdx).toBeGreaterThan(businessIdx);
    expect(commitIdx).toBe(sqls.length - 1);
  });
});

describe('FND-API-71: одно имя на довод в путях записей и никаких молчаливых проглатываний', () => {
  function sampleDeletedRecordData() {
    return {
      id: targetRecordId,
      entityTypeId,
      tenantId,
      fields: { title: 'Deleted Record' },
      createdAt: '2026-09-01T10:00:00.000Z',
      updatedAt: '2026-09-01T10:00:00.000Z',
      deletedAt: '2026-09-17T12:00:00.000Z',
    };
  }

  describe('Требование 5: удаление по единственному принятому имени довода работает', () => {
    it('удаление через строку запроса по именам entity_type_id и id возвращает 200', async () => {
      const mockService = createMockEntityRecordsService();
      (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(sampleDeletedRecordData());
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=${targetRecordId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
          },
        },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { id: string } };
      expect(body.data.id).toBe(targetRecordId);
      expect(mockService.delete).toHaveBeenCalledTimes(1);
      expect(mockService.delete).toHaveBeenCalledWith(entityTypeId, targetRecordId);
    });

    it('удаление через тело по именам entity_type_id и id возвращает 200', async () => {
      const mockService = createMockEntityRecordsService();
      (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(sampleDeletedRecordData());
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          entity_type_id: entityTypeId,
          id: targetRecordId,
        }),
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { id: string } };
      expect(body.data.id).toBe(targetRecordId);
      expect(mockService.delete).toHaveBeenCalledTimes(1);
      expect(mockService.delete).toHaveBeenCalledWith(entityTypeId, targetRecordId);
    });

    it('удаление через путь /entity-records/:entityTypeId/:recordId работает', async () => {
      const mockService = createMockEntityRecordsService();
      (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(sampleDeletedRecordData());
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
        },
      });

      expect(response.status).toBe(200);
      const body = (await response.json()) as { data: { id: string } };
      expect(body.data.id).toBe(targetRecordId);
      expect(mockService.delete).toHaveBeenCalledTimes(1);
      expect(mockService.delete).toHaveBeenCalledWith(entityTypeId, targetRecordId);
    });

    it('пустое тело при удалении допустимо, если довод пришёл в строке запроса', async () => {
      const mockService = createMockEntityRecordsService();
      (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(sampleDeletedRecordData());
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=${targetRecordId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
            'content-type': 'application/json',
          },
          body: '',
        },
      );

      expect(response.status).toBe(200);
      expect(mockService.delete).toHaveBeenCalledWith(entityTypeId, targetRecordId);
    });

    it('пустое тело при удалении допустимо, если довод пришёл в пути', async () => {
      const mockService = createMockEntityRecordsService();
      (mockService.delete as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(sampleDeletedRecordData());
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: '{}',
      });

      expect(response.status).toBe(200);
      expect(mockService.delete).toHaveBeenCalledWith(entityTypeId, targetRecordId);
    });
  });

  describe('Требование 6: удаление со старым именем довода отказывает, а не срабатывает молча', () => {
    it.each([
      ['entity_type', `entity_type=${entityTypeId}&id=${targetRecordId}`],
      ['type', `type=${entityTypeId}&id=${targetRecordId}`],
      ['recordId', `entity_type_id=${entityTypeId}&recordId=${targetRecordId}`],
      ['record_id', `entity_type_id=${entityTypeId}&record_id=${targetRecordId}`],
      ['entity_type и recordId', `entity_type=${entityTypeId}&recordId=${targetRecordId}`],
    ])('отказывает при старом имени довода в строке запроса: %s', async (_name, queryString) => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records?${queryString}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
        },
      });

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).not.toBe(200);
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['entity_type', { entity_type: entityTypeId, id: targetRecordId }],
      ['type', { type: entityTypeId, id: targetRecordId }],
      ['entityTypeId', { entityTypeId, id: targetRecordId }],
      ['recordId', { entity_type_id: entityTypeId, recordId: targetRecordId }],
      ['record_id', { entity_type_id: entityTypeId, record_id: targetRecordId }],
      ['entityTypeId и recordId', { entityTypeId, recordId: targetRecordId }],
    ])('отказывает при старом имени довода в теле: %s', async (_name, payload) => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).not.toBe(200);
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('отказывает при старом имени entity_type или type для пути /entity-records/:recordId', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const res1 = await fetch(`${baseUrl}/entity-records/${targetRecordId}?entity_type=${entityTypeId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
        },
      });
      expect(res1.status).toBeGreaterThanOrEqual(400);
      expect(mockService.delete).not.toHaveBeenCalled();

      const res2 = await fetch(`${baseUrl}/entity-records/${targetRecordId}?type=${entityTypeId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
        },
      });
      expect(res2.status).toBeGreaterThanOrEqual(400);
      expect(mockService.delete).not.toHaveBeenCalled();

      const res3 = await fetch(`${baseUrl}/entity-records/${targetRecordId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ entityTypeId }),
      });
      expect(res3.status).toBeGreaterThanOrEqual(400);
      expect(mockService.delete).not.toHaveBeenCalled();
    });
  });

  describe('Требование 7: негодное тело на удалении даёт отказ, и запись остаётся на месте', () => {
    it('негодный JSON в теле при DELETE /entity-records даёт отказ с причиной invalid_body и не вызывает удаление', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: '{"malformed": json-is-broken',
      });

      expect(response.status).toBe(400);
      const json = (await response.json()) as { status?: string };
      expect(json.status).toBe('invalid_body');
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('негодный JSON в теле при наличии параметров в URL не проглатывается, а даёт отказ', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=${targetRecordId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
            'content-type': 'application/json',
          },
          body: '{"unclosed": "brace"',
        },
      );

      expect(response.status).toBe(400);
      const json = (await response.json()) as { status?: string };
      expect(json.status).toBe('invalid_body');
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('негодный JSON в теле при вызове /entity-records/:entityTypeId/:recordId даёт отказ', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: 'NOT_JSON',
      });

      expect(response.status).toBe(400);
      const json = (await response.json()) as { status?: string };
      expect(json.status).toBe('invalid_body');
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it.each([
      ['массив', '[1, 2, 3]'],
      ['число', '42'],
      ['строка', '"some string"'],
      ['null', 'null'],
      ['пустой объект без доводов', '{}'],
    ])('недопустимое значение тела (%s) даёт отказ и сохраняет запись', async (_label, rawBody) => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const response = await fetch(`${baseUrl}/entity-records`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: rawBody,
      });

      expect(response.status).toBe(400);
      expect(mockService.delete).not.toHaveBeenCalled();
    });
  });

  describe('Критерий 4: Сторожа мутаций (четыре обязательных сценария порчи)', () => {
    it('Mutation guard 1 (FND-API-71): снова принимается старое написание довода роняет прогон', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const queryChecks = [
        `entity_type=${entityTypeId}&id=${targetRecordId}`,
        `type=${entityTypeId}&id=${targetRecordId}`,
        `entity_type_id=${entityTypeId}&recordId=${targetRecordId}`,
      ];

      for (const qs of queryChecks) {
        const res = await fetch(`${baseUrl}/entity-records?${qs}`, {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
          },
        });
        expect(res.status).toBeGreaterThanOrEqual(400);
      }

      const bodyChecks = [
        { entity_type: entityTypeId, id: targetRecordId },
        { type: entityTypeId, id: targetRecordId },
        { entityTypeId, id: targetRecordId },
        { entity_type_id: entityTypeId, recordId: targetRecordId },
      ];

      for (const payload of bodyChecks) {
        const res = await fetch(`${baseUrl}/entity-records`, {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
            'content-type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        expect(res.status).toBeGreaterThanOrEqual(400);
      }

      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('Mutation guard 2 (FND-API-71): негодное тело снова проглатывается роняет прогон', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const res = await fetch(
        `${baseUrl}/entity-records/${entityTypeId}/${targetRecordId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
            'content-type': 'application/json',
          },
          body: '{ invalid_json_syntax: true, ',
        },
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { status?: string };
      expect(body.status).toBe('invalid_body');
      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('Mutation guard 3 (FND-API-71): удаление идёт с пустым опознавателем роняет прогон', async () => {
      const mockService = createMockEntityRecordsService();
      const baseUrl = await startTestServer(mockService);

      const resEmptyIdQuery = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
          },
        },
      );
      expect(resEmptyIdQuery.status).toBeGreaterThanOrEqual(400);

      const resMissingIdQuery = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
          },
        },
      );
      expect(resMissingIdQuery.status).toBeGreaterThanOrEqual(400);

      const resEmptyIdBody = await fetch(`${baseUrl}/entity-records`, {
        method: 'DELETE',
        headers: {
          authorization: 'Bearer admin-token',
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ entity_type_id: entityTypeId, id: '' }),
      });
      expect(resEmptyIdBody.status).toBeGreaterThanOrEqual(400);

      expect(mockService.delete).not.toHaveBeenCalled();
    });

    it('Mutation guard 4 (FND-API-71): удаление зовёт средство под вторым именем роняет прогон', async () => {
      const deleteSpy = vi.fn().mockResolvedValue(sampleDeletedRecordData());
      const deleteEntityRecordSpy = vi.fn().mockResolvedValue(sampleDeletedRecordData());

      const mockService = {
        ...createMockEntityRecordsService(),
        delete: deleteSpy,
        deleteEntityRecord: deleteEntityRecordSpy,
      } as unknown as EntityRecordsService;

      const baseUrl = await startTestServer(mockService);

      const res = await fetch(
        `${baseUrl}/entity-records?entity_type_id=${entityTypeId}&id=${targetRecordId}`,
        {
          method: 'DELETE',
          headers: {
            authorization: 'Bearer admin-token',
            accept: 'application/json',
          },
        },
      );

      expect(res.status).toBe(200);
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(deleteSpy).toHaveBeenCalledWith(entityTypeId, targetRecordId);
      expect(deleteEntityRecordSpy).not.toHaveBeenCalled();
    });
  });
});

