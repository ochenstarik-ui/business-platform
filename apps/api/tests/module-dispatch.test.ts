import { once } from 'node:events';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';
import {
  createModuleDispatcher,
  dispatchToModule,
  type ModuleAddressResolver,
  type ModuleDispatchFetch,
  type ModuleDispatchLogger,
  type ModuleDispatchRequest,
} from '../src/module-dispatch.js';
import { createModuleHost } from '../src/module-host.js';
import { createApiServer } from '../src/server.js';

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
  );
});

function extractHeaders(init?: RequestInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (!init?.headers) return result;

  if (init.headers instanceof Headers) {
    init.headers.forEach((value, key) => {
      result[key.toLowerCase()] = value;
    });
  } else if (Array.isArray(init.headers)) {
    for (const [key, value] of init.headers) {
      result[key.toLowerCase()] = value;
    }
  } else {
    for (const [key, value] of Object.entries(init.headers)) {
      if (typeof value === 'string') {
        result[key.toLowerCase()] = value;
      }
    }
  }
  return result;
}

function createTestManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = (overrides.id as string) ?? 'ru.krona.staff';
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

function createMockSessionService(permissionsList: string[] = ['staff.read']) {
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

async function requestServer(
  server: Server,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('Expected TCP address');
  }

  const headers = new Headers(init?.headers);
  if (!headers.has('authorization')) {
    headers.set('authorization', 'Bearer valid-for-test');
  }

  return fetch(`http://127.0.0.1:${address.port}${path}`, {
    ...init,
    headers,
  });
}

