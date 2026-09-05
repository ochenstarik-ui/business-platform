import { once } from 'node:events';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';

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
): Promise<Response> {
  const server = createApiServer({
    readinessCheck: async () => ({ postgres: ready, redis: ready }),
    ...(sessionService === undefined ? {} : { sessionService }),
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
});
