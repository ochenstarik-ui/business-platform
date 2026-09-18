import { once } from 'node:events';
import { type Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  ConflictError,
  NotFoundError,
  permission,
  type Ulid,
} from '@krona/core';

import {
  ENTITY_TYPE_SLUG_REGEX,
  EntityTypesService,
  isTenantOwner,
  isUniqueViolation,
  READ_ENTITY_TYPES,
  requireTenantOwner,
  SlugTakenError,
  type CreateEntityTypeInput,
  type CreatedEntityType,
} from '../src/entity-types.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { createApiServer } from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const tenantId = assertUlid('01J00000000000000000000000');
const otherTenantId = assertUlid('01J00000000000000000000099');
const ownerUserId = assertUlid('01J00000000000000000000001');
const memberUserId = assertUlid('01J00000000000000000000002');
const otherOwnerUserId = assertUlid('01J00000000000000000000004');
const requestId = '01J00000000000000000000003';
const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid,
  currentTenantId: Ulid,
): RequestContext {
  return {
    tenantId: currentTenantId,
    userId,
    roles,
    permissions,
    locale: 'ru-RU',
    requestId,
  };
}

const ownerContext = buildContext(
  ['owner'],
  [READ_ENTITY_TYPES, permission('records:write')],
  ownerUserId,
  tenantId,
);

const memberContext = buildContext(
  ['member'],
  [READ_ENTITY_TYPES, permission('records:write')],
  memberUserId,
  tenantId,
);

const guestContext = buildContext(['guest'], [], memberUserId, tenantId);

const otherTenantOwnerContext = buildContext(
  ['owner'],
  [READ_ENTITY_TYPES],
  otherOwnerUserId,
  otherTenantId,
);

interface StoredEntityTypeRow {
  id: string;
  tenant_id: string;
  slug: string;
  name: string;
  is_system: boolean;
  created_at: Date;
  updated_at: Date;
}

interface ExecutedQuery {
  sql: string;
  params: readonly unknown[];
}

/** Раскладывает значения INSERT по именам столбцов из самого SQL, без догадок о порядке. */
function insertValuesByColumn(sql: string, params: readonly unknown[]): Record<string, unknown> {
  const match = /^INSERT INTO\s+"?entity_types"?\s*\(([^)]*)\)/i.exec(sql);
  if (!match) {
    throw new Error(`Не разобран INSERT: ${sql}`);
  }
  const columns = match[1]!.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const byColumn: Record<string, unknown> = {};
  columns.forEach((column, index) => {
    byColumn[column] = params[index];
  });
  return byColumn;
}

function createMockHarness(
  initialRows: StoredEntityTypeRow[] = [],
  options: { insertReturnsNoRows?: boolean } = {},
) {
  const table = new Map<string, StoredEntityTypeRow>();
  for (const row of initialRows) {
    table.set(`${row.tenant_id}:${row.slug}`, { ...row });
  }

  const executedQueries: ExecutedQuery[] = [];
  const insertedValues: Record<string, unknown>[] = [];
  let connectCalls = 0;

  const clientQuery = vi.fn(async (sql: string, params?: readonly unknown[]) => {
    const trimmed = sql.trim();
    const p = params ?? [];
    executedQueries.push({ sql: trimmed, params: p });

    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0, fields: [] };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: p[0] ?? '' }], rowCount: 1, fields: [] };
    }

    if (/^INSERT INTO\s+"?entity_types"?/i.test(trimmed)) {
      const values = insertValuesByColumn(trimmed, p);
      insertedValues.push(values);
      const tenant = String(values.tenant_id);
      const slug = String(values.slug);
      const key = `${tenant}:${slug}`;
      if (table.has(key)) {
        const uniqueError = new Error(
          'duplicate key value violates unique constraint "entity_types_tenant_id_slug_key"',
        ) as Error & { code: string };
        uniqueError.code = '23505';
        throw uniqueError;
      }
      if (options.insertReturnsNoRows === true) {
        return { rows: [], rowCount: 0, fields: [] };
      }
      const now = new Date('2026-09-18T12:00:00.000Z');
      const row: StoredEntityTypeRow = {
        id: String(values.id),
        tenant_id: tenant,
        slug,
        name: String(values.name),
        is_system: Boolean(values.is_system),
        created_at: now,
        updated_at: now,
      };
      table.set(key, row);
      return { rows: [row], rowCount: 1, fields: [] };
    }

    if (/^SELECT/i.test(trimmed) && trimmed.includes('entity_types')) {
      const tenantParam = String(p[0] ?? '');
      const matching = [...table.values()].filter((row) => row.tenant_id === tenantParam);
      return { rows: matching, rowCount: matching.length, fields: [] };
    }

    return { rows: [], rowCount: 0, fields: [] };
  });

  const client: TransactionClient = {
    query: clientQuery,
    release: vi.fn(),
  };

  const pool = {
    connect: vi.fn(async () => {
      connectCalls++;
      return client;
    }),
  };

  const transaction = new ApplicationTransaction(pool);
  const service = new EntityTypesService(transaction);

  return {
    get connectCalls() {
      return connectCalls;
    },
    executedQueries,
    insertedValues,
    insertQueries: () => executedQueries.filter((q) => /^INSERT INTO/i.test(q.sql)),
    sqlKinds: () =>
      executedQueries.map((q) => {
        if (q.sql === 'BEGIN' || q.sql === 'COMMIT' || q.sql === 'ROLLBACK') return q.sql;
        if (q.sql.startsWith('SELECT set_config')) return 'SET_CONFIG';
        if (/^INSERT INTO/i.test(q.sql)) return 'INSERT';
        if (/^SELECT/i.test(q.sql)) return 'SELECT';
        return 'OTHER';
      }),
    table,
    transaction,
    service,
    client,
  };
}

