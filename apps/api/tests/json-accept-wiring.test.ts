import { once } from 'node:events';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertJsonAccept,
  createApiServer,
  NotAcceptableError,
  sendNotAcceptableError,
} from '../src/index.js';

function createMockRequest(
  headers: Record<string, string | string[] | undefined> = {},
): IncomingMessage {
  const stream = Readable.from([]) as unknown as IncomingMessage;
  Object.defineProperty(stream, 'headers', {
    value: headers,
    writable: true,
    configurable: true,
  });
  return stream;
}

describe('API-12: Wire requireJsonAccept to JSON endpoints (406 Not Acceptable)', () => {
  describe('Surface exports and error contract', () => {
    it('exports NotAcceptableError with statusCode 406 and code NOT_ACCEPTABLE', () => {
      expect(typeof NotAcceptableError).toBe('function');
      const err = new NotAcceptableError('Custom not acceptable message');
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(NotAcceptableError);
      expect(err.name).toBe('NotAcceptableError');
      expect(err.statusCode).toBe(406);
      expect(err.code).toBe('NOT_ACCEPTABLE');
      expect(err.message).toBe('Custom not acceptable message');
    });

    it('NotAcceptableError has default message', () => {
      const err = new NotAcceptableError();
      expect(err.message).toBeTruthy();
      expect(err.statusCode).toBe(406);
      expect(err.code).toBe('NOT_ACCEPTABLE');
    });

    it('exports assertJsonAccept function', () => {
      expect(typeof assertJsonAccept).toBe('function');
    });

    it('exports sendNotAcceptableError function', () => {
      expect(typeof sendNotAcceptableError).toBe('function');
    });
  });

  describe('assertJsonAccept unit contract', () => {
    it('accepts exact application/json without throwing', () => {
      expect(() => assertJsonAccept('application/json')).not.toThrow();
    });

    it('accepts application/json with parameters without throwing', () => {
      expect(() => assertJsonAccept('application/json; charset=utf-8')).not.toThrow();
      expect(() => assertJsonAccept('application/json;charset=utf-8')).not.toThrow();
      expect(() => assertJsonAccept('application/json; q=1.0')).not.toThrow();
    });

    it('accepts application/json case-insensitively without throwing', () => {
      expect(() => assertJsonAccept('APPLICATION/JSON')).not.toThrow();
      expect(() => assertJsonAccept('Application/Json')).not.toThrow();
    });

    it('accepts undefined, empty string, or whitespace-only header (defaults to */*) without throwing', () => {
      expect(() => assertJsonAccept(undefined)).not.toThrow();
      expect(() => assertJsonAccept('')).not.toThrow();
      expect(() => assertJsonAccept('   ')).not.toThrow();
    });

    it('accepts */* and application/* wildcards without throwing', () => {
      expect(() => assertJsonAccept('*/*')).not.toThrow();
      expect(() => assertJsonAccept('application/*')).not.toThrow();
    });

    it('accepts comma-separated list including application/json or wildcards without throwing', () => {
      expect(() => assertJsonAccept('text/html, application/json')).not.toThrow();
      expect(() =>
        assertJsonAccept(
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        ),
      ).not.toThrow();
    });

    it('accepts IncomingMessage with valid Accept header or missing Accept header', () => {
      const reqWithJson = createMockRequest({ accept: 'application/json' });
      expect(() => assertJsonAccept(reqWithJson)).not.toThrow();

      const reqWithWildcard = createMockRequest({ accept: '*/*' });
      expect(() => assertJsonAccept(reqWithWildcard)).not.toThrow();

      const reqWithoutAccept = createMockRequest({});
      expect(() => assertJsonAccept(reqWithoutAccept)).not.toThrow();
    });

    it('throws NotAcceptableError when header is non-JSON media type without wildcards', () => {
      expect(() => assertJsonAccept('text/html')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('text/plain')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('application/xml')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('image/png')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('image/*')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('text/*')).toThrow(NotAcceptableError);
    });

    it('throws NotAcceptableError when application/json has q=0', () => {
      expect(() => assertJsonAccept('application/json;q=0')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('application/json; q=0')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('application/json;q=0.0')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('application/json;q=0.000')).toThrow(NotAcceptableError);
      expect(() => assertJsonAccept('*/*;q=0')).toThrow(NotAcceptableError);
    });

    it('throws NotAcceptableError for IncomingMessage with unacceptable Accept header', () => {
      const req = createMockRequest({ accept: 'text/html' });
      expect(() => assertJsonAccept(req)).toThrow(NotAcceptableError);
    });
  });

  describe('sendNotAcceptableError helper', () => {
    it('sets status 406 and sends { status: "not_acceptable" }', () => {
      let writtenData = '';
      const headersMap: Record<string, string> = {};
      const mockRes = {
        statusCode: 0,
        setHeader: vi.fn((name: string, value: string) => {
          headersMap[name.toLowerCase()] = value;
          return mockRes;
        }),
        writeHead: vi.fn((status: number, headers?: Record<string, string>) => {
          mockRes.statusCode = status;
          if (headers) {
            for (const [k, v] of Object.entries(headers)) {
              headersMap[k.toLowerCase()] = v;
            }
          }
          return mockRes;
        }),
        end: vi.fn((data?: string) => {
          if (data) writtenData = data;
        }),
      } as unknown as ServerResponse;

      sendNotAcceptableError(mockRes);

      expect(mockRes.statusCode).toBe(406);
      expect(headersMap['content-type']).toContain('application/json');
      expect(JSON.parse(writtenData)).toEqual({ status: 'not_acceptable' });
    });
  });

  describe('HTTP Server integration (createApiServer 406 Not Acceptable enforcement)', () => {
    const servers: ReturnType<typeof createApiServer>[] = [];

    afterEach(async () => {
      await Promise.all(
        servers
          .splice(0)
          .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
      );
    });

    async function startServer(): Promise<{
      url: string;
      port: number;
      loginService: { login: ReturnType<typeof vi.fn> };
      tenantLoginService: { loginToTenant: ReturnType<typeof vi.fn> };
      sessionService: {
        authenticate: ReturnType<typeof vi.fn>;
        refresh: ReturnType<typeof vi.fn>;
        revoke: ReturnType<typeof vi.fn>;
      };
    }> {
      const login = vi.fn().mockResolvedValue({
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
      });
      const loginService = { login };
      const tenantLoginService = { loginToTenant: login };

      const sessionService = {
        authenticate: vi.fn().mockResolvedValue({
          sessionId: '01J00000000000000000000002',
          context: {
            tenantId: '01J00000000000000000000000',
            userId: '01J00000000000000000000001',
            roles: [],
            permissions: ['context:read'],
            locale: 'en-US',
            requestId: '01J00000000000000000000003',
          },
        }),
        refresh: vi.fn().mockResolvedValue({
          accessToken: 'new-access-token',
          refreshToken: 'new-refresh-token',
          accessExpiresAt: new Date('2026-09-05T12:15:00.000Z'),
          refreshExpiresAt: new Date('2026-10-05T12:00:00.000Z'),
        }),
        revoke: vi.fn(),
      };

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        loginService,
        tenantLoginService,
        sessionService,
      });
      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');

      const address = server.address();
      if (address === null || typeof address === 'string') {
        throw new Error('Expected TCP address');
      }

      return {
        url: `http://127.0.0.1:${address.port}`,
        port: address.port,
        loginService,
        tenantLoginService,
        sessionService,
      };
    }

    const validLoginPayload = JSON.stringify({
      domain: 'acme',
      email: 'owner@example.test',
      password: 'valid-secret-password',
    });

    const validRefreshPayload = JSON.stringify({
      refresh_token: 'valid-refresh-token',
    });

    function rawRequest(
      port: number,
      path: string,
      options: http.RequestOptions = {},
      body?: string,
    ): Promise<{
      statusCode: number;
      headers: http.IncomingHttpHeaders;
      body: string;
    }> {
      return new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path,
            method: 'GET',
            ...options,
          },
          (res: IncomingMessage) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
            res.on('end', () => {
              resolve({
                statusCode: res.statusCode ?? 0,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf-8'),
              });
            });
          },
        );
        req.on('error', reject);
        if (body !== undefined) {
          req.write(body);
        }
        req.end();
      });
    }

    it('Requirement 1: returns HTTP 406 { status: "not_acceptable" } when request has Accept: text/html', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/html',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(406);
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = await response.json();
      expect(body).toEqual({ status: 'not_acceptable' });
    });

    it('Requirement 2: Accept: application/json is handled normally (200 OK, not 406)', async () => {
      const { url, loginService } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: validLoginPayload,
      });

      expect(loginService.login).toHaveBeenCalledWith(
        'acme',
        'owner@example.test',
        'valid-secret-password',
        expect.any(String),
        expect.any(String),
      );
      const body = await response.json();
      expect(body).toMatchObject({
        access_token: 'access',
        refresh_token: 'refresh',
      });
    });

    it('Requirement 2: missing Accept header is handled normally (200 OK, not 406)', async () => {
      const { url, loginService } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
      expect(loginService.login).toHaveBeenCalled();
    });

    it('Requirement 3: Accept: */* is handled normally (200 OK, not 406)', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: '*/*',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
    });

    it('Requirement 3: Accept: application/* is handled normally (200 OK, not 406)', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/*',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
    });

    it('Requirement 3: browser Accept header with */*;q=0.8 is accepted (not 406)', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
    });

    it('Requirement 4: Accept: application/json;q=0 returns 406', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json;q=0',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(406);
      expect(await response.json()).toEqual({ status: 'not_acceptable' });
    });

    it('Requirement 4: Accept: application/json;q=0.0 returns 406', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json;q=0.0',
        },
        body: validLoginPayload,
      });

      expect(response.status).toBe(406);
      expect(await response.json()).toEqual({ status: 'not_acceptable' });
    });

    it('Requirement 1 & Accept on GET: checks Accept on GET /api/v1 endpoints', async () => {
      const { url } = await startServer();

      // GET with unacceptable Accept -> 406
      const badGetRes = await fetch(`${url}/api/v1/contacts`, {
        method: 'GET',
        headers: {
          accept: 'text/html',
        },
      });
      expect(badGetRes.status).toBe(406);
      expect(await badGetRes.json()).toEqual({ status: 'not_acceptable' });

      // GET with valid Accept -> not 406 (may be 401 unauthenticated, but NOT 406)
      const goodGetRes = await fetch(`${url}/api/v1/contacts`, {
        method: 'GET',
        headers: {
          accept: 'application/json',
        },
      });
      expect(goodGetRes.status).not.toBe(406);

      // GET without Accept -> not 406
      const noAcceptGetRes = await fetch(`${url}/api/v1/contacts`, {
        method: 'GET',
      });
      expect(noAcceptGetRes.status).not.toBe(406);
    });

    it('Requirement 1: enforces 406 across multiple JSON endpoints', async () => {
      const { url } = await startServer();

      const endpoints = [
        { path: '/sessions/refresh', method: 'POST', body: validRefreshPayload },
        { path: '/sessions', method: 'POST', body: validLoginPayload },
        { path: '/api/v1/sessions/login', method: 'POST', body: validLoginPayload },
        { path: '/api/v1/sessions/refresh', method: 'POST', body: validRefreshPayload },
        { path: '/api/v1/companies', method: 'GET' },
        { path: '/api/v1/dashboard', method: 'GET' },
        { path: '/api/v1/orders', method: 'GET' },
        { path: '/api/v1/history', method: 'GET' },
        { path: '/context', method: 'GET' },
      ];

      for (const ep of endpoints) {
        const res = await fetch(`${url}${ep.path}`, {
          method: ep.method,
          headers: {
            'content-type': 'application/json',
            accept: 'text/html',
          },
          ...(ep.body ? { body: ep.body } : {}),
        });

        expect(res.status, `Expected 406 on ${ep.method} ${ep.path}`).toBe(406);
        expect(await res.json()).toEqual({ status: 'not_acceptable' });
      }
    });

    it('Requirement 6: 406 response carries all baseline security headers', async () => {
      const { port } = await startServer();

      const res = await rawRequest(
        port,
        '/sessions/login',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/html',
          },
        },
        validLoginPayload,
      );

      expect(res.statusCode).toBe(406);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
    });

    it('Requirement 5: preserves x-request-id on 406 responses', async () => {
      const { port } = await startServer();
      const customRequestId = '01J00000000000000000000099';

      const res = await rawRequest(
        port,
        '/sessions/login',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/html',
            'x-request-id': customRequestId,
          },
        },
        validLoginPayload,
      );

      expect(res.statusCode).toBe(406);
      expect(res.headers['x-request-id']).toBe(customRequestId);
    });

    it('Requirement 5 (no regression): Content-Type 415 error is preserved when body is not JSON', async () => {
      const { url } = await startServer();

      const res = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'text/plain',
          accept: 'application/json',
        },
        body: validLoginPayload,
      });

      expect(res.status).toBe(415);
      expect(await res.json()).toEqual({ status: 'unsupported_media_type' });
    });

    it('keeps server process alive and healthy after 406 responses', async () => {
      const { url } = await startServer();

      // Trigger 406
      const badRes = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'text/html',
        },
        body: validLoginPayload,
      });
      expect(badRes.status).toBe(406);

      // Subsequent valid login works
      const goodRes = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: validLoginPayload,
      });
      expect(goodRes.status).toBe(200);

      // Subsequent health check works
      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: 'ok' });
    });
  });
});
