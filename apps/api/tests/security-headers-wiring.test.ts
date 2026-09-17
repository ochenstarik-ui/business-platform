import { once } from 'node:events';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  applySecurityHeaders,
  createApiServer,
} from '../src/server.js';

describe('API-10: wire securityHeaders to all server responses', () => {
  describe('applySecurityHeaders surface and unit tests', () => {
    it('exports applySecurityHeaders function', () => {
      expect(typeof applySecurityHeaders).toBe('function');
    });

    it('sets all 6 baseline security headers on ServerResponse', () => {
      const headersMap: Record<string, string> = {};
      const mockRes = {
        setHeader: vi.fn((name: string, value: string) => {
          headersMap[name] = value;
          return mockRes;
        }),
      } as unknown as ServerResponse;

      applySecurityHeaders(mockRes);

      expect(mockRes.setHeader).toHaveBeenCalledTimes(6);
      expect(headersMap['X-Content-Type-Options']).toBe('nosniff');
      expect(headersMap['X-Frame-Options']).toBe('DENY');
      expect(headersMap['Referrer-Policy']).toBe('no-referrer');
      expect(headersMap['Cross-Origin-Resource-Policy']).toBe('same-origin');
      expect(headersMap['Content-Security-Policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(headersMap['X-DNS-Prefetch-Control']).toBe('off');
      expect(headersMap['Strict-Transport-Security']).toBeUndefined();
    });

    it('applies Strict-Transport-Security when options.hsts is true', () => {
      const headersMap: Record<string, string> = {};
      const mockRes = {
        setHeader: vi.fn((name: string, value: string) => {
          headersMap[name] = value;
          return mockRes;
        }),
      } as unknown as ServerResponse;

      applySecurityHeaders(mockRes, { hsts: true });

      expect(mockRes.setHeader).toHaveBeenCalledTimes(7);
      expect(headersMap['Strict-Transport-Security']).toBeDefined();
      expect(headersMap['Strict-Transport-Security']).toContain('includeSubDomains');
      expect(headersMap['Strict-Transport-Security']).toMatch(/max-age=\d+/);
    });

    it('does not apply Strict-Transport-Security when options.hsts is false', () => {
      const headersMap: Record<string, string> = {};
      const mockRes = {
        setHeader: vi.fn((name: string, value: string) => {
          headersMap[name] = value;
          return mockRes;
        }),
      } as unknown as ServerResponse;

      applySecurityHeaders(mockRes, { hsts: false });

      expect(mockRes.setHeader).toHaveBeenCalledTimes(6);
      expect(headersMap['Strict-Transport-Security']).toBeUndefined();
    });
  });

  describe('HTTP Server integration (createApiServer security headers wiring)', () => {
    const servers: ReturnType<typeof createApiServer>[] = [];

    afterEach(async () => {
      await Promise.all(
        servers
          .splice(0)
          .map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
      );
    });

    async function startServer(
      options?: Partial<Parameters<typeof createApiServer>[0]>,
    ): Promise<{
      url: string;
      port: number;
      server: ReturnType<typeof createApiServer>;
    }> {
      const mockLoginUser = {
        id: '01J00000000000000000000001',
        email: 'owner@example.test',
        name: 'owner',
        role: 'owner',
        tenantId: '01J00000000000000000000000',
        permissions: ['context:read'],
      };
      const mockLoginTokens = {
        accessToken: 'access-token',
        refreshToken: 'refresh-token',
        accessExpiresAt: new Date('2026-09-05T12:15:00.000Z'),
        refreshExpiresAt: new Date('2026-10-05T12:00:00.000Z'),
      };
      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        loginService: {
          login: vi.fn().mockResolvedValue({
            user: mockLoginUser,
            tokens: mockLoginTokens,
          }),
        },
        tenantLoginService: {
          loginToTenant: vi.fn().mockResolvedValue({
            user: mockLoginUser,
            tokens: mockLoginTokens,
          }),
        },
        sessionService: {
          authenticate: vi.fn().mockResolvedValue({
            sessionId: '01J00000000000000000000002',
            context: {
              tenantId: '01J00000000000000000000000',
              userId: '01J00000000000000000000001',
              roles: [],
              permissions: [],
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
        },
        ...options,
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
        server,
      };
    }

    function rawRequest(
      port: number,
      path: string,
      options: http.RequestOptions = {},
      body?: string,
    ): Promise<{
      statusCode: number;
      headers: http.IncomingHttpHeaders;
      rawHeaders: string[];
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
                rawHeaders: res.rawHeaders,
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

    it('Requirement 1 & 5: GET /health (200 OK) carries all 6 exact security headers without duplicates', async () => {
      const { port } = await startServer();
      const res = await rawRequest(port, '/health');

      expect(res.statusCode).toBe(200);

      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');

      expect(res.headers['strict-transport-security']).toBeUndefined();

      expect(res.headers['x-request-id']).toBeDefined();
      expect(typeof res.headers['x-request-id']).toBe('string');

      const headerKeys = res.rawHeaders.filter((_, idx) => idx % 2 === 0);
      const occurrences = (name: string) =>
        headerKeys.filter((k) => k.toLowerCase() === name.toLowerCase()).length;

      expect(occurrences('X-Content-Type-Options')).toBe(1);
      expect(occurrences('X-Frame-Options')).toBe(1);
      expect(occurrences('Referrer-Policy')).toBe(1);
      expect(occurrences('Cross-Origin-Resource-Policy')).toBe(1);
      expect(occurrences('Content-Security-Policy')).toBe(1);
      expect(occurrences('X-DNS-Prefetch-Control')).toBe(1);
      expect(occurrences('Strict-Transport-Security')).toBe(0);
      expect(occurrences('x-request-id')).toBe(1);
    });

    it('Requirement 1: GET /api/v1/health carries all 6 security headers and x-request-id', async () => {
      const { port } = await startServer();
      const res = await rawRequest(port, '/api/v1/health');

      expect(res.statusCode).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 1 & 2: GET /ready carries all 6 security headers on 200 OK and on 503 Not Ready', async () => {
      const { port: readyPort } = await startServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
      });
      const readyRes = await rawRequest(readyPort, '/ready');
      expect(readyRes.statusCode).toBe(200);
      expect(readyRes.headers['x-content-type-options']).toBe('nosniff');
      expect(readyRes.headers['x-frame-options']).toBe('DENY');
      expect(readyRes.headers['referrer-policy']).toBe('no-referrer');
      expect(readyRes.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(readyRes.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(readyRes.headers['x-dns-prefetch-control']).toBe('off');
      expect(readyRes.headers['x-request-id']).toBeDefined();

      const { port: unreadyPort } = await startServer({
        readinessCheck: async () => ({ postgres: false, redis: true }),
      });
      const unreadyRes = await rawRequest(unreadyPort, '/ready');
      expect(unreadyRes.statusCode).toBe(503);
      expect(unreadyRes.headers['x-content-type-options']).toBe('nosniff');
      expect(unreadyRes.headers['x-frame-options']).toBe('DENY');
      expect(unreadyRes.headers['referrer-policy']).toBe('no-referrer');
      expect(unreadyRes.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(unreadyRes.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(unreadyRes.headers['x-dns-prefetch-control']).toBe('off');
      expect(unreadyRes.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 2: Error 404 response carries all 6 security headers and x-request-id', async () => {
      const { port } = await startServer();
      const res = await rawRequest(port, '/non-existent-route-for-testing', {
        headers: {
          authorization: 'Bearer valid-auth-token',
        },
      });

      expect(res.statusCode).toBe(404);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 2: Error 415 response carries all 6 security headers and x-request-id', async () => {
      const { port } = await startServer();
      const res = await rawRequest(
        port,
        '/sessions/login',
        {
          method: 'POST',
          headers: {
            'content-type': 'text/plain',
          },
        },
        'some-plain-text',
      );

      expect(res.statusCode).toBe(415);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 2: Error 401 response carries all 6 security headers and x-request-id', async () => {
      const { port } = await startServer();
      const res = await rawRequest(port, '/context');

      expect(res.statusCode).toBe(401);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 2: Error 413 Payload Too Large response carries all 6 security headers and x-request-id', async () => {
      const { port } = await startServer();
      const largePayload = JSON.stringify({
        email: 'owner@example.test',
        password: 'x'.repeat(1024 * 1024 + 100),
      });

      const res = await rawRequest(
        port,
        '/sessions/login',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(largePayload)),
          },
        },
        largePayload,
      );

      expect(res.statusCode).toBe(413);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 1 & 2: Success 200 response on POST /sessions/login carries all 6 security headers', async () => {
      const { port } = await startServer();
      const payload = JSON.stringify({
        domain: 'acme',
        email: 'owner@example.test',
        password: 'valid-secret-password',
      });
      const res = await rawRequest(
        port,
        '/sessions/login',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(payload)),
          },
        },
        payload,
      );

      expect(res.statusCode).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
      expect(res.headers['strict-transport-security']).toBeUndefined();
      expect(res.headers['x-request-id']).toBeDefined();
    });

    it('Requirement 4 & Option: Server configured with securityHeaderOptions { hsts: true } sets HSTS', async () => {
      const { port } = await startServer({
        securityHeaderOptions: { hsts: true },
      });

      const res = await rawRequest(port, '/health');
      expect(res.statusCode).toBe(200);
      expect(res.headers['strict-transport-security']).toBeDefined();
      expect(res.headers['strict-transport-security']).toContain('includeSubDomains');
      expect(res.headers['strict-transport-security']).toMatch(/max-age=\d+/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['x-dns-prefetch-control']).toBe('off');
    });
  });
});