const servers: Server[] = [];

async function startTestServer(options?: {
  entityTypesService?: Parameters<typeof createApiServer>[0]['entityTypesService'];
}) {
  const sessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'owner-token') {
        return { sessionId: '01J00000000000000000000088', context: ownerContext };
      }
      if (token === 'member-token') {
        return { sessionId: '01J00000000000000000000089', context: memberContext };
      }
      if (token === 'guest-token') {
        return { sessionId: '01J00000000000000000000090', context: guestContext };
      }
      if (token === 'other-owner-token') {
        return { sessionId: '01J00000000000000000000091', context: otherTenantOwnerContext };
      }
      return null;
    }),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };

  const server = createApiServer({
    readinessCheck: async () => ({ postgres: true, redis: true }),
    sessionService,
    ...(options?.entityTypesService ? { entityTypesService: options.entityTypesService } : {}),
  });

  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Server address missing');
  }
  return `http://127.0.0.1:${address.port}`;
}

async function postEntityType(baseUrl: string, token: string, body: unknown) {
  return fetch(`${baseUrl}/entity-types`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });
}

interface CreatedBody {
  data: CreatedEntityType;
  meta: { request_id: string };
}

interface ErrorBody {
  error: { reason: string };
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (servers.length > 0) {
    const s = servers.pop();
    if (s) {
      s.closeAllConnections();
      s.close();
      await once(s, 'close');
    }
  }
});

