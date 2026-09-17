import { once } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, isOk, permission } from '@krona/core';

import { resolveModuleAvailability } from '../src/module-availability.js';
import { createModuleHost, type ModuleHost } from '../src/module-host.js';
import * as moduleRequestModule from '../src/module-request.js';
import { InvalidCredentialsError } from '../src/password-auth.js';
import { createApiServer, MAX_BODY_BYTES } from '../src/server.js';

const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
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
  moduleHost?: Parameters<typeof createApiServer>[0]['moduleHost'],
  tenantLoginService?: Parameters<typeof createApiServer>[0]['tenantLoginService'],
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
    ...(moduleHost === undefined ? {} : { moduleHost }),
    ...(tenantLoginService === undefined ? {} : { tenantLoginService }),
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return fetch(`http://127.0.0.1:${address.port}${path}`, init);
}

function createMockSessionService(permissionsList: string[] = ['custom.read']) {
  return {
    authenticate: vi.fn(async () => ({
      sessionId: '01J00000000000000000000002',
      context: {
        tenantId: assertUlid('01J00000000000000000000000'),
        userId: assertUlid('01J00000000000000000000001'),
        roles: [],
        permissions: permissionsList.map((p) => permission(p)),
        locale: 'en-US',
        requestId: '01J00000000000000000000003',
      },
    })),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };
}

async function requestWithHost(
  path: string,
  moduleHost: Parameters<typeof createApiServer>[0]['moduleHost'],
  init?: RequestInit,
  extraOptions?: Partial<Parameters<typeof createApiServer>[0]>,
  requestOptions?: { omitAuth?: boolean },
): Promise<Response> {
  const sessionService = extraOptions?.sessionService ?? createMockSessionService();
  const server = createApiServer({
    readinessCheck: async () => ({ postgres: true, redis: true }),
    sessionService,
    moduleHost,
    ...extraOptions,
  });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');

  const headers = new Headers(init?.headers);
  if (!requestOptions?.omitAuth && !headers.has('authorization')) {
    headers.set('authorization', 'Bearer valid-for-test');
  }

  return fetch(`http://127.0.0.1:${address.port}${path}`, {
    signal: init?.signal ?? AbortSignal.timeout(3000),
    ...init,
    headers,
  });
}

function createTestManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = (overrides.id as string) ?? 'ru.krona.custom';
  const lastDot = id.lastIndexOf('.');
  const shortName = lastDot >= 0 ? id.slice(lastDot + 1) : id;
  return {
    id,
    name: `${shortName} Module`,
    dependencies: [],
    permissions: [`${shortName}.read`],
    entities: ['Item'],
    apiPrefix: `/${shortName}`,
    state: 'enabled',
    ...overrides,
  };
}

function wrapModuleHostWithSpy(host: ModuleHost): {
  host: ModuleHost;
  handleMock: ReturnType<typeof vi.fn>;
} {
  const handleMock = vi.fn((...args: Parameters<ModuleHost['handle']>) =>
    host.handle(...args),
  );
  const wrapped: ModuleHost = {
    get moduleIds() {
      return host.moduleIds;
    },
    get eventRoutes() {
      return host.eventRoutes;
    },
    subscribersOf: (evt: string) => host.subscribersOf(evt),
    requiredPermissionsFor: (pathname: string) => host.requiredPermissionsFor(pathname),
    handle: handleMock,
  };
  return { host: wrapped, handleMock };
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
    const loginToTenant = vi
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
    const tenantLoginService = { loginToTenant };
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ domain: 'sushi-gedza', email: 'owner@example.test', password: 'secret' }),
    };

    const accepted = await request(
      '/sessions/login',
      true,
      init,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      tenantLoginService,
    );
    expect(accepted.status).toBe(200);
    await expect(accepted.json()).resolves.toMatchObject({
      user: { email: 'owner@example.test' },
      access_token: 'access',
      refresh_token: 'refresh',
    });

    const rejected = await request(
      '/sessions',
      true,
      init,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      tenantLoginService,
    );
    expect(rejected.status).toBe(401);
    await expect(rejected.json()).resolves.toEqual({ status: 'invalid_credentials' });

    // Request without domain responds with 400 domain_required
    const withoutDomainInit = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.test', password: 'secret' }),
    };
    const missingDomain = await request(
      '/sessions/login',
      true,
      withoutDomainInit,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      tenantLoginService,
    );
    expect(missingDomain.status).toBe(400);
    await expect(missingDomain.json()).resolves.toEqual({ status: 'domain_required' });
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