describe('Module dispatch and request forwarding (FND-API-72)', () => {
  describe('Requirement 8: Dispatch to address from resolver with method and rest path', () => {
    it('queries resolver function for module service address and sends request with matching method and path', async () => {
      let dispatchedUrl = '';
      let dispatchedMethod = '';
      let dispatchedBody = '';

      const mockFetch: ModuleDispatchFetch = vi.fn(async (input, init) => {
        dispatchedUrl = String(input);
        dispatchedMethod = init?.method ?? 'GET';
        if (init?.body) {
          dispatchedBody = typeof init.body === 'string' ? init.body : String(init.body);
        }
        return new Response(JSON.stringify({ status: 'ok', item: 123 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });

      const resolver: ModuleAddressResolver = vi.fn(async (moduleId: string) => {
        if (moduleId === 'ru.krona.staff') {
          return 'http://10.1.2.3:8080';
        }
        return null;
      });

      const req: ModuleDispatchRequest = {
        moduleId: 'ru.krona.staff',
        method: 'POST',
        rest: '/employees/42',
        body: JSON.stringify({ name: 'Alice' }),
        tenantId: 'tenant-001',
        userId: 'user-001',
        requestId: 'req-001',
      };

      const response = await dispatchToModule(req, {
        resolver,
        fetch: mockFetch,
      });

      expect(resolver).toHaveBeenCalledWith('ru.krona.staff');
      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(dispatchedUrl).toBe('http://10.1.2.3:8080/employees/42');
      expect(dispatchedMethod).toBe('POST');
      expect(dispatchedBody).toBe(JSON.stringify({ name: 'Alice' }));
      expect(response.statusCode).toBe(200);
    });

    it('handles query parameters and search strings when building destination URL', async () => {
      let dispatchedUrl = '';

      const mockFetch: ModuleDispatchFetch = vi.fn(async (input) => {
        dispatchedUrl = String(input);
        return new Response('ok', { status: 200 });
      });

      const resolver: ModuleAddressResolver = () => 'http://module-host:3000';

      const req: ModuleDispatchRequest = {
        moduleId: 'ru.krona.billing',
        method: 'GET',
        rest: '/invoices',
        search: '?page=2&limit=50',
        tenantId: 'tenant-1',
        userId: 'user-1',
        requestId: 'req-1',
      };

      await dispatchToModule(req, {
        resolver,
        fetch: mockFetch,
      });

      expect(dispatchedUrl).toBe('http://module-host:3000/invoices?page=2&limit=50');
    });

    it('strictly rejects object-based address resolvers and yields 503 module_unavailable', async () => {
      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        return new Response('ok', { status: 200 });
      });

      const resolverObject1 = {
        resolveAddress: vi.fn(async () => 'http://service-1.local'),
      };
      const res1 = await dispatchToModule(
        {
          moduleId: 'mod1',
          method: 'GET',
          rest: '/ping',
          tenantId: 't1',
          userId: 'u1',
          requestId: 'r1',
        },
        { resolver: resolverObject1 as unknown as ModuleAddressResolver, fetch: mockFetch },
      );
      expect(resolverObject1.resolveAddress).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res1.statusCode).toBe(503);

      const resolverObject2 = {
        resolveModuleAddress: vi.fn(async () => 'http://service-2.local'),
      };
      const res2 = await dispatchToModule(
        {
          moduleId: 'mod2',
          method: 'GET',
          rest: '/status',
          tenantId: 't1',
          userId: 'u1',
          requestId: 'r2',
        },
        { resolver: resolverObject2 as unknown as ModuleAddressResolver, fetch: mockFetch },
      );
      expect(resolverObject2.resolveModuleAddress).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res2.statusCode).toBe(503);

      const resolverObject3 = {
        get: vi.fn(async () => 'http://service-3.local'),
      };
      const res3 = await dispatchToModule(
        {
          moduleId: 'mod3',
          method: 'GET',
          rest: '/info',
          tenantId: 't1',
          userId: 'u1',
          requestId: 'r3',
        },
        { resolver: resolverObject3 as unknown as ModuleAddressResolver, fetch: mockFetch },
      );
      expect(resolverObject3.get).not.toHaveBeenCalled();
      expect(mockFetch).not.toHaveBeenCalled();
      expect(res3.statusCode).toBe(503);
    });

    it('works via createModuleDispatcher instance function', async () => {
      const mockFetch: ModuleDispatchFetch = vi.fn(async (input) => {
        return new Response(`response from ${String(input)}`, { status: 200 });
      });

      const dispatcher = createModuleDispatcher({
        resolver: () => 'http://dispatcher-target:9000',
        fetch: mockFetch,
      });

      const res = await dispatcher({
        moduleId: 'ru.krona.test',
        method: 'PUT',
        rest: '/update',
        tenantId: 't',
        userId: 'u',
        requestId: 'r',
      });

      expect(res.statusCode).toBe(200);
      expect(res.body.toString()).toContain('http://dispatcher-target:9000/update');
    });
  });

  describe('Requirement 9: Module response is returned to caller without changes', () => {
    it('returns exact module status code, headers, and body intact', async () => {
      const rawPayload = JSON.stringify({ employeeId: 'emp-99', created: true });
      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        return new Response(rawPayload, {
          status: 201,
          statusText: 'Created',
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'x-custom-module-header': 'custom-value-42',
          },
        });
      });

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'POST',
          rest: '/employees',
          tenantId: 't1',
          userId: 'u1',
          requestId: 'r1',
        },
        {
          resolver: () => 'http://staff-service:8080',
          fetch: mockFetch,
        },
      );

      expect(response.statusCode).toBe(201);
      expect('status' in response, 'response must not have duplicate status field').toBe(false);
      expect(response.body.toString('utf-8')).toBe(rawPayload);
      expect(response.contentType).toMatch(/application\/json/i);
    });

    it('preserves error status codes and error bodies returned by module (e.g. 422, 400)', async () => {
      const errorPayload = JSON.stringify({ error: 'validation_failed', field: 'salary' });
      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        return new Response(errorPayload, {
          status: 422,
          headers: { 'content-type': 'application/json' },
        });
      });

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'POST',
          rest: '/employees',
          tenantId: 't1',
          userId: 'u1',
          requestId: 'r1',
        },
        {
          resolver: () => 'http://staff-service:8080',
          fetch: mockFetch,
        },
      );

      expect(response.statusCode).toBe(422);
      expect('status' in response, 'response must not have duplicate status field').toBe(false);
      expect(response.body.toString('utf-8')).toBe(errorPayload);
    });
  });

  describe('Requirement 10: Tenant, user, and request ID headers are passed; access token is NOT passed', () => {
    it('forwards tenant ID, user ID, and request ID headers to the module', async () => {
      let sentHeaders: Record<string, string> = {};

      const mockFetch: ModuleDispatchFetch = vi.fn(async (_url, init) => {
        sentHeaders = extractHeaders(init);
        return new Response('ok', { status: 200 });
      });

      await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'GET',
          rest: '/profile',
          tenantId: 'tenant-alpha-123',
          userId: 'user-beta-456',
          requestId: 'req-gamma-789',
        },
        {
          resolver: () => 'http://staff-service:8080',
          fetch: mockFetch,
        },
      );

      const hasTenantHeader =
        sentHeaders['x-tenant-id'] === 'tenant-alpha-123' ||
        sentHeaders['tenant-id'] === 'tenant-alpha-123' ||
        sentHeaders['x-krona-tenant-id'] === 'tenant-alpha-123';
      expect(hasTenantHeader, 'expected tenant id header to be forwarded').toBe(true);

      const hasUserHeader =
        sentHeaders['x-user-id'] === 'user-beta-456' ||
        sentHeaders['user-id'] === 'user-beta-456' ||
        sentHeaders['x-krona-user-id'] === 'user-beta-456';
      expect(hasUserHeader, 'expected user id header to be forwarded').toBe(true);

      const hasRequestHeader =
        sentHeaders['x-request-id'] === 'req-gamma-789' ||
        sentHeaders['request-id'] === 'req-gamma-789' ||
        sentHeaders['x-krona-request-id'] === 'req-gamma-789';
      expect(hasRequestHeader, 'expected request id header to be forwarded').toBe(true);
    });

    it('STRICTLY NEVER passes caller authorization token or credentials to module', async () => {
      let sentHeaders: Record<string, string> = {};

      const mockFetch: ModuleDispatchFetch = vi.fn(async (_url, init) => {
        sentHeaders = extractHeaders(init);
        return new Response('ok', { status: 200 });
      });

      await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'GET',
          rest: '/secret',
          headers: {
            authorization: 'Bearer super_secret_access_token_never_leak_this',
            cookie: 'session_token=secret_session_cookie_123',
            'x-custom-app-header': 'app-value',
          },
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver: () => 'http://staff-service:8080',
          fetch: mockFetch,
        },
      );

      const headerKeys = Object.keys(sentHeaders).map((k) => k.toLowerCase());
      expect(headerKeys).not.toContain('authorization');
      expect(headerKeys).not.toContain('proxy-authorization');
      expect(sentHeaders['authorization']).toBeUndefined();
      expect(sentHeaders['proxy-authorization']).toBeUndefined();

      const serializedHeaders = JSON.stringify(sentHeaders).toLowerCase();
      expect(serializedHeaders).not.toContain('super_secret_access_token_never_leak_this');
      expect(serializedHeaders).not.toContain('secret_session_cookie_123');

      expect(sentHeaders['x-custom-app-header']).toBe('app-value');
    });
  });

  describe('Requirement 11: Connection headers are NOT forwarded', () => {
    it('strips all hop-by-hop and connection-specific headers', async () => {
      let sentHeaders: Record<string, string> = {};

      const mockFetch: ModuleDispatchFetch = vi.fn(async (_url, init) => {
        sentHeaders = extractHeaders(init);
        return new Response('ok', { status: 200 });
      });

      await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'POST',
          rest: '/upload',
          headers: {
            connection: 'keep-alive, upgrade',
            'keep-alive': 'timeout=5, max=1000',
            'transfer-encoding': 'chunked',
            upgrade: 'websocket',
            'proxy-authenticate': 'Basic',
            'proxy-authorization': 'Basic secret',
            te: 'trailers',
            trailer: 'Expires',
            'content-type': 'application/json',
            accept: 'application/json',
          },
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver: () => 'http://staff-service:8080',
          fetch: mockFetch,
        },
      );

      const headerKeys = Object.keys(sentHeaders).map((k) => k.toLowerCase());
      expect(headerKeys).not.toContain('connection');
      expect(headerKeys).not.toContain('keep-alive');
      expect(headerKeys).not.toContain('transfer-encoding');
      expect(headerKeys).not.toContain('upgrade');
      expect(headerKeys).not.toContain('proxy-authenticate');
      expect(headerKeys).not.toContain('proxy-authorization');
      expect(headerKeys).not.toContain('te');
      expect(headerKeys).not.toContain('trailer');

      expect(sentHeaders['content-type']).toBe('application/json');
      expect(sentHeaders['accept']).toBe('application/json');
    });
  });

  describe('Requirement 12: Timeout yields 504, unavailability yields 502, unknown module yields 503', () => {
    it('returns 504 when request to module times out and does not crash', async () => {
      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        const timeoutError = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
        throw timeoutError;
      });

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'GET',
          rest: '/slow',
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver: () => 'http://staff-service:8080',
          timeoutMs: 100,
          fetch: mockFetch,
        },
      );

      expect(response.statusCode).toBe(504);
      expect(response.body.toString()).toBeTruthy();
    });

    it('returns 502 when module service is unavailable / connection refused and does not crash', async () => {
      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        const networkError = new TypeError('fetch failed: connect ECONNREFUSED 127.0.0.1:9999');
        throw networkError;
      });

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'GET',
          rest: '/down',
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver: () => 'http://127.0.0.1:9999',
          fetch: mockFetch,
        },
      );

      expect(response.statusCode).toBe(502);
      expect(response.body.toString()).toBeTruthy();
    });

    it('returns 503 when address resolver does not know module (null/undefined) and does not crash', async () => {
      const resolver: ModuleAddressResolver = vi.fn(() => null);

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.unknown',
          method: 'GET',
          rest: '/test',
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver,
        },
      );

      expect(response.statusCode).toBe(503);
      expect(response.body.toString()).toBeTruthy();
    });

    it('returns 503 when address resolver rejects with an error', async () => {
      const resolver: ModuleAddressResolver = vi.fn(async () => {
        throw new Error('Resolver registry unreachable');
      });

      const response = await dispatchToModule(
        {
          moduleId: 'ru.krona.faulty',
          method: 'GET',
          rest: '/test',
          tenantId: 'tenant-1',
          userId: 'user-1',
          requestId: 'req-1',
        },
        {
          resolver,
        },
      );

      expect(response.statusCode).toBe(503);
    });
  });

  describe('Requirement 13: Failure log record does not contain module response body', () => {
    it('writes failure record with module ID, status code, and reason, but never response body or headers', async () => {
      const loggedRecords: unknown[] = [];
      const loggerFn: ModuleDispatchLogger = (record) => {
        loggedRecords.push(record);
      };

      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        throw new TypeError('Module network connection timed out');
      });

      await dispatchToModule(
        {
          moduleId: 'ru.krona.staff',
          method: 'POST',
          rest: '/records',
          body: JSON.stringify({ sensitive: 'client-confidential-data' }),
          tenantId: 't-1',
          userId: 'u-1',
          requestId: 'r-1',
        },
        {
          resolver: () => 'http://service.local',
          fetch: mockFetch,
          logger: loggerFn,
        },
      );

      expect(loggedRecords.length).toBeGreaterThanOrEqual(1);
      const record = loggedRecords[0] as Record<string, unknown>;

      expect(record.module_id).toBe('ru.krona.staff');
      expect([502, 503, 504]).toContain(record.status_code);
      expect(record.reason).toBeDefined();
      expect(typeof record.reason).toBe('string');

      // Canonical snake_case names only: no duplicate camelCase fields
      expect('moduleId' in record).toBe(false);
      expect('statusCode' in record).toBe(false);

      expect('body' in record).toBe(false);
      expect('headers' in record).toBe(false);

      const serialized = JSON.stringify(record);
      expect(serialized).not.toContain('client-confidential-data');
      expect(serialized).not.toContain('sensitive');
    });

    it('does not invoke object-based logger and only accepts function logger', async () => {
      const warnMock = vi.fn();
      const loggerObj = {
        warn: warnMock,
      };

      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        throw new DOMException('timeout', 'TimeoutError');
      });

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      try {
        await dispatchToModule(
          {
            moduleId: 'ru.krona.staff',
            method: 'GET',
            rest: '/slow',
            tenantId: 't-1',
            userId: 'u-1',
            requestId: 'r-1',
          },
          {
            resolver: () => 'http://service.local',
            fetch: mockFetch,
            logger: loggerObj as unknown as ModuleDispatchLogger,
          },
        );

        expect(warnMock).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalled();
        const callArgs = warnSpy.mock.calls[0] as unknown[];
        const serialized = JSON.stringify(callArgs);
        expect(serialized).toContain('module_id');
        expect(serialized).toContain('status_code');
        expect(serialized).not.toContain('headers');
        expect(serialized).not.toContain('body');
      } finally {
        warnSpy.mockRestore();
      }
    });
  });

  describe('Server integration with forwardRequestToModule', () => {
    it('forwards request end-to-end through createApiServer and returns module response', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.staff',
          state: 'enabled',
          permissions: ['staff.read'],
        }),
      ]);
      expect(hostRes.ok).toBe(true);
      if (!hostRes.ok) return;

      let calledUrl = '';
      let calledMethod = '';
      let calledHeaders: Record<string, string> = {};

      const mockFetch: ModuleDispatchFetch = vi.fn(async (input, init) => {
        calledUrl = String(input);
        calledMethod = init?.method ?? 'GET';
        calledHeaders = extractHeaders(init);
        return new Response(JSON.stringify({ staffMember: 'John Doe', role: 'Engineer' }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
          },
        });
      });

      const resolver: ModuleAddressResolver = (moduleId) => {
        if (moduleId === 'ru.krona.staff') return 'http://127.0.0.1:7777';
        return null;
      };

      const sessionService = createMockSessionService(['staff.read']);

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        moduleHost: hostRes.value,
        moduleAddressResolver: resolver,
        moduleFetch: mockFetch,
        sessionService,
      });

      const response = await requestServer(
        server,
        '/api/v1/staff/profile?active=true',
        {
          method: 'GET',
          headers: {
            'x-custom-trace': 'trace-12345',
          },
        },
      );

      expect(response.status).toBe(200);
      const responseBody = (await response.json()) as Record<string, unknown>;
      expect(responseBody).toEqual({ staffMember: 'John Doe', role: 'Engineer' });

      expect(calledUrl).toBe('http://127.0.0.1:7777/profile?active=true');
      expect(calledMethod).toBe('GET');

      expect(calledHeaders['authorization']).toBeUndefined();
      expect(calledHeaders['connection']).toBeUndefined();

      const hasTenantHeader =
        calledHeaders['x-tenant-id'] === '01J00000000000000000000000' ||
        calledHeaders['tenant-id'] === '01J00000000000000000000000' ||
        calledHeaders['x-krona-tenant-id'] === '01J00000000000000000000000';
      expect(hasTenantHeader, 'expected tenant header in server integration').toBe(true);

      const hasUserHeader =
        calledHeaders['x-user-id'] === '01J00000000000000000000001' ||
        calledHeaders['user-id'] === '01J00000000000000000000001' ||
        calledHeaders['x-krona-user-id'] === '01J00000000000000000000001';
      expect(hasUserHeader, 'expected user header in server integration').toBe(true);
    });

    it('returns 504 on module timeout during server request', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.staff',
          state: 'enabled',
          permissions: ['staff.read'],
        }),
      ]);
      expect(hostRes.ok).toBe(true);
      if (!hostRes.ok) return;

      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        throw new DOMException('timeout', 'TimeoutError');
      });

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        moduleHost: hostRes.value,
        moduleAddressResolver: () => 'http://127.0.0.1:7777',
        moduleFetch: mockFetch,
        sessionService: createMockSessionService(['staff.read']),
      });

      const response = await requestServer(server, '/api/v1/staff/slow');
      expect(response.status).toBe(504);
    });

    it('returns 502 on module network failure during server request', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.staff',
          state: 'enabled',
          permissions: ['staff.read'],
        }),
      ]);
      expect(hostRes.ok).toBe(true);
      if (!hostRes.ok) return;

      const mockFetch: ModuleDispatchFetch = vi.fn(async () => {
        throw new TypeError('fetch failed ECONNREFUSED');
      });

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        moduleHost: hostRes.value,
        moduleAddressResolver: () => 'http://127.0.0.1:7777',
        moduleFetch: mockFetch,
        sessionService: createMockSessionService(['staff.read']),
      });

      const response = await requestServer(server, '/api/v1/staff/down');
      expect(response.status).toBe(502);
    });

    it('returns 503 when module address is unknown in resolver', async () => {
      const hostRes = createModuleHost([
        createTestManifest({
          id: 'ru.krona.staff',
          state: 'enabled',
          permissions: ['staff.read'],
        }),
      ]);
      expect(hostRes.ok).toBe(true);
      if (!hostRes.ok) return;

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        moduleHost: hostRes.value,
        moduleAddressResolver: () => null,
        sessionService: createMockSessionService(['staff.read']),
      });

      const response = await requestServer(server, '/api/v1/staff/unknown-address');
      expect(response.status).toBe(503);
    });
  });
});