describe('FND-API-75 — заведение вида сущности', () => {
  describe('1. Годный запрос', () => {
    it('POST /entity-types даёт 201 и запись с теми же slug и name', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'products', name: 'Товары' });

      expect(res.status).toBe(201);
      const json = (await res.json()) as CreatedBody;
      expect(json.data.slug).toBe('products');
      expect(json.data.name).toBe('Товары');
      expect(json.data.is_system).toBe(false);
      expect(json.data.id).toMatch(ULID_PATTERN);
      expect(json.data.created_at).toBe('2026-09-18T12:00:00.000Z');
      expect(json.data.updated_at).toBe('2026-09-18T12:00:00.000Z');
      expect(Object.keys(json.data).sort()).toEqual(
        ['created_at', 'id', 'is_system', 'name', 'slug', 'updated_at'],
      );
      expect(typeof json.meta.request_id).toBe('string');
      expect(json.meta.request_id.length).toBeGreaterThan(0);

      const stored = harness.table.get(`${tenantId}:products`);
      expect(stored).toBeDefined();
      expect(stored?.slug).toBe('products');
      expect(stored?.name).toBe('Товары');
      expect(stored?.id).toBe(json.data.id);
      expect(harness.insertQueries()).toHaveLength(1);
    });

    it('служба: create возвращает ровно шесть полей договора без второго написания имён', async () => {
      const harness = createMockHarness();

      const created = await runWithRequestContext(ownerContext, () =>
        harness.service.create({ slug: 'suppliers', name: 'Поставщики' }),
      );

      expect(created).toEqual({
        id: expect.stringMatching(ULID_PATTERN),
        slug: 'suppliers',
        name: 'Поставщики',
        is_system: false,
        created_at: '2026-09-18T12:00:00.000Z',
        updated_at: '2026-09-18T12:00:00.000Z',
      });
      expect(created).not.toHaveProperty('tenant_id');
      expect(created).not.toHaveProperty('tenantId');
      expect(created).not.toHaveProperty('isSystem');
      expect(created).not.toHaveProperty('createdAt');
      expect(created).not.toHaveProperty('updatedAt');
      expect(Object.isFrozen(created)).toBe(true);
    });

    it('name обрезается по краям, slug уходит в базу как прислан', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'units', name: '  Единицы  ' });

      expect(res.status).toBe(201);
      const json = (await res.json()) as CreatedBody;
      expect(json.data.name).toBe('Единицы');
      expect(json.data.slug).toBe('units');
      expect(harness.insertedValues).toHaveLength(1);
      expect(harness.insertedValues[0]!.name).toBe('Единицы');
      expect(harness.insertedValues[0]!.slug).toBe('units');
    });

    it('slug длиной ровно 63 знака принимается (граница образца)', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });
      const slug = `a${'b'.repeat(62)}`;
      expect(slug).toHaveLength(63);
      expect(ENTITY_TYPE_SLUG_REGEX.test(slug)).toBe(true);

      const res = await postEntityType(baseUrl, 'owner-token', { slug, name: 'Граница' });

      expect(res.status).toBe(201);
      const json = (await res.json()) as CreatedBody;
      expect(json.data.slug).toBe(slug);
      expect(harness.table.has(`${tenantId}:${slug}`)).toBe(true);
    });

    it('заведённый вид читается GET /entity-types тем, кто читает виды (простой участник)', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const createRes = await postEntityType(baseUrl, 'owner-token', { slug: 'positions', name: 'Должности' });
      expect(createRes.status).toBe(201);

      const listRes = await fetch(`${baseUrl}/entity-types`, {
        headers: { Authorization: 'Bearer member-token', Accept: 'application/json' },
      });
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { data: { slug: string; name: string }[] };
      expect(listJson.data).toHaveLength(1);
      expect(listJson.data[0]!.slug).toBe('positions');
      expect(listJson.data[0]!.name).toBe('Должности');
    });
  });

  describe('2. is_system снаружи задать нельзя', () => {
    it('HTTP: is_system: true в теле — в базу уходит ложь, в ответе ложь', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', {
        slug: 'system_like',
        name: 'Как служебный',
        is_system: true,
        isSystem: true,
      });

      expect(res.status).toBe(201);
      const json = (await res.json()) as CreatedBody;
      expect(json.data.is_system).toBe(false);
      expect(harness.insertedValues).toHaveLength(1);
      expect(harness.insertedValues[0]!.is_system).toBe(false);
      expect(harness.table.get(`${tenantId}:system_like`)?.is_system).toBe(false);
    });

    it('служба: is_system и isSystem во входе игнорируются, в INSERT только ложь', async () => {
      const harness = createMockHarness();

      const created = await runWithRequestContext(ownerContext, () =>
        harness.service.create({
          slug: 'forced_system',
          name: 'Принудительно',
          is_system: true,
          isSystem: true,
        } as CreateEntityTypeInput),
      );

      expect(created.is_system).toBe(false);
      expect(harness.insertedValues).toHaveLength(1);
      expect(harness.insertedValues[0]!.is_system).toBe(false);
      expect(harness.insertedValues[0]!.is_system).not.toBe(true);
      const insertParams = harness.insertQueries()[0]!.params;
      expect(insertParams).toContain(false);
      expect(insertParams).not.toContain(true);
    });
  });

  describe('3. Негодный slug — 400 без молчаливой правки', () => {
    const badSlugs: readonly { label: string; slug: string }[] = [
      { label: 'заглавные', slug: 'Products' },
      { label: 'пробел', slug: 'my products' },
      { label: 'начинается с цифры', slug: '1products' },
      { label: 'длиннее 63', slug: `a${'b'.repeat(63)}` },
      { label: 'дефис', slug: 'my-products' },
      { label: 'пустой', slug: '' },
    ];

    it('образец ENTITY_TYPE_SLUG_REGEX отвергает каждый негодный slug', () => {
      expect(ENTITY_TYPE_SLUG_REGEX.source).toBe('^[a-z][a-z0-9_]{0,62}$');
      for (const { slug } of badSlugs) {
        expect(ENTITY_TYPE_SLUG_REGEX.test(slug)).toBe(false);
      }
      expect(badSlugs[3]!.slug).toHaveLength(64);
    });

    it('HTTP: каждый негодный slug даёт 400 invalid_slug, запись не пишется, база не трогается', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      for (const { slug } of badSlugs) {
        const res = await postEntityType(baseUrl, 'owner-token', { slug, name: 'Имя' });
        expect(res.status).toBe(400);
        const json = (await res.json()) as ErrorBody;
        expect(json).toEqual({ error: { reason: 'invalid_slug' } });
      }

      expect(harness.insertQueries()).toHaveLength(0);
      expect(harness.table.size).toBe(0);
      expect(harness.connectCalls).toBe(0);
    });

    it('HTTP: slug не строка (число, null, отсутствует) — 400 invalid_slug', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      for (const body of [{ slug: 42, name: 'Имя' }, { slug: null, name: 'Имя' }, { name: 'Имя' }]) {
        const res = await postEntityType(baseUrl, 'owner-token', body);
        expect(res.status).toBe(400);
        const json = (await res.json()) as ErrorBody;
        expect(json.error.reason).toBe('invalid_slug');
      }
      expect(harness.insertQueries()).toHaveLength(0);
    });

    it('заглавный slug не приводится к строчному: Products даёт 400, а не 201 с products', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'Products', name: 'Товары' });

      expect(res.status).toBe(400);
      expect(harness.table.has(`${tenantId}:products`)).toBe(false);
      expect(harness.table.has(`${tenantId}:Products`)).toBe(false);
    });

    it('служба: негодный slug — ValidationError по полю slug, до обращения к базе', async () => {
      const harness = createMockHarness();

      for (const { slug } of badSlugs) {
        let caught: unknown;
        try {
          await runWithRequestContext(ownerContext, () =>
            harness.service.create({ slug, name: 'Имя' }),
          );
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(Error);
        expect((caught as { details?: unknown }).details).toEqual({
          field: 'slug',
          reason: 'invalid_slug',
        });
      }

      expect(harness.connectCalls).toBe(0);
      expect(harness.executedQueries).toHaveLength(0);
    });
  });

  describe('4. Негодное name — 400', () => {
    it('HTTP: пустое name и name из одних пробелов дают 400 invalid_name, запись не пишется', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      for (const name of ['', '   ', '\t\n ']) {
        const res = await postEntityType(baseUrl, 'owner-token', { slug: 'valid_slug', name });
        expect(res.status).toBe(400);
        const json = (await res.json()) as ErrorBody;
        expect(json).toEqual({ error: { reason: 'invalid_name' } });
      }

      expect(harness.insertQueries()).toHaveLength(0);
      expect(harness.table.size).toBe(0);
      expect(harness.connectCalls).toBe(0);
    });

    it('HTTP: name не строка или отсутствует — 400 invalid_name', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      for (const body of [{ slug: 'valid_slug', name: 7 }, { slug: 'valid_slug', name: null }, { slug: 'valid_slug' }]) {
        const res = await postEntityType(baseUrl, 'owner-token', body);
        expect(res.status).toBe(400);
        const json = (await res.json()) as ErrorBody;
        expect(json.error.reason).toBe('invalid_name');
      }
      expect(harness.insertQueries()).toHaveLength(0);
    });

    it('служба: пустое name — ValidationError по полю name, до обращения к базе', async () => {
      const harness = createMockHarness();

      for (const name of ['', '   ']) {
        let caught: unknown;
        try {
          await runWithRequestContext(ownerContext, () =>
            harness.service.create({ slug: 'valid_slug', name }),
          );
        } catch (error) {
          caught = error;
        }
        expect((caught as { details?: unknown }).details).toEqual({
          field: 'name',
          reason: 'invalid_name',
        });
      }

      expect(harness.connectCalls).toBe(0);
    });
  });

  describe('5. Повтор slug — 409 slug_taken', () => {
    it('HTTP: второй POST с тем же slug у того же арендатора даёт 409 { error: { reason: slug_taken } }', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const first = await postEntityType(baseUrl, 'owner-token', { slug: 'clients', name: 'Клиенты' });
      expect(first.status).toBe(201);
      const firstJson = (await first.json()) as CreatedBody;

      const second = await postEntityType(baseUrl, 'owner-token', { slug: 'clients', name: 'Клиенты 2' });
      expect(second.status).toBe(409);
      const secondJson = (await second.json()) as ErrorBody;
      expect(secondJson).toEqual({ error: { reason: 'slug_taken' } });

      const stored = harness.table.get(`${tenantId}:clients`);
      expect(stored?.name).toBe('Клиенты');
      expect(stored?.id).toBe(firstJson.data.id);
      expect(harness.table.size).toBe(1);
    });

    it('HTTP: при 409 сделка откатывается ROLLBACK, COMMIT не выполняется', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          slug: 'clients',
          name: 'Клиенты',
          is_system: false,
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
      ]);
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'clients', name: 'Дубль' });

      expect(res.status).toBe(409);
      expect(harness.sqlKinds()).toEqual(['BEGIN', 'SET_CONFIG', 'INSERT', 'ROLLBACK']);
      expect(harness.client.release).toHaveBeenCalledTimes(1);
    });

    it('служба: повтор slug поднимает SlugTakenError — ConflictError с reason slug_taken', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          slug: 'clients',
          name: 'Клиенты',
          is_system: false,
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
      ]);

      let caught: unknown;
      try {
        await runWithRequestContext(ownerContext, () =>
          harness.service.create({ slug: 'clients', name: 'Дубль' }),
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(SlugTakenError);
      expect(caught).toBeInstanceOf(ConflictError);
      expect((caught as ConflictError).details).toEqual({ reason: 'slug_taken' });
      expect(isUniqueViolation({ code: '23505' })).toBe(true);
      expect(isUniqueViolation(new Error('something else'))).toBe(false);
      expect(isUniqueViolation(null)).toBe(false);
    });

    it('тот же slug у другого арендатора — не повтор: 201', async () => {
      const harness = createMockHarness([
        {
          id: assertUlid('01J00000000000000000000010'),
          tenant_id: tenantId,
          slug: 'clients',
          name: 'Клиенты',
          is_system: false,
          created_at: new Date('2026-09-01T00:00:00Z'),
          updated_at: new Date('2026-09-01T00:00:00Z'),
        },
      ]);
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'other-owner-token', { slug: 'clients', name: 'Клиенты Б' });

      expect(res.status).toBe(201);
      expect(harness.table.has(`${otherTenantId}:clients`)).toBe(true);
      expect(harness.table.get(`${tenantId}:clients`)?.name).toBe('Клиенты');
      expect(harness.insertedValues[0]!.tenant_id).toBe(otherTenantId);
    });
  });

  describe('6. Заводить может только владелец', () => {
    it('HTTP: простой участник с records:write получает 404, запись не пишется, база не трогается', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'member-token', { slug: 'products', name: 'Товары' });

      expect(res.status).toBe(404);
      const json = (await res.json()) as { status: string };
      expect(json.status).toBe('not_found');
      expect(harness.connectCalls).toBe(0);
      expect(harness.executedQueries).toHaveLength(0);
      expect(harness.table.size).toBe(0);
    });

    it('HTTP: гость без прав получает 404', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'guest-token', { slug: 'products', name: 'Товары' });

      expect(res.status).toBe(404);
      expect(harness.connectCalls).toBe(0);
    });

    it('HTTP: без жетона — 401, база не трогается', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await fetch(`${baseUrl}/entity-types`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ slug: 'products', name: 'Товары' }),
      });

      expect(res.status).toBe(401);
      expect(harness.connectCalls).toBe(0);
    });

    it('HTTP: проверка прав идёт раньше разбора тела — участник с негодным slug получает 404, а не 400', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'member-token', { slug: 'Bad Slug', name: '' });

      expect(res.status).toBe(404);
      expect(harness.connectCalls).toBe(0);
    });

    it('служба: под правами участника create бросает NotFoundError до обращения к базе', async () => {
      const harness = createMockHarness();

      let caught: unknown;
      try {
        await runWithRequestContext(memberContext, () =>
          harness.service.create({ slug: 'products', name: 'Товары' }),
        );
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(NotFoundError);
      expect(harness.connectCalls).toBe(0);
      expect(harness.executedQueries).toHaveLength(0);
      expect(harness.table.size).toBe(0);
    });

    it('isTenantOwner и requireTenantOwner: владелец — да, участник и гость — нет', () => {
      expect(isTenantOwner(ownerContext)).toBe(true);
      expect(isTenantOwner(otherTenantOwnerContext)).toBe(true);
      expect(isTenantOwner(memberContext)).toBe(false);
      expect(isTenantOwner(guestContext)).toBe(false);
      expect(() => requireTenantOwner(ownerContext)).not.toThrow();
      expect(() => requireTenantOwner(memberContext)).toThrow(NotFoundError);
      expect(() => requireTenantOwner(guestContext)).toThrow(NotFoundError);
    });
  });

  describe('7. Арендатор из окружения запроса, не из тела', () => {
    it('HTTP: чужой tenant_id в теле не попадает ни в запрос к базе, ни в ответ', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', {
        slug: 'products',
        name: 'Товары',
        tenant_id: otherTenantId,
        tenantId: otherTenantId,
      });

      expect(res.status).toBe(201);
      const rawBody = await res.text();
      expect(rawBody).not.toContain(otherTenantId);
      const json = JSON.parse(rawBody) as CreatedBody;
      expect(json.data).not.toHaveProperty('tenant_id');
      expect(json.data).not.toHaveProperty('tenantId');

      expect(harness.insertedValues).toHaveLength(1);
      expect(harness.insertedValues[0]!.tenant_id).toBe(tenantId);
      for (const query of harness.executedQueries) {
        expect(query.params).not.toContain(otherTenantId);
        expect(query.sql).not.toContain(otherTenantId);
      }
      expect(harness.table.has(`${tenantId}:products`)).toBe(true);
      expect(harness.table.has(`${otherTenantId}:products`)).toBe(false);
    });

    it('служба: tenant_id и tenantId во входе игнорируются, set_config и INSERT несут арендатора из окружения', async () => {
      const harness = createMockHarness();

      await runWithRequestContext(ownerContext, () =>
        harness.service.create({
          slug: 'products',
          name: 'Товары',
          tenant_id: otherTenantId,
          tenantId: otherTenantId,
        } as CreateEntityTypeInput),
      );

      const setConfig = harness.executedQueries.find((q) => q.sql.startsWith('SELECT set_config'));
      expect(setConfig).toBeDefined();
      expect(setConfig?.params[0]).toBe(tenantId);
      expect(setConfig?.params[0]).not.toBe(otherTenantId);
      expect(harness.insertedValues[0]!.tenant_id).toBe(tenantId);
      expect(harness.table.has(`${otherTenantId}:products`)).toBe(false);
      expect(harness.table.has(`${tenantId}:products`)).toBe(true);
    });
  });

  describe('8. Порядок сделки: BEGIN, установка арендатора, INSERT, COMMIT', () => {
    it('HTTP: запросы к базе идут ровно в этом порядке и клиент отпускается', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'products', name: 'Товары' });

      expect(res.status).toBe(201);
      expect(harness.connectCalls).toBe(1);
      expect(harness.sqlKinds()).toEqual(['BEGIN', 'SET_CONFIG', 'INSERT', 'COMMIT']);

      const setConfig = harness.executedQueries[1]!;
      expect(setConfig.sql).toContain("set_config('app.tenant_id', $1, true)");
      expect(setConfig.sql).toContain("set_config('app.user_id', $2, true)");
      expect(setConfig.params[0]).toBe(tenantId);
      expect(setConfig.params[1]).toBe(ownerUserId);

      const insert = harness.executedQueries[2]!;
      expect(insert.sql).toMatch(/^INSERT INTO "?entity_types"?/i);
      expect(insert.sql).toContain('RETURNING');
      for (const column of ['id', 'slug', 'name', 'is_system', 'created_at', 'updated_at']) {
        expect(insert.sql).toContain(column);
      }
      expect(harness.client.release).toHaveBeenCalledTimes(1);
    });

    it('служба: INSERT не выполняется вне BEGIN и до установки арендатора', async () => {
      const harness = createMockHarness();

      await runWithRequestContext(ownerContext, () =>
        harness.service.create({ slug: 'products', name: 'Товары' }),
      );

      const kinds = harness.sqlKinds();
      expect(kinds.indexOf('BEGIN')).toBe(0);
      expect(kinds.indexOf('SET_CONFIG')).toBe(1);
      expect(kinds.indexOf('INSERT')).toBe(2);
      expect(kinds.indexOf('COMMIT')).toBe(3);
      expect(kinds).not.toContain('ROLLBACK');
      expect(kinds.filter((k) => k === 'BEGIN')).toHaveLength(1);
      expect(kinds.filter((k) => k === 'COMMIT')).toHaveLength(1);
    });

    it('база вернула ноль строк на INSERT ... RETURNING — ошибка и откат, а не 201 с выдуманной записью', async () => {
      const serviceHarness = createMockHarness([], { insertReturnsNoRows: true });
      let settled: { kind: 'resolved'; value: unknown } | { kind: 'rejected'; error: unknown } | undefined;
      try {
        const value = await runWithRequestContext(ownerContext, () =>
          serviceHarness.service.create({ slug: 'products', name: 'Товары' }),
        );
        settled = { kind: 'resolved', value };
      } catch (error) {
        settled = { kind: 'rejected', error };
      }
      expect(settled?.kind).toBe('rejected');
      expect((settled as { error: unknown }).error).toBeInstanceOf(Error);
      expect(serviceHarness.sqlKinds()).toEqual(['BEGIN', 'SET_CONFIG', 'INSERT', 'ROLLBACK']);
      expect(serviceHarness.client.release).toHaveBeenCalledTimes(1);
      expect(serviceHarness.table.size).toBe(0);

      const httpHarness = createMockHarness([], { insertReturnsNoRows: true });
      const baseUrl = await startTestServer({ entityTypesService: httpHarness.service });

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'products', name: 'Товары' });

      expect(res.status).not.toBe(201);
      expect(res.status).toBeGreaterThanOrEqual(500);
      const rawBody = await res.text();
      const json = JSON.parse(rawBody) as Record<string, unknown>;
      expect(json).not.toHaveProperty('data');
      expect(rawBody).not.toContain('created_at');
      expect(rawBody).not.toContain('updated_at');
      expect(rawBody).not.toContain('products');
      const isoTimestamps = rawBody.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/g) ?? [];
      expect(isoTimestamps).toHaveLength(0);

      expect(httpHarness.sqlKinds()).toEqual(['BEGIN', 'SET_CONFIG', 'INSERT', 'ROLLBACK']);
      expect(httpHarness.sqlKinds()).not.toContain('COMMIT');
      expect(httpHarness.client.release).toHaveBeenCalledTimes(1);
      expect(httpHarness.table.size).toBe(0);
    });
  });

  describe('9. Служба не поднята', () => {
    it('POST /entity-types без службы даёт 503 entity_types_unavailable', async () => {
      const baseUrl = await startTestServer();

      const res = await postEntityType(baseUrl, 'owner-token', { slug: 'products', name: 'Товары' });

      expect(res.status).toBe(503);
      const json = (await res.json()) as { status: string };
      expect(json.status).toBe('entity_types_unavailable');
    });

    it('POST без Content-Type application/json — 415, база не трогается', async () => {
      const harness = createMockHarness();
      const baseUrl = await startTestServer({ entityTypesService: harness.service });

      const res = await fetch(`${baseUrl}/entity-types`, {
        method: 'POST',
        headers: { Authorization: 'Bearer owner-token', 'Content-Type': 'text/plain', Accept: 'application/json' },
        body: 'slug=products',
      });

      expect(res.status).toBe(415);
      expect(harness.connectCalls).toBe(0);
    });
  });
});
