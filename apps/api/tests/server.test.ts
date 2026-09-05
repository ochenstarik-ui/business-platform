import { once } from 'node:events';

import { afterEach, describe, expect, it } from 'vitest';

import { createApiServer } from '../src/server.js';

const servers: ReturnType<typeof createApiServer>[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
  );
});

async function request(path: string, ready: boolean): Promise<Response> {
  const server = createApiServer(async () => ({ postgres: ready, redis: ready }));
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('Expected TCP address');
  return fetch(`http://127.0.0.1:${address.port}${path}`);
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
});