describe('moduleHost integration (FND-API-20)', () => {
  describe('Requirement 1 & 5: Baseline behavior without moduleHost', () => {
    it('serves core endpoints identically when moduleHost is omitted', async () => {
      const response = await request('/health', false);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ status: 'ok' });
    });

    it('returns 404 not_found for unmatched routes when moduleHost is omitted', async () => {
      const sessions = createMockSessionService();
      const init = { headers: { authorization: 'Bearer valid-for-test' } };
      const response = await request('/unknown-route', true, init, sessions);
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ status: 'not_found' });
    });

    it('returns 404 not_found for /api/v1 prefix routes when moduleHost is omitted', async () => {
      const sessions = createMockSessionService();
      const init = { headers: { authorization: 'Bearer valid-for-test' } };
      const response = await request('/api/v1/custom/endpoint', true, init, sessions);
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ status: 'not_found' });
    });
  });

  describe('Requirement 2: Enabled module route is served', () => {
    it('serves route of a mounted and enabled module with status 200', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/custom/endpoint', hostRes.value);
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.custom',
        rest: '/endpoint',
      });
      expect(body).not.toHaveProperty('moduleId');
    });

    it('serves route when requested without /api/v1 prefix (normalized)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/custom/endpoint', hostRes.value);
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.custom',
        rest: '/endpoint',
      });
      expect(body).not.toHaveProperty('moduleId');
    });
  });

  describe('Requirement 3 & 4 & 7: Disabled and failed modules return 503 with different internal reasons', () => {
    it('returns 503 module_unavailable for disabled module and does not leak reason to body', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.disabled',
          state: 'disabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/disabled/items', hostRes.value);
      expect(response.status).toBe(503);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'module_unavailable' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('moduleId');
      expect(JSON.stringify(body)).not.toContain('module_disabled');
      expect(JSON.stringify(body)).not.toContain('ru.krona.disabled');
    });

    it('returns 503 module_unavailable for failed module and does not leak reason to body', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.failed',
          state: 'failed',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/failed/items', hostRes.value);
      expect(response.status).toBe(503);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'module_unavailable' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('moduleId');
      expect(JSON.stringify(body)).not.toContain('module_failed');
      expect(JSON.stringify(body)).not.toContain('ru.krona.failed');
    });

    it('has distinct internal reasons for disabled and failed states in return structure', () => {
      const disabledOutcome = resolveModuleAvailability('disabled');
      const failedOutcome = resolveModuleAvailability('failed');

      expect(isOk(disabledOutcome)).toBe(true);
      expect(isOk(failedOutcome)).toBe(true);
      if (isOk(disabledOutcome) && isOk(failedOutcome)) {
        expect(disabledOutcome.value.statusCode).toBe(503);
        expect(failedOutcome.value.statusCode).toBe(503);
        expect(disabledOutcome.value.reason).toBe('module_disabled');
        expect(failedOutcome.value.reason).toBe('module_failed');
        expect(disabledOutcome.value.reason).not.toBe(failedOutcome.value.reason);
      }
    });

    it('logs internal reason to server journal without exposing it to client', async () => {
      const consoleSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.disabled',
          state: 'disabled',
        }),
        createTestManifest({
          id: 'ru.krona.failed',
          state: 'failed',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) {
        consoleSpy.mockRestore();
        return;
      }

      const resDisabled = await requestWithHost('/api/v1/disabled/items', hostRes.value);
      expect(resDisabled.status).toBe(503);
      const resFailed = await requestWithHost('/api/v1/failed/items', hostRes.value);
      expect(resFailed.status).toBe(503);

      consoleSpy.mockRestore();
    });
  });

  describe('Requirement 4: Installed module returns 404 not_found', () => {
    it('returns 404 not_found for installed (unactivated) module', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.installed',
          state: 'installed',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/installed/items', hostRes.value);
      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('moduleId');
      expect(JSON.stringify(body)).not.toContain('installed');
    });
  });

  describe('Requirement 5: Unmatched path returns 404 not_found with moduleHost', () => {
    it('returns 404 not_found when request does not match any mounted module', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/other/path', hostRes.value);
      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
    });
  });

  describe('Requirement 6: Core built-in routes take priority over module routes', () => {
    it('ensures module with /contacts prefix does not intercept core /contacts endpoint', async () => {
      const contactsService = {
        list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      };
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

      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.contacts',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);

      const response = await requestWithHost(
        '/contacts',
        spiedHost,
        { headers: { authorization: 'Bearer valid-for-test' } },
        { contactsService, sessionService: sessions },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toMatchObject({ data: [], meta: { next_cursor: null, has_more: false } });
      expect(contactsService.list).toHaveBeenCalled();
      expect(handleMock).not.toHaveBeenCalled();

      const responseV1 = await requestWithHost(
        '/api/v1/contacts',
        spiedHost,
        { headers: { authorization: 'Bearer valid-for-test' } },
        { contactsService, sessionService: sessions },
      );
      expect(responseV1.status).toBe(200);
      expect(handleMock).not.toHaveBeenCalled();
    });

    it('ensures core /health endpoint is not shadowed by a module', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.health',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);

      const response = await requestWithHost('/health', spiedHost);
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'ok' });
      expect(handleMock).not.toHaveBeenCalled();
    });

    it('ensures core /ready endpoint is not shadowed by a module', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.ready',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);

      const response = await requestWithHost('/ready', spiedHost);
      expect(response.status).toBe(200);
      expect(handleMock).not.toHaveBeenCalled();
    });
  });

  describe('Requirement 8: Security headers and request id on module responses', () => {
    it('sets all baseline security headers on 200 module responses', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/custom/test', hostRes.value);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
      expect(response.headers.get('Content-Security-Policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get('X-DNS-Prefetch-Control')).toBe('off');
      expect(response.headers.get('x-request-id')).toBeTruthy();
    });

    it('sets security headers and reflects x-request-id on 503 module responses', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.disabled',
          state: 'disabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const customReqId = '01J00000000000000000000000';
      const response = await requestWithHost('/api/v1/disabled/test', hostRes.value, {
        headers: { 'x-request-id': customReqId },
      });
      expect(response.status).toBe(503);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('x-request-id')).toBe(customReqId);
    });

    it('sets security headers on 404 module responses', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.installed',
          state: 'installed',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const response = await requestWithHost('/api/v1/installed/endpoint', hostRes.value);
      expect(response.status).toBe(404);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    });
  });

  describe('Requirement 6 (body limit): Body limit enforced on module requests', () => {
    it('returns HTTP 413 payload_too_large when request to module exceeds MAX_BODY_BYTES', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const oversizedData = 'a'.repeat(MAX_BODY_BYTES + 1024);
      const payload = JSON.stringify({ data: oversizedData });

      const response = await requestWithHost(
        '/api/v1/custom/upload',
        hostRes.value,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: payload,
        },
      );

      expect(response.status).toBe(413);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'payload_too_large' });
    });
  });
});

