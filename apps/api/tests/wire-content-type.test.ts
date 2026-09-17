import { once } from 'node:events';
import { type IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertJsonContentType,
  createApiServer,
  UnsupportedMediaTypeError,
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

describe('API-8: Wire requireJsonContentType to write endpoints (415)', () => {
  describe('Surface exports and error contract', () => {
    it('exports UnsupportedMediaTypeError with statusCode 415 and code UNSUPPORTED_MEDIA_TYPE', () => {
      expect(typeof UnsupportedMediaTypeError).toBe('function');
      const err = new UnsupportedMediaTypeError('Custom message');
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(UnsupportedMediaTypeError);
      expect(err.name).toBe('UnsupportedMediaTypeError');
      expect(err.statusCode).toBe(415);
      expect(err.code).toBe('UNSUPPORTED_MEDIA_TYPE');
      expect(err.message).toBe('Custom message');
    });

    it('UnsupportedMediaTypeError has default message', () => {
      const err = new UnsupportedMediaTypeError();
      expect(err.message).toBeTruthy();
      expect(err.statusCode).toBe(415);
      expect(err.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    });

    it('exports assertJsonContentType function', () => {
      expect(typeof assertJsonContentType).toBe('function');
    });
  });

  describe('assertJsonContentType unit contract', () => {
    it('accepts exact application/json string without throwing', () => {
      expect(() => assertJsonContentType('application/json')).not.toThrow();
    });

    it('accepts application/json with parameters (charset, etc.) without throwing', () => {
      expect(() => assertJsonContentType('application/json; charset=utf-8')).not.toThrow();
      expect(() => assertJsonContentType('application/json;charset=utf-8')).not.toThrow();
      expect(() => assertJsonContentType('application/json; charset=UTF-8; boundary=xyz')).not.toThrow();
    });

    it('accepts application/json case-insensitively without throwing', () => {
      expect(() => assertJsonContentType('APPLICATION/JSON')).not.toThrow();
      expect(() => assertJsonContentType('Application/Json')).not.toThrow();
      expect(() => assertJsonContentType('APPLICATION/JSON; CHARSET=UTF-8')).not.toThrow();
    });

    it('accepts application/json with surrounding whitespace without throwing', () => {
      expect(() => assertJsonContentType('  application/json  ')).not.toThrow();
      expect(() => assertJsonContentType('\tapplication/json\n')).not.toThrow();
    });

    it('accepts IncomingMessage with valid Content-Type header without throwing', () => {
      const req = createMockRequest({ 'content-type': 'application/json' });
      expect(() => assertJsonContentType(req)).not.toThrow();
    });

    it('accepts IncomingMessage with Content-Type containing charset without throwing', () => {
      const req = createMockRequest({ 'content-type': 'application/json; charset=utf-8' });
      expect(() => assertJsonContentType(req)).not.toThrow();
    });

    it('throws UnsupportedMediaTypeError when header string is undefined or empty', () => {
      expect(() => assertJsonContentType(undefined)).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('   ')).toThrow(UnsupportedMediaTypeError);
    });

    it('throws UnsupportedMediaTypeError when header is non-JSON media type', () => {
      expect(() => assertJsonContentType('text/plain')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('application/xml')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('multipart/form-data; boundary=test')).toThrow(
        UnsupportedMediaTypeError,
      );
      expect(() => assertJsonContentType('application/x-www-form-urlencoded')).toThrow(
        UnsupportedMediaTypeError,
      );
      expect(() => assertJsonContentType('text/html')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('application/octet-stream')).toThrow(
        UnsupportedMediaTypeError,
      );
    });

    it('throws UnsupportedMediaTypeError when header is malformed or garbage', () => {
      expect(() => assertJsonContentType('json')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('application/')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('/json')).toThrow(UnsupportedMediaTypeError);
      expect(() => assertJsonContentType('garbage-header-value')).toThrow(
        UnsupportedMediaTypeError,
      );
    });

    it('throws UnsupportedMediaTypeError for IncomingMessage without content-type header', () => {
      const req = createMockRequest({});
      expect(() => assertJsonContentType(req)).toThrow(UnsupportedMediaTypeError);
    });

    it('throws UnsupportedMediaTypeError for IncomingMessage with invalid content-type header', () => {
      const req = createMockRequest({ 'content-type': 'text/plain' });
      expect(() => assertJsonContentType(req)).toThrow(UnsupportedMediaTypeError);
    });
  });

  describe('HTTP Server integration (createApiServer 415 enforcement)', () => {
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
        authenticate: vi.fn(),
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

    it('returns HTTP 415 when POST /sessions/login has body but lacks Content-Type header', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('returns HTTP 415 when POST /sessions/login has text/plain Content-Type', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('returns HTTP 415 when POST /sessions/login has application/xml Content-Type', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/xml' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('returns HTTP 415 when POST /sessions/login has multipart/form-data Content-Type', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=xyz' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('serves POST /sessions/login with 200 when Content-Type is application/json', async () => {
      const { url, loginService } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
      expect(loginService.login).toHaveBeenCalledWith(
        'acme',
        'owner@example.test',
        'valid-secret-password',
        expect.any(String),
        expect.any(String),
      );
      const data = await response.json();
      expect(data).toMatchObject({
        access_token: 'access',
        refresh_token: 'refresh',
      });
    });

    it('serves POST /sessions/login with 200 when Content-Type includes charset parameter', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
    });

    it('serves POST /sessions/login with 200 when Content-Type is uppercase APPLICATION/JSON', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'APPLICATION/JSON' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(200);
    });

    it('returns HTTP 415 when POST /sessions has body but lacks Content-Type header', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('returns HTTP 415 when POST /sessions has text/plain Content-Type', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: validLoginPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('serves POST /sessions with non-415 response when Content-Type is application/json', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validLoginPayload,
      });

      expect(response.status).not.toBe(415);
    });

    it('returns HTTP 415 when POST /sessions/refresh has body but lacks Content-Type header', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/refresh`, {
        method: 'POST',
        body: validRefreshPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('returns HTTP 415 when POST /sessions/refresh has text/plain Content-Type', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: validRefreshPayload,
      });

      expect(response.status).toBe(415);
      const body = await response.json();
      expect(body).toEqual({ status: 'unsupported_media_type' });
    });

    it('serves POST /sessions/refresh with non-415 response when Content-Type is application/json', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validRefreshPayload,
      });

      expect(response.status).not.toBe(415);
    });

    it('enforces 415 on /api/v1 prefixed write endpoints', async () => {
      const { url } = await startServer();

      const noHeaderRes = await fetch(`${url}/api/v1/sessions/login`, {
        method: 'POST',
        body: validLoginPayload,
      });
      expect(noHeaderRes.status).toBe(415);
      expect(await noHeaderRes.json()).toEqual({ status: 'unsupported_media_type' });

      const textPlainRes = await fetch(`${url}/api/v1/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: validLoginPayload,
      });
      expect(textPlainRes.status).toBe(415);

      const jsonRes = await fetch(`${url}/api/v1/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validLoginPayload,
      });
      expect(jsonRes.status).toBe(200);

      const refreshNoHeader = await fetch(`${url}/api/v1/sessions/refresh`, {
        method: 'POST',
        body: validRefreshPayload,
      });
      expect(refreshNoHeader.status).toBe(415);

      const sessionsNoHeader = await fetch(`${url}/api/v1/sessions`, {
        method: 'POST',
        body: validLoginPayload,
      });
      expect(sessionsNoHeader.status).toBe(415);
    });

    it('does NOT reject GET requests without Content-Type header (requirement: only write requests with body)', async () => {
      const { url } = await startServer();

      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: 'ok' });

      const readyRes = await fetch(`${url}/ready`);
      expect(readyRes.status).toBe(200);

      const apiV1HealthRes = await fetch(`${url}/api/v1/health`);
      expect(apiV1HealthRes.status).toBe(200);
    });

    it('keeps server process alive after 415 responses (subsequent requests work)', async () => {
      const { url } = await startServer();

      // Trigger 415
      const badRes = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'text/html' },
        body: validLoginPayload,
      });
      expect(badRes.status).toBe(415);

      // Subsequent health check succeeds
      const healthRes = await fetch(`${url}/health`);
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: 'ok' });

      // Subsequent valid login succeeds
      const validRes = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: validLoginPayload,
      });
      expect(validRes.status).toBe(200);
    });
  });
});
