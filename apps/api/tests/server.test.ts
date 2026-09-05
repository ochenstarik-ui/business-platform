import { once } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';

import { InvalidCredentialsError } from '../src/password-auth.js';
import { createApiServer } from '../src/server.js';

const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

async function request(
  path: string,
  ready: boolean,
  init?: RequestInit,
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'],
  loginService?: Parameters<typeof createApiServer>[0]['loginService'],
  contactsService?: Parameters<typeof createApiServer>[0]['contactsService'],
  companiesService?: Parameters<typeof createApiServer>[0]['companiesService'],
  dashboardService?: Parameters<typeof createApiServer>[0]['dashboardService'],
  ordersService?: Parameters<typeof createApiServer>[0]['ordersService'],
  historyService?: Parameters<typeof createApiServer>[0]['historyService'],
): Promise<Response> {
  const server = createApiServer({
    readinessCheck: async () => ({ postgres: ready, redis: ready }),
    ...(sessionService === undefined ? {} : { sessionService }),
    ...(loginService === undefined ? {} : { loginService }),
    ...(contactsService === undefined ? {} : { contactsService }),
    ...(companiesService === undefined ? {} : { companiesService }),
    ...(dashboardService === undefined ? {} : { dashboardService }),
    ...(ordersService === undefined ? {} : { ordersService }),
    ...(historyService === undefined ? {} : { historyService }),
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return fetch(`http://127.0.0.1:${address.port}${path}`, init);
}

describe('health endpoints', () => {
  it('reports process liveness independently of dependencies', async () => {
    const response = await request('/health', false);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: 'ok' });
  });

  it('reports unavailable dependencies as not ready', async () => {
    expect((await request('/ready', false)).status).toBe(503);
  });

  it('reports readiness only when postgres and redis are ready', async () => {
    expect((await request('/ready', true)).status).toBe(200);
  });

  it('reflects only a valid ULID or UUID request id', async () => {
    const valid = '01J00000000000000000000000';
    expect(
      (await request('/health', true, { headers: { 'x-request-id': valid } })).headers.get(
        'x-request-id',
      ),
    ).toBe(valid);

    const generated = (
      await request('/health', true, { headers: { 'x-request-id': 'not-valid' } })
    ).headers.get('x-request-id');
    expect(generated).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('rejects a protected request without invoking session verification', async () => {
    const authenticate = vi.fn();
    const response = await request('/context', true, undefined, {
      authenticate,
      refresh: vi.fn(),
      revoke: vi.fn(),
    });
    expect(response.status).toBe(401);
    expect(authenticate).not.toHaveBeenCalled();
  });

  it('returns the same not-found response for a missing permission and a missing route', async () => {
    const authenticate = vi.fn(async () => ({
      sessionId: '01J00000000000000000000002',
      context: {
        tenantId: assertUlid('01J00000000000000000000000'),
        userId: assertUlid('01J00000000000000000000001'),
        roles: [],
        permissions: [],
        locale: 'en-US',
        requestId: '01J00000000000000000000003',
      },
    }));
    const sessions = { authenticate, refresh: vi.fn(), revoke: vi.fn() };
    const init = { headers: { authorization: 'Bearer valid-for-test' } };

    const denied = await request('/context', true, init, sessions);
    const missing = await request('/does-not-exist', true, init, sessions);

    expect(denied.status).toBe(404);
    expect(missing.status).toBe(404);
    await expect(denied.json()).resolves.toEqual({ status: 'not_found' });
    await expect(missing.json()).resolves.toEqual({ status: 'not_found' });
  });

  it('returns request context when the actor has the required permission', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('context:read')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const response = await request(
      '/context',
      true,
      { headers: { authorization: 'Bearer valid-for-test' } },
      {
        authenticate: vi.fn(async () => ({
          sessionId: '01J00000000000000000000002',
          context,
        })),
        refresh: vi.fn(),
        revoke: vi.fn(),
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(context);
  });

  it('serves the Admin SPA login contract without exposing invalid-account details', async () => {
    const login = vi
      .fn()
      .mockResolvedValueOnce({
        user: {
          id: '01J00000000000000000000001',
          email: 'owner@example.test',
          name: 'owner',
          role: 'owner',
          tenantId: '01J00000000000000000000000',
          permissions: ['context:read'],
        },
        tokens: {
          accessToken: 'access',
          refreshToken: 'refresh',
          accessExpiresAt: new Date('2026-09-05T12:15:00.000Z'),
          refreshExpiresAt: new Date('2026-10-05T12:00:00.000Z'),
        },
      })
      .mockRejectedValue(new InvalidCredentialsError());
    const loginService = { login };
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.test', password: 'secret' }),
    };

    const accepted = await request('/sessions/login', true, init, undefined, loginService);
    expect(accepted.status).toBe(200);
    await expect(accepted.json()).resolves.toMatchObject({
      user: { email: 'owner@example.test' },
      access_token: 'access',
      refresh_token: 'refresh',
    });

    const rejected = await request('/sessions', true, init, undefined, loginService);
    expect(rejected.status).toBe(401);
    await expect(rejected.json()).resolves.toEqual({ status: 'invalid_credentials' });
  });

  it('serves cursor-paged contacts in the OpenAPI envelope and rejects unsafe sort fields', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('contacts:read')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const sessions = {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context,
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
    const contact = {
      id: assertUlid('01J00000000000000000000004'),
      company_id: null,
      first_name: 'Ada',
      last_name: 'Lovelace',
      email: 'ada@example.test',
      phone: null,
      custom_fields: {},
      created_at: '2026-09-05T12:00:00.000Z',
      updated_at: '2026-09-05T12:00:00.000Z',
    };
    const list = vi.fn(async () => ({
      items: [contact],
      nextCursor: null,
      hasMore: false,
    }));
    const contacts = {
      list,
      listForCompany: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    const init = { headers: { authorization: 'Bearer valid-for-test' } };

    const response = await request(
      '/contacts?sort=last_name&direction=desc&per_page=10',
      true,
      init,
      sessions,
      undefined,
      contacts,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: [contact],
      meta: { next_cursor: null, has_more: false },
    });
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 10, sort: { field: 'last_name', direction: 'desc' } }),
    );

    const rejected = await request(
      '/contacts?sort=tenant_id',
      true,
      init,
      sessions,
      undefined,
      contacts,
    );
    expect(rejected.status).toBe(422);
    await expect(rejected.json()).resolves.toMatchObject({
      errors: [{ code: 'VALIDATION_ERROR', details: { reason: 'field_not_allowed' } }],
    });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('serves cursor-paged companies and the company contact subresource', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('contacts:read')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const sessions = {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context,
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
    const companyId = assertUlid('01J00000000000000000000004');
    const company = {
      id: companyId,
      name: 'Krona',
      tax_number: null,
      custom_fields: {},
      created_at: '2026-09-05T12:00:00.000Z',
      updated_at: '2026-09-05T12:00:00.000Z',
    };
    const companies = {
      list: vi.fn(async () => ({ items: [company], nextCursor: null, hasMore: false })),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    const listForCompany = vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false }));
    const contacts = {
      list: vi.fn(),
      listForCompany,
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    const init = { headers: { authorization: 'Bearer valid-for-test' } };

    const companyResponse = await request(
      '/companies?sort=name&per_page=10',
      true,
      init,
      sessions,
      undefined,
      undefined,
      companies,
    );
    expect(companyResponse.status).toBe(200);
    await expect(companyResponse.json()).resolves.toMatchObject({ data: [company] });

    const contactsResponse = await request(
      `/companies/${companyId}/contacts?limit=10`,
      true,
      init,
      sessions,
      undefined,
      contacts,
      companies,
    );
    expect(contactsResponse.status).toBe(200);
    expect(listForCompany).toHaveBeenCalledWith(companyId, expect.objectContaining({ limit: 10 }));
  });

  it('serves the dashboard with independently cursor-paged collections', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('orders:read'), permission('contacts:read')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const sessions = {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context,
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
    const get = vi.fn(async () => ({
      period: {
        key: 'today' as const,
        time_zone: 'UTC',
        starts_at: '2026-09-06T00:00:00.000Z',
        ends_at: '2026-09-06T12:00:00.000Z',
        previous_starts_at: '2026-09-05T00:00:00.000Z',
        previous_ends_at: '2026-09-05T12:00:00.000Z',
        bucket_seconds: 3600,
      },
      metrics: {
        revenue: {
          current: { amount_minor: '100', currency_code: 'RUB' },
          previous: { amount_minor: '50', currency_code: 'RUB' },
        },
        orders: { current: 1, previous: 1 },
        average_order: {
          current: { amount_minor: '100', currency_code: 'RUB' },
          previous: { amount_minor: '50', currency_code: 'RUB' },
        },
        new_customers: { current: 1, previous: 0 },
      },
      series: [],
      branches: { items: [], nextCursor: null, hasMore: false },
      recent_orders: { items: [], nextCursor: null, hasMore: false },
    }));

    const response = await request(
      '/dashboard?period=today&branch_limit=5&recent_limit=6',
      true,
      { headers: { authorization: 'Bearer valid-for-test' } },
      sessions,
      undefined,
      undefined,
      undefined,
      { get },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: {
        metrics: { revenue: { current: { amount_minor: '100' } } },
        branches: { data: [], meta: { next_cursor: null, has_more: false } },
        recent_orders: { data: [], meta: { next_cursor: null, has_more: false } },
      },
      meta: { request_id: expect.any(String) },
    });
    expect(get).toHaveBeenCalledWith(
      expect.objectContaining({ period: 'today', branchLimit: 5, recentLimit: 6 }),
    );
  });

  it('routes order confirmation with an optional empty request body', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('orders:write')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const sessions = {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context,
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
    const orderId = assertUlid('01J00000000000000000000010');
    const confirmed = { id: orderId, status: 'confirmed', version: 2 };
    const transition = vi.fn(async () => confirmed);

    const response = await request(
      `/orders/${orderId}/confirm`,
      true,
      { method: 'POST', headers: { authorization: 'Bearer valid-for-test' } },
      sessions,
      undefined,
      undefined,
      undefined,
      undefined,
      { list: vi.fn(), get: vi.fn(), create: vi.fn(), transition },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: confirmed });
    expect(transition).toHaveBeenCalledWith(orderId, { event: 'confirm' });
  });

  it('serves contact and company history through the same cursor-paged service', async () => {
    const context = {
      tenantId: assertUlid('01J00000000000000000000000'),
      userId: assertUlid('01J00000000000000000000001'),
      roles: [],
      permissions: [permission('contacts:read')],
      locale: 'en-US',
      requestId: '01J00000000000000000000003',
    };
    const sessions = {
      authenticate: vi.fn(async () => ({
        sessionId: '01J00000000000000000000002',
        context,
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };
    const entityId = assertUlid('01J00000000000000000000004');
    const entry = {
      field: 'name',
      actorId: context.userId,
      occurredAt: new Date('2026-09-06T10:00:00.000Z'),
      eventId: assertUlid('01J00000000000000000000005'),
      from: { kind: 'absent' as const },
      to: { kind: 'value' as const, value: 'Krona' },
      collapsedCount: 1,
    };
    const list = vi.fn(async () => ({ items: [entry], nextCursor: null, hasMore: false }));
    const history = { list };
    const init = { headers: { authorization: 'Bearer valid-for-test' } };

    const contactResponse = await request(
      `/contacts/${entityId}/history?per_page=25`,
      true,
      init,
      sessions,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      history,
    );
    expect(contactResponse.status).toBe(200);
    await expect(contactResponse.json()).resolves.toMatchObject({
      data: [{ field: 'name', occurredAt: '2026-09-06T10:00:00.000Z' }],
      meta: { next_cursor: null, has_more: false },
    });
    expect(list).toHaveBeenNthCalledWith(1, 'contact', entityId, { limit: 25 });

    const companyResponse = await request(
      `/companies/${entityId}/history?limit=10`,
      true,
      init,
      sessions,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      history,
    );
    expect(companyResponse.status).toBe(200);
    expect(list).toHaveBeenNthCalledWith(2, 'company', entityId, { limit: 10 });
  });
});