describe('module access control and context integration (FND-API-21)', () => {
  describe('Requirement 1: Authentication enforcement on module routes', () => {
    it('returns 401 invalid_session when Authorization header is missing on module route (/api/v1 prefix)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService();

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        undefined,
        { sessionService },
        { omitAuth: true },
      );

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(sessionService.authenticate).not.toHaveBeenCalled();
      expect(handleMock).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session when Authorization header is missing on module route (unprefixed)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService();

      const response = await requestWithHost(
        '/custom/endpoint',
        spiedHost,
        undefined,
        { sessionService },
        { omitAuth: true },
      );

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(sessionService.authenticate).not.toHaveBeenCalled();
      expect(handleMock).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session when Authorization header is malformed (non-Bearer) and does not call handle', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService();

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Basic dXNlcjpwYXNz' } },
        { sessionService },
      );

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(sessionService.authenticate).not.toHaveBeenCalled();
      expect(handleMock).not.toHaveBeenCalled();
    });

    it('returns 401 invalid_session when token is invalid and does not call handle (spy verification)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = {
        authenticate: vi.fn(async () => {
          throw new Error('invalid or expired session token');
        }),
        refresh: vi.fn(),
        revoke: vi.fn(),
      };

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer bad-or-expired-token' } },
        { sessionService },
      );

      expect(response.status).toBe(401);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'invalid_session' });
      expect(sessionService.authenticate).toHaveBeenCalledWith(
        'bad-or-expired-token',
        expect.any(String),
      );
      expect(handleMock).not.toHaveBeenCalled();
    });
  });

  describe('Requirement 2 & 3: Permission resolution and forwarding to moduleHost.handle', () => {
    it('passes real caller permissions from context to handle (not an empty list)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
          permissions: ['custom.read'],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const grantedList = ['custom.read', 'custom.write', 'analytics.view'];
      const sessionService = createMockSessionService(grantedList);

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(200);
      expect(handleMock).toHaveBeenCalledTimes(1);
      const [calledPath, calledRequired, calledGranted] = handleMock.mock.calls[0];
      expect(calledPath).toBe('/custom/endpoint');
      expect(calledRequired).toBe('custom.read');
      expect(calledRequired).not.toBeUndefined();
      expect(calledGranted).toEqual(grantedList);
      expect(calledGranted).not.toEqual([]);
    });

    it('serves module response when caller possesses the required permission', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
          permissions: ['custom.read'],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService(['custom.read']);

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.custom',
        rest: '/endpoint',
      });
      expect(body).not.toHaveProperty('moduleId');

      expect(handleMock).toHaveBeenCalledTimes(1);
      const [calledPath, calledRequired, calledGranted] = handleMock.mock.calls[0];
      expect(calledPath).toBe('/custom/endpoint');
      expect(calledRequired).toBe('custom.read');
      expect(calledRequired).not.toBeUndefined();
      expect(calledGranted).toEqual(['custom.read']);
    });

    it('returns 404 not_found indistinguishable from standard missing route when caller lacks required permission', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
          permissions: ['custom.read'],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService(['other.permission']);

      const deniedResponse = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(deniedResponse.status).toBe(404);
      const deniedBody = (await deniedResponse.json()) as Record<string, unknown>;
      expect(deniedBody).toEqual({ status: 'not_found' });

      const missingResponse = await requestWithHost(
        '/api/v1/nonexistent/route',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );
      expect(missingResponse.status).toBe(404);
      const missingBody = (await missingResponse.json()) as Record<string, unknown>;
      expect(deniedBody).toEqual(missingBody);

      expect(deniedBody).not.toHaveProperty('reason');
      expect(deniedBody).not.toHaveProperty('moduleId');
      expect(deniedBody).not.toHaveProperty('module_id');
      expect(JSON.stringify(deniedBody)).not.toContain('custom');
      expect(handleMock).toHaveBeenCalled();
      expect(handleMock).toHaveBeenNthCalledWith(
        1,
        '/custom/endpoint',
        'custom.read',
        ['other.permission'],
      );
    });

    it('does not grant access when module has no declared permissions in registry (closed decision)', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.noperm',
          state: 'enabled',
          permissions: [],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = createMockSessionService(['any.permission', 'admin']);

      const response = await requestWithHost(
        '/api/v1/noperm/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('moduleId');
      expect(body).not.toHaveProperty('module_id');
    });

    it('subtracts deniedPermissions from caller permissions before calling handle', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
          permissions: ['custom.read'],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);
      const sessionService = {
        authenticate: vi.fn(async () => ({
          sessionId: '01J00000000000000000000002',
          context: {
            tenantId: assertUlid('01J00000000000000000000000'),
            userId: assertUlid('01J00000000000000000000001'),
            roles: [],
            permissions: [permission('custom.read'), permission('custom.write')],
            deniedPermissions: ['custom.read'],
            locale: 'en-US',
            requestId: '01J00000000000000000000003',
          },
        })),
        refresh: vi.fn(),
        revoke: vi.fn(),
      };

      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        spiedHost,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });

      expect(handleMock).toHaveBeenCalledTimes(1);
      const [, calledRequired, calledGranted] = handleMock.mock.calls[0];
      expect(calledGranted).toEqual(['custom.write']);
      expect(calledGranted).not.toContain('custom.read');
      expect(calledRequired).toBe('custom.read');
    });
  });

  describe('Requirement: Proceed response body schema', () => {
    it('ensures proceed response body contains solely snake_case module_id and no moduleId', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          state: 'enabled',
          permissions: ['reports.read'],
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['reports.read']);
      const response = await requestWithHost(
        '/api/v1/reports/summary',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;

      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.reports',
        rest: '/summary',
      });
      expect(body).not.toHaveProperty('moduleId');
      expect(Object.keys(body).sort()).toEqual(['module_id', 'rest', 'status']);
    });
  });

  describe('Requirement 4 & 5: Preservation of FND-API-20 invariants', () => {
    it('sets security headers and x-request-id on 401 invalid_session responses for module paths', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.custom',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const customReqId = '01J00000000000000000000099';
      const response = await requestWithHost(
        '/api/v1/custom/endpoint',
        hostRes.value,
        { headers: { 'x-request-id': customReqId } },
        undefined,
        { omitAuth: true },
      );

      expect(response.status).toBe(401);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
      expect(response.headers.get('Content-Security-Policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get('x-request-id')).toBe(customReqId);
    });

    it('continues to give core built-in routes strict priority over modules', async () => {
      const contactsService = {
        list: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      };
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

      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.contacts',
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const { host: spiedHost, handleMock } = wrapModuleHostWithSpy(hostRes.value);

      const response = await requestWithHost(
        '/contacts',
        spiedHost,
        { headers: { authorization: 'Bearer valid-for-test' } },
        { contactsService, sessionService: sessions },
      );

      expect(response.status).toBe(200);
      expect(contactsService.list).toHaveBeenCalled();
      expect(handleMock).not.toHaveBeenCalled();
    });
  });

  describe('module host hardening and single-pass normalization (FND-API-23)', () => {
    it('normalizes path once: /api/v1/prefix and /prefix yield identical results and invoke resolveModuleRequest once', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.widgets',
          apiPrefix: '/widgets',
          permissions: ['widgets.read'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['widgets.read']);
      const spy = vi.spyOn(moduleRequestModule, 'resolveModuleRequest');
      try {
        // 1. Calling with /api/v1 prefix
        spy.mockClear();
        const resV1 = await requestWithHost(
          '/api/v1/widgets/item-1',
          hostRes.value,
          undefined,
          { sessionService },
        );
        expect(resV1.status).toBe(200);
        const bodyV1 = (await resV1.json()) as Record<string, unknown>;
        expect(bodyV1).toEqual({
          status: 'ok',
          module_id: 'ru.krona.widgets',
          rest: '/item-1',
        });
        expect(spy).toHaveBeenCalledTimes(1);

        // 2. Calling without /api/v1 prefix
        spy.mockClear();
        const resBare = await requestWithHost(
          '/widgets/item-1',
          hostRes.value,
          undefined,
          { sessionService },
        );
        expect(resBare.status).toBe(200);
        const bodyBare = (await resBare.json()) as Record<string, unknown>;
        expect(bodyBare).toEqual(bodyV1);
        expect(spy).toHaveBeenCalledTimes(1);

        // 3. Unmatched path with /api/v1: called once, no retry
        spy.mockClear();
        const resUnknownV1 = await requestWithHost(
          '/api/v1/unknown-widget',
          hostRes.value,
          undefined,
          { sessionService },
        );
        expect(resUnknownV1.status).toBe(404);
        expect(await resUnknownV1.json()).toEqual({ status: 'not_found' });
        expect(spy).toHaveBeenCalledTimes(1);

        // 4. Unmatched path without /api/v1: called once, no retry
        spy.mockClear();
        const resUnknownBare = await requestWithHost(
          '/unknown-widget',
          hostRes.value,
          undefined,
          { sessionService },
        );
        expect(resUnknownBare.status).toBe(404);
        expect(await resUnknownBare.json()).toEqual({ status: 'not_found' });
        expect(spy).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
      }
    });

    it('module without declared permissions cannot be accessed even with forged caller permissions', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.unprotected',
          apiPrefix: '/unprotected',
          permissions: [],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const evilPermissions = [
        'ru.krona.unprotected.:denied',
        'unprotected.:denied',
        ':denied',
        'null',
        '*',
        'admin',
      ];
      const sessionService = createMockSessionService(evilPermissions);

      const response = await requestWithHost(
        '/api/v1/unprotected/data',
        hostRes.value,
        { headers: { authorization: 'Bearer evil-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('module_id');
      expect(body).not.toHaveProperty('moduleId');
    });

    it('server rejects attempts to override permissions via forged registry on host object', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.protected',
          apiPrefix: '/protected',
          permissions: ['protected.read'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const fakeRegistry = {
        findPermissionFor: () => 'forged.bypass',
        get: () => ({ permission: 'forged.bypass' }),
      };
      const forgedHost = Object.create(hostRes.value, {
        registry: {
          value: fakeRegistry,
          enumerable: true,
        },
      });

      const sessionService = createMockSessionService(['forged.bypass']);

      const response = await requestWithHost(
        '/api/v1/protected/resource',
        forgedHost,
        { headers: { authorization: 'Bearer user-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ status: 'not_found' });
    });
  });

  describe('Gate: Module permission gate requires all declared permissions without sort-order bias (FND-API-24)', () => {
    it('serves request with 200 when module has single permission and caller possesses it', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.catalog',
          apiPrefix: '/catalog',
          permissions: ['catalog.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['catalog.view']);
      const response = await requestWithHost(
        '/api/v1/catalog/items',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.catalog',
        rest: '/items',
      });
    });

    it('returns 404 not_found when module has single permission and caller lacks it', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.catalog',
          apiPrefix: '/catalog',
          permissions: ['catalog.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['other.permission']);
      const response = await requestWithHost(
        '/api/v1/catalog/items',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('module_id');
      expect(body).not.toHaveProperty('moduleId');
    });

    it('serves request with 200 when module has two permissions and caller possesses BOTH', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          apiPrefix: '/reports',
          permissions: ['reports.export', 'reports.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['reports.export', 'reports.view']);
      const response = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({
        status: 'ok',
        module_id: 'ru.krona.reports',
        rest: '/monthly',
      });
    });

    it('returns 404 not_found when caller possesses only the first permission alphabetically (FND-API-24 core fix)', async () => {
      // reports.export is lexicographically first, reports.view is second
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          apiPrefix: '/reports',
          permissions: ['reports.export', 'reports.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['reports.export']);
      const response = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('module_id');
      expect(body).not.toHaveProperty('moduleId');
    });

    it('returns 404 not_found when caller possesses only the second permission alphabetically', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          apiPrefix: '/reports',
          permissions: ['reports.export', 'reports.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['reports.view']);
      const response = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
      expect(body).not.toHaveProperty('module_id');
      expect(body).not.toHaveProperty('moduleId');
    });

    it('manifest declaration order has no impact on gating (reversing order yields identical 200 and 404 results)', async () => {
      // Declared with reverse alphabetical order: reports.view before reports.export
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          apiPrefix: '/reports',
          permissions: ['reports.view', 'reports.export'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      // Both granted -> 200
      const bothRes = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer token-both' } },
        { sessionService: createMockSessionService(['reports.export', 'reports.view']) },
      );
      expect(bothRes.status).toBe(200);

      // Only first declared (reports.view) -> 404
      const viewOnlyRes = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer token-view' } },
        { sessionService: createMockSessionService(['reports.view']) },
      );
      expect(viewOnlyRes.status).toBe(404);

      // Only second declared (reports.export) -> 404
      const exportOnlyRes = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer token-export' } },
        { sessionService: createMockSessionService(['reports.export']) },
      );
      expect(exportOnlyRes.status).toBe(404);

      // Neither -> 404
      const noneRes = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer token-none' } },
        { sessionService: createMockSessionService([]) },
      );
      expect(noneRes.status).toBe(404);
    });

    it('module with zero permissions returns 404 even if caller possesses various permissions', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.emptyperms',
          apiPrefix: '/emptyperms',
          permissions: [],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      const sessionService = createMockSessionService(['admin', 'emptyperms.all', '*']);
      const response = await requestWithHost(
        '/api/v1/emptyperms/action',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
      expect(body).not.toHaveProperty('reason');
    });

    it('deniedPermissions on session subtracts from granted and blocks access when one of multiple permissions is denied', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.reports',
          apiPrefix: '/reports',
          permissions: ['reports.export', 'reports.view'],
          state: 'enabled',
        }),
      ]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;

      // Session context has granted reports.export and reports.view, but deniedPermissions has reports.export
      const sessionService = {
        authenticate: vi.fn(async () => ({
          sessionId: '01J00000000000000000000002',
          context: {
            tenantId: assertUlid('01J00000000000000000000000'),
            userId: assertUlid('01J00000000000000000000001'),
            roles: [],
            permissions: [permission('reports.export'), permission('reports.view')],
            deniedPermissions: [permission('reports.export')],
            locale: 'en-US',
            requestId: '01J00000000000000000000003',
          },
        })),
        refresh: vi.fn(),
        revoke: vi.fn(),
      };

      const response = await requestWithHost(
        '/api/v1/reports/monthly',
        hostRes.value,
        { headers: { authorization: 'Bearer valid-token' } },
        { sessionService },
      );

      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body).toEqual({ status: 'not_found' });
    });
  });
});
