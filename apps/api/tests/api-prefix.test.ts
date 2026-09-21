import { once } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';

import { createApiServer, normalizeApiPath } from '../src/server.js';

describe('normalizeApiPath unit tests', () => {
  it('strips leading /api/v1 from pathnames', () => {
    expect(normalizeApiPath('/api/v1/contacts')).toBe('/contacts');
    expect(normalizeApiPath('/api/v1/orders/01J00000000000000000000010/confirm')).toBe(
      '/orders/01J00000000000000000000010/confirm',
    );
    expect(normalizeApiPath('/api/v1/health')).toBe('/health');
    expect(normalizeApiPath('/api/v1/ready')).toBe('/ready');
    expect(normalizeApiPath('/api/v1/sessions/refresh')).toBe('/sessions/refresh');
  });

  it('strips prefix exactly once (non-recursive)', () => {
    expect(normalizeApiPath('/api/v1/api/v1/x')).toBe('/api/v1/x');
    expect(normalizeApiPath('/api/v1/api/v1/contacts')).toBe('/api/v1/contacts');
    expect(normalizeApiPath('/api/v1/api/v1')).toBe('/api/v1');
  });

  it('normalizes empty remainder to /', () => {
    expect(normalizeApiPath('/api/v1')).toBe('/');
    expect(normalizeApiPath('/api/v1/')).toBe('/');
  });

  it('preserves paths that do not have the /api/v1 prefix', () => {
    expect(normalizeApiPath('/contacts')).toBe('/contacts');
    expect(normalizeApiPath('/orders/01J00000000000000000000010/confirm')).toBe(
      '/orders/01J00000000000000000000010/confirm',
    );
    expect(normalizeApiPath('/health')).toBe('/health');
    expect(normalizeApiPath('/ready')).toBe('/ready');
    expect(normalizeApiPath('/')).toBe('/');
  });

  it('does not strip when api or v1 is part of another segment or name', () => {
    expect(normalizeApiPath('/apiv1x')).toBe('/apiv1x');
    expect(normalizeApiPath('/apiv1')).toBe('/apiv1');
    expect(normalizeApiPath('/api/v1x')).toBe('/api/v1x');
    expect(normalizeApiPath('/api/v10')).toBe('/api/v10');
    expect(normalizeApiPath('/api/v10/contacts')).toBe('/api/v10/contacts');
    expect(normalizeApiPath('/api/v1-preview/contacts')).toBe('/api/v1-preview/contacts');
    expect(normalizeApiPath('/api/v2')).toBe('/api/v2');
    expect(normalizeApiPath('/api/v2/contacts')).toBe('/api/v2/contacts');
    expect(normalizeApiPath('/v1/contacts')).toBe('/v1/contacts');
    expect(normalizeApiPath('/api')).toBe('/api');
    expect(normalizeApiPath('/api/')).toBe('/api/');
    expect(normalizeApiPath('/prefix/api/v1/contacts')).toBe('/prefix/api/v1/contacts');
  });
});

describe('server /api/v1 integration', () => {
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

  it('serves both /contacts and /api/v1/contacts interchangeably', async () => {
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

    // 1. Root route works (backward compatibility)
    const rootRes = await request('/contacts?per_page=5', true, init, sessions, undefined, contacts);
    expect(rootRes.status).toBe(200);
    await expect(rootRes.json()).resolves.toMatchObject({
      data: [contact],
    });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }));

    // 2. Prefixed route works identically
    const prefixRes = await request('/api/v1/contacts?per_page=10', true, init, sessions, undefined, contacts);
    expect(prefixRes.status).toBe(200);
    await expect(prefixRes.json()).resolves.toMatchObject({
      data: [contact],
    });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  });

  it('routes /api/v1/orders/{id}/confirm to order confirmation', async () => {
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
      `/api/v1/orders/${orderId}/confirm`,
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

  it('serves health and ready endpoints via both root and /api/v1 paths', async () => {
    // Root
    const healthRoot = await request('/health', false);
    expect(healthRoot.status).toBe(200);
    await expect(healthRoot.json()).resolves.toEqual({ status: 'ok' });

    const readyRoot = await request('/ready', true);
    expect(readyRoot.status).toBe(200);

    // Prefixed
    const healthPrefixed = await request('/api/v1/health', false);
    expect(healthPrefixed.status).toBe(200);
    await expect(healthPrefixed.json()).resolves.toEqual({ status: 'ok' });

    const readyPrefixed = await request('/api/v1/ready', true);
    expect(readyPrefixed.status).toBe(200);
  });

  it('does not route double prefix /api/v1/api/v1/contacts to /contacts', async () => {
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
    const list = vi.fn();
    const contacts = {
      list,
      listForCompany: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };

    const res = await request(
      '/api/v1/api/v1/contacts',
      true,
      { headers: { authorization: 'Bearer valid-for-test' } },
      sessions,
      undefined,
      contacts,
    );
    expect(res.status).toBe(404);
    expect(list).not.toHaveBeenCalled();
  });

  it('does not strip prefix when api/v1 is part of another segment', async () => {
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
    const init = { headers: { authorization: 'Bearer valid-for-test' } };
    const list = vi.fn();
    const contacts = {
      list,
      listForCompany: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };

    const res1 = await request('/apiv1x', true, init, sessions);
    expect(res1.status).toBe(404);

    const res2 = await request('/api/v2/contacts', true, init, sessions, undefined, contacts);
    expect(res2.status).toBe(404);
    expect(list).not.toHaveBeenCalled();
  });
});
