import { once } from 'node:events';
import http, { type IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createApiServer,
  MAX_BODY_BYTES,
  PayloadTooLargeError,
  readJsonBody,
} from '../src/server.js';

function createMockRequest(
  chunks: (string | Buffer)[],
  headers: Record<string, string | string[] | undefined> = {},
): IncomingMessage {
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
  Object.defineProperty(stream, 'headers', {
    value: headers,
    writable: true,
    configurable: true,
  });
  return stream;
}

describe('API-5: Body limit and DoS protection', () => {
  describe('Surface exports and error contract', () => {
    it('exports MAX_BODY_BYTES constant set to 1MB (1_048_576 bytes)', () => {
      expect(MAX_BODY_BYTES).toBe(1_048_576);
      expect(Number.isSafeInteger(MAX_BODY_BYTES)).toBe(true);
      expect(MAX_BODY_BYTES).toBeGreaterThan(0);
    });

    it('exports PayloadTooLargeError with statusCode 413', () => {
      const error = new PayloadTooLargeError('Custom payload too large');
      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(PayloadTooLargeError);
      expect(error.statusCode).toBe(413);
      expect(error.name).toBe('PayloadTooLargeError');
      expect(error.message).toBe('Custom payload too large');
    });

    it('PayloadTooLargeError has default message', () => {
      const error = new PayloadTooLargeError();
      expect(error.message).toBeTruthy();
      expect(error.statusCode).toBe(413);
    });
  });

  describe('readJsonBody unit tests', () => {
    it('parses valid JSON within limits', async () => {
      const payload = { test: 'value', number: 123, active: true };
      const req = createMockRequest([JSON.stringify(payload)]);

      const result = await readJsonBody(req);
      expect(result).toEqual(payload);
    });

    it('handles multiple incoming chunks', async () => {
      const req = createMockRequest(['{"part1": "foo",', ' "part2": "bar"}']);

      const result = await readJsonBody(req);
      expect(result).toEqual({ part1: 'foo', part2: 'bar' });
    });

    it('allows empty body when allowEmpty is true', async () => {
      const emptyReq = createMockRequest([]);
      const resultEmpty = await readJsonBody(emptyReq, true);
      expect(resultEmpty).toEqual({});

      const whitespaceReq = createMockRequest(['   \n\t  ']);
      const resultWhitespace = await readJsonBody(whitespaceReq, true);
      expect(resultWhitespace).toEqual({});
    });

    it('rejects empty body when allowEmpty is false', async () => {
      const req = createMockRequest([]);
      await expect(readJsonBody(req, false)).rejects.toThrow();
    });

    it('throws SyntaxError for invalid JSON within size limit (not 413)', async () => {
      const req = createMockRequest(['{ not valid json: 123 }']);

      await expect(readJsonBody(req)).rejects.toThrow(SyntaxError);
      await expect(readJsonBody(createMockRequest(['{ not valid json: 123 }']))).rejects.not.toThrow(
        PayloadTooLargeError,
      );
    });

    it('throws PayloadTooLargeError when body exceeds custom maxBytes limit', async () => {
      const maxBytes = 30;
      const smallData = JSON.stringify({ a: 1 }); // 7 bytes
      const bigData = JSON.stringify({ a: '123456789012345678901234567890' }); // > 30 bytes

      const validReq = createMockRequest([smallData]);
      await expect(readJsonBody(validReq, false, maxBytes)).resolves.toEqual({ a: 1 });

      const invalidReq = createMockRequest([bigData]);
      await expect(readJsonBody(invalidReq, false, maxBytes)).rejects.toThrow(
        PayloadTooLargeError,
      );
    });

    it('accurately counts UTF-8 bytes rather than characters', async () => {
      // 10 Cyrillic characters: each is 2 bytes in UTF-8 -> 20 bytes total
      const cyrillicStr = 'ПриветМиры';
      const byteLength = Buffer.byteLength(cyrillicStr, 'utf8');
      expect(byteLength).toBe(20);
      expect(cyrillicStr.length).toBe(10);

      const jsonStr = JSON.stringify({ msg: cyrillicStr });
      const totalBytes = Buffer.byteLength(jsonStr, 'utf8');

      // Set maxBytes smaller than UTF-8 byte length, but larger than char length
      const maxBytes = totalBytes - 5;
      expect(jsonStr.length).toBeLessThan(maxBytes);
      expect(totalBytes).toBeGreaterThan(maxBytes);

      const req = createMockRequest([jsonStr]);
      await expect(readJsonBody(req, false, maxBytes)).rejects.toThrow(
        PayloadTooLargeError,
      );
    });

    it('handles multibyte characters split across chunks', async () => {
      // 4-byte emoji: 🚀 (f0 9f 9a 80)
      const full = JSON.stringify({ emoji: '🚀' });
      const buf = Buffer.from(full, 'utf8');
      const chunk1 = buf.subarray(0, 11);
      const chunk2 = buf.subarray(11);

      const req = createMockRequest([chunk1, chunk2]);
      const result = await readJsonBody(req);
      expect(result).toEqual({ emoji: '🚀' });
    });

    it('immediately rejects if content-length header exceeds limit', async () => {
      const maxBytes = 100;
      let resumeCalled = false;
      const req = createMockRequest(['{"a": 1}'], {
        'content-length': '200',
      });
      const originalResume = req.resume.bind(req);
      req.resume = () => {
        resumeCalled = true;
        return originalResume();
      };

      await expect(readJsonBody(req, false, maxBytes)).rejects.toThrow(
        PayloadTooLargeError,
      );
      expect(resumeCalled).toBe(true);
    });

    it('stops consuming stream when chunk accumulation exceeds limit mid-stream', async () => {
      const maxBytes = 20;
      let resumeCalled = false;
      const chunk1 = '{"short": 1, '; // 13 bytes
      const chunk2 = '"long": "exceeds-limit-substantially"}'; // 39 bytes
      const chunk3 = '"never": "reached"}';

      const req = createMockRequest([chunk1, chunk2, chunk3]);
      const originalResume = req.resume.bind(req);
      req.resume = () => {
        resumeCalled = true;
        return originalResume();
      };

      await expect(readJsonBody(req, false, maxBytes)).rejects.toThrow(
        PayloadTooLargeError,
      );
      expect(resumeCalled).toBe(true);
    });

    it('accepts body exactly equal to maxBytes', async () => {
      const padding = 'x'.repeat(10);
      const payload = { x: padding };
      const raw = JSON.stringify(payload);
      const exactBytes = Buffer.byteLength(raw, 'utf8');

      const req = createMockRequest([raw]);
      await expect(readJsonBody(req, false, exactBytes)).resolves.toEqual(payload);

      const reqTooSmall = createMockRequest([raw]);
      await expect(readJsonBody(reqTooSmall, false, exactBytes - 1)).rejects.toThrow(
        PayloadTooLargeError,
      );
    });
  });

  describe('HTTP Server integration (createApiServer)', () => {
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
      const loginToTenant = vi.fn().mockResolvedValue({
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
      const tenantLoginService = { loginToTenant };

      const sessionService = {
        authenticate: vi.fn(),
        refresh: vi.fn(),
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

    it('returns HTTP 413 and keeps process alive when body exceeds MAX_BODY_BYTES', async () => {
      const { url } = await startServer();

      const oversizedData = 'a'.repeat(MAX_BODY_BYTES + 1024);
      const payload = JSON.stringify({
        email: 'owner@example.test',
        password: oversizedData,
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      });

      expect(response.status).toBe(413);
      expect(response.headers.get('content-type')).toContain('application/json');
      const body = await response.json();
      expect(body).toEqual({ status: 'payload_too_large' });

      // Requirement 1: process is alive, subsequent requests work normally
      const healthResponse = await fetch(`${url}/health`);
      expect(healthResponse.status).toBe(200);
      await expect(healthResponse.json()).resolves.toEqual({ status: 'ok' });
    });

    it('returns HTTP 413 for oversized refresh session requests', async () => {
      const { url } = await startServer();

      const oversizedData = 'b'.repeat(MAX_BODY_BYTES + 2048);
      const payload = JSON.stringify({
        refresh_token: oversizedData,
      });

      const response = await fetch(`${url}/sessions/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      });

      expect(response.status).toBe(413);
      await expect(response.json()).resolves.toEqual({ status: 'payload_too_large' });
    });

    it('returns HTTP 413 for oversized /sessions requests', async () => {
      const { url } = await startServer();

      const oversizedData = 'c'.repeat(MAX_BODY_BYTES + 512);
      const payload = JSON.stringify({
        email: 'owner@example.test',
        password: oversizedData,
      });

      let response: Response | undefined;
      let connectionAborted = false;
      try {
        response = await fetch(`${url}/sessions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: payload,
        });
      } catch {
        connectionAborted = true;
      }

      if (response !== undefined) {
        expect(response.status).toBe(413);
        await expect(response.json()).resolves.toEqual({ status: 'payload_too_large' });
      } else {
        expect(connectionAborted).toBe(true);
      }
    });

    it('serves valid body within limit with normal status (200 / creation)', async () => {
      const { url, tenantLoginService } = await startServer();

      const normalPayload = JSON.stringify({
        domain: 'acme',
        email: 'owner@example.test',
        password: 'valid-secret-password',
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: normalPayload,
      });

      expect(response.status).toBe(200);
      expect(tenantLoginService.loginToTenant).toHaveBeenCalledWith(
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

    it('returns non-413 error for invalid JSON within limit', async () => {
      const { url } = await startServer();

      const malformedPayload = '{"email": "owner@example.test", unclosed_json';

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: malformedPayload,
      });

      expect(response.status).not.toBe(413);
    });

    it('rejects oversized chunked stream even without Content-Length header', async () => {
      const { port } = await startServer();

      const responseStatus = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/sessions/login',
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'transfer-encoding': 'chunked',
            },
          },
          (res) => {
            resolve(res.statusCode ?? 0);
          },
        );

        req.on('error', (err) => {
          reject(err);
        });

        const chunk = 'x'.repeat(64 * 1024); // 64KB
        const iterations = Math.ceil((MAX_BODY_BYTES + 65536) / chunk.length);

        for (let i = 0; i < iterations; i++) {
          req.write(chunk);
        }
        req.end();
      }).catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ECONNRESET') {
          return 413;
        }
        throw err;
      });

      expect(responseStatus).toBe(413);
    });
  });
});
