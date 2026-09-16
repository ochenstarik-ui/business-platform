import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createApiServer,
  parseTrustedProxies,
  sourceAddress,
  TRUSTED_PROXY_IPS_ENV,
  trustedProxiesFromEnvironment,
} from '../src/index.js';
import { sourceAddress as serverSourceAddress } from '../src/server.js';
import { sourceAddress as trustedProxySourceAddress } from '../src/trusted-proxy.js';

function createMockRequest(options: {
  remoteAddress?: string;
  headers?: Record<string, string | string[] | undefined>;
}): IncomingMessage {
  return {
    socket: {
      remoteAddress: options.remoteAddress,
    },
    headers: options.headers ?? {},
  } as unknown as IncomingMessage;
}

describe('FND-API-49: Source address determination and trusted proxies', () => {
  describe('Surface and signatures', () => {
    it('exports TRUSTED_PROXY_IPS_ENV constant with expected name', () => {
      expect(typeof TRUSTED_PROXY_IPS_ENV).toBe('string');
      expect(TRUSTED_PROXY_IPS_ENV).toBe('TRUSTED_PROXY_IPS');
    });

    it('exports parseTrustedProxies as a function', () => {
      expect(typeof parseTrustedProxies).toBe('function');
    });

    it('exports trustedProxiesFromEnvironment as a function', () => {
      expect(typeof trustedProxiesFromEnvironment).toBe('function');
    });

    it('exports sourceAddress as a function from index, server, and trusted-proxy', () => {
      expect(typeof sourceAddress).toBe('function');
      expect(typeof serverSourceAddress).toBe('function');
      expect(typeof trustedProxySourceAddress).toBe('function');
    });
  });

  describe('parseTrustedProxies unit specification (Requirement 1)', () => {
    it('returns an empty Set for undefined, null, empty string, and whitespace-only strings', () => {
      const inputs = [undefined, null, '', '   ', '\t', '\n', '\r\n', '  \t  \n  '];
      for (const input of inputs) {
        const result = parseTrustedProxies(input);
        expect(result instanceof Set).toBe(true);
        expect(result.size).toBe(0);
      }
    });

    it('returns an empty Set without throwing for non-string inputs (safe startup config)', () => {
      const nonStrings = [
        12345,
        0,
        true,
        false,
        {},
        [],
        ['10.0.0.1'],
        Symbol('test'),
        () => '10.0.0.1',
      ];
      for (const input of nonStrings) {
        expect(() => parseTrustedProxies(input)).not.toThrow();
        const result = parseTrustedProxies(input);
        expect(result instanceof Set).toBe(true);
        expect(result.size).toBe(0);
      }
    });

    it('parses a single IP address and trims whitespace', () => {
      const result = parseTrustedProxies('  10.0.0.1  ');
      expect(result.size).toBe(1);
      expect(result.has('10.0.0.1')).toBe(true);
      expect(Array.from(result)).toEqual(['10.0.0.1']);
    });

    it('parses comma-separated IP list with varied whitespace and trims elements', () => {
      const result = parseTrustedProxies('  192.168.1.1 , 10.0.0.1  ,  172.16.0.1 ');
      expect(result.size).toBe(3);
      expect(result.has('192.168.1.1')).toBe(true);
      expect(result.has('10.0.0.1')).toBe(true);
      expect(result.has('172.16.0.1')).toBe(true);
    });

    it('parses IPv6 addresses including loopback and bracketed formats', () => {
      const result = parseTrustedProxies('::1, 2001:db8::1, fe80::1');
      expect(result.size).toBe(3);
      expect(result.has('::1')).toBe(true);
      expect(result.has('2001:db8::1')).toBe(true);
      expect(result.has('fe80::1')).toBe(true);
    });

    it('deduplicates repeating IP addresses', () => {
      const result = parseTrustedProxies('10.0.0.1, 10.0.0.2, 10.0.0.1, 10.0.0.2');
      expect(result.size).toBe(2);
      expect(result.has('10.0.0.1')).toBe(true);
      expect(result.has('10.0.0.2')).toBe(true);
    });

    it('discards empty and whitespace-only elements and NEVER includes empty string', () => {
      const result = parseTrustedProxies(',10.0.0.1,,  ,10.0.0.2, ,,,');
      expect(result.size).toBe(2);
      expect(result.has('')).toBe(false);
      expect(result.has(' ')).toBe(false);
      expect(result.has('10.0.0.1')).toBe(true);
      expect(result.has('10.0.0.2')).toBe(true);
    });

    it('returns empty Set when input contains only commas and spaces', () => {
      const result = parseTrustedProxies(' , , ,   ,  ');
      expect(result.size).toBe(0);
      expect(result.has('')).toBe(false);
    });
  });

  describe('trustedProxiesFromEnvironment unit specification', () => {
    it('reads TRUSTED_PROXY_IPS from passed environment record', () => {
      const env = { [TRUSTED_PROXY_IPS_ENV]: '10.0.0.1, 10.0.0.2' };
      const result = trustedProxiesFromEnvironment(env);
      expect(result.size).toBe(2);
      expect(result.has('10.0.0.1')).toBe(true);
      expect(result.has('10.0.0.2')).toBe(true);
    });

    it('returns empty Set when TRUSTED_PROXY_IPS is missing or empty in passed environment', () => {
      expect(trustedProxiesFromEnvironment({}).size).toBe(0);
      expect(trustedProxiesFromEnvironment({ [TRUSTED_PROXY_IPS_ENV]: '' }).size).toBe(0);
      expect(trustedProxiesFromEnvironment({ [TRUSTED_PROXY_IPS_ENV]: '   ' }).size).toBe(0);
    });

    it('defaults to process.env when no argument is passed', () => {
      const prev = process.env[TRUSTED_PROXY_IPS_ENV];
      try {
        process.env[TRUSTED_PROXY_IPS_ENV] = '192.168.100.1, 192.168.100.2';
        const result = trustedProxiesFromEnvironment();
        expect(result.size).toBe(2);
        expect(result.has('192.168.100.1')).toBe(true);
        expect(result.has('192.168.100.2')).toBe(true);
      } finally {
        if (prev === undefined) {
          delete process.env[TRUSTED_PROXY_IPS_ENV];
        } else {
          process.env[TRUSTED_PROXY_IPS_ENV] = prev;
        }
      }
    });
  });

  describe('sourceAddress unit specification (Requirement 2 & Acceptance Criteria)', () => {
    it('returns "unknown" when socket or remoteAddress is missing, regardless of headers or proxies', () => {
      const reqNoRemote = createMockRequest({
        remoteAddress: undefined,
        headers: { 'x-forwarded-for': '203.0.113.1' },
      });
      const reqNoSocket = {
        socket: undefined,
        headers: { 'x-forwarded-for': '203.0.113.1' },
      } as unknown as IncomingMessage;

      const trusted = new Set(['10.0.0.1', '127.0.0.1']);
      expect(sourceAddress(reqNoRemote, trusted)).toBe('unknown');
      expect(sourceAddress(reqNoSocket, trusted)).toBe('unknown');
      expect(sourceAddress(reqNoRemote)).toBe('unknown');
    });

    it('SAFE BY DEFAULT: ignores X-Forwarded-For when trustedProxies is undefined', () => {
      const req = createMockRequest({
        remoteAddress: '192.168.1.50',
        headers: { 'x-forwarded-for': '203.0.113.1' },
      });
      expect(sourceAddress(req)).toBe('192.168.1.50');
      expect(sourceAddress(req, undefined)).toBe('192.168.1.50');
    });

    it('SAFE BY DEFAULT: ignores X-Forwarded-For when trustedProxies is an empty Set', () => {
      const req = createMockRequest({
        remoteAddress: '192.168.1.50',
        headers: { 'x-forwarded-for': '203.0.113.1' },
      });
      expect(sourceAddress(req, new Set())).toBe('192.168.1.50');
    });

    it('MUTATION 1: ignores header completely when socket remoteAddress is NOT in trustedProxies', () => {
      const trusted = new Set(['10.0.0.1', '10.0.0.2']);
      const untrustedClient = createMockRequest({
        remoteAddress: '198.51.100.7',
        headers: { 'x-forwarded-for': '203.0.113.195' },
      });
      expect(sourceAddress(untrustedClient, trusted)).toBe('198.51.100.7');

      const spoofingTrustedIpInHeader = createMockRequest({
        remoteAddress: '198.51.100.7',
        headers: { 'x-forwarded-for': '10.0.0.1' },
      });
      expect(sourceAddress(spoofingTrustedIpInHeader, trusted)).toBe('198.51.100.7');
    });

    it('returns connection address when trusted connection has no x-forwarded-for header', () => {
      const trusted = new Set(['10.0.0.1']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: {},
      });
      expect(sourceAddress(req, trusted)).toBe('10.0.0.1');
    });

    it('returns connection address when x-forwarded-for is empty, whitespace, or commas-only', () => {
      const trusted = new Set(['10.0.0.1']);
      const emptyReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '' },
      });
      const spaceReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '   \t  ' },
      });
      const commaReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': ' , ,  , ' },
      });
      expect(sourceAddress(emptyReq, trusted)).toBe('10.0.0.1');
      expect(sourceAddress(spaceReq, trusted)).toBe('10.0.0.1');
      expect(sourceAddress(commaReq, trusted)).toBe('10.0.0.1');
    });

    it('returns connection address when x-forwarded-for is not a string (e.g. array or unexpected type)', () => {
      const trusted = new Set(['10.0.0.1']);
      const arrayReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': ['203.0.113.1', '203.0.113.2'] },
      });
      const objReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': {} as unknown as string },
      });
      const numReq = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': 12345 as unknown as string },
      });
      expect(sourceAddress(arrayReq, trusted)).toBe('10.0.0.1');
      expect(sourceAddress(objReq, trusted)).toBe('10.0.0.1');
      expect(sourceAddress(numReq, trusted)).toBe('10.0.0.1');
    });

    it('extracts client IP when trusted connection forwards a single address', () => {
      const trusted = new Set(['10.0.0.1']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '  203.0.113.199  ' },
      });
      expect(sourceAddress(req, trusted)).toBe('203.0.113.199');
    });

    it('MUTATION 2: picks LAST untrusted element instead of first element (client spoofing protection)', () => {
      const trusted = new Set(['10.0.0.1']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '1.1.1.1, 203.0.113.199' },
      });
      // 1.1.1.1 is spoofed by attacker, 203.0.113.199 is real client connecting to 10.0.0.1.
      // Moving right to left, the last untrusted address is 203.0.113.199, NOT 1.1.1.1.
      expect(sourceAddress(req, trusted)).toBe('203.0.113.199');
    });

    it('MUTATION 3: traverses right-to-left skipping all intermediate trusted proxies', () => {
      const trusted = new Set(['10.0.0.1', '10.0.0.2', '10.0.0.3']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '203.0.113.1, 10.0.0.3, 10.0.0.2' },
      });
      // Rightmost 10.0.0.2 is trusted -> skip
      // Next 10.0.0.3 is trusted -> skip
      // Next 203.0.113.1 is not trusted -> return 203.0.113.1
      expect(sourceAddress(req, trusted)).toBe('203.0.113.1');
    });

    it('correctly handles multi-hop chain with spoofed header + untrusted client + intermediate trusted proxies', () => {
      const trusted = new Set(['10.0.0.1', '172.16.0.5', '172.16.0.6']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': 'spoofed.victim.ip, 198.51.100.42, 172.16.0.6, 172.16.0.5' },
      });
      // Skips 172.16.0.5 and 172.16.0.6, picks 198.51.100.42 (not spoofed.victim.ip).
      expect(sourceAddress(req, trusted)).toBe('198.51.100.42');
    });

    it('returns connection address when all addresses in the forwarded chain are trusted proxies', () => {
      const trusted = new Set(['10.0.0.1', '10.0.0.2', '10.0.0.3']);
      const req = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '10.0.0.3, 10.0.0.2' },
      });
      expect(sourceAddress(req, trusted)).toBe('10.0.0.1');
    });

    it('MUTATION 4: empty string is not treated as trusted and empty elements are ignored', () => {
      const trusted = new Set(['10.0.0.1', '10.0.0.2']);
      const reqWithEmptyTokens = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': '203.0.113.1,  ,  10.0.0.2' },
      });
      expect(sourceAddress(reqWithEmptyTokens, trusted)).toBe('203.0.113.1');

      const reqWithOnlyEmptyAndTrusted = createMockRequest({
        remoteAddress: '10.0.0.1',
        headers: { 'x-forwarded-for': ' , , 10.0.0.2' },
      });
      expect(sourceAddress(reqWithOnlyEmptyAndTrusted, trusted)).toBe('10.0.0.1');
    });

    it('correctly handles IPv6 addresses in trusted proxies and forwarded headers', () => {
      const trusted = new Set(['::1', '2001:db8:85a3::8a2e:370:7334']);
      const req = createMockRequest({
        remoteAddress: '::1',
        headers: { 'x-forwarded-for': '2001:db8::cafe, 2001:db8:85a3::8a2e:370:7334' },
      });
      expect(sourceAddress(req, trusted)).toBe('2001:db8::cafe');
    });
  });

  describe('createApiServer HTTP integration (sourceAddress wiring)', () => {
    const servers: ReturnType<typeof createApiServer>[] = [];

    afterEach(async () => {
      await Promise.all(
        servers.splice(0).map((server) => {
          server.closeAllConnections();
          return new Promise<void>((resolve) => server.close(() => resolve()));
        }),
      );
    });

    async function startServer(
      optionsOverrides?: Partial<Parameters<typeof createApiServer>[0]>,
    ): Promise<{
      url: string;
      mockLoginToTenant: ReturnType<typeof vi.fn>;
    }> {
      const mockLoginToTenant = vi.fn().mockResolvedValue({
        user: {
          id: '01J00000000000000000000001',
          email: 'owner@example.test',
          name: 'owner',
          role: 'owner',
          tenantId: '01J00000000000000000000000',
          permissions: ['context:read'],
        },
        tokens: {
          accessToken: 'test-access-token',
          refreshToken: 'test-refresh-token',
          accessExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
          refreshExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });

      const server = createApiServer({
        readinessCheck: async () => ({ postgres: true, redis: true }),
        tenantLoginService: { loginToTenant: mockLoginToTenant },
        ...optionsOverrides,
      });

      servers.push(server);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const addr = server.address();
      if (addr === null || typeof addr === 'string') {
        throw new Error('Expected TCP address');
      }
      return {
        url: `http://127.0.0.1:${addr.port}`,
        mockLoginToTenant,
      };
    }

    it('ignores X-Forwarded-For by default when server has no trusted proxies configured', async () => {
      const { url, mockLoginToTenant } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.1',
        },
        body: JSON.stringify({
          domain: 'sushi-gedza',
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(200);
      expect(mockLoginToTenant).toHaveBeenCalledOnce();
      const passedSourceAddress = mockLoginToTenant.mock.calls[0][3];
      // Must NOT be 203.0.113.1 (header ignored because connection 127.0.0.1 is not trusted)
      expect(passedSourceAddress).not.toBe('203.0.113.1');
      expect(passedSourceAddress).toMatch(/^(127\.0\.0\.1|::ffff:127\.0\.0\.1|::1)$/);
    });

    it('honors X-Forwarded-For when connection address is in server trustedProxies option', async () => {
      const { url, mockLoginToTenant } = await startServer({
        trustedProxies: new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']),
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.88',
        },
        body: JSON.stringify({
          domain: 'sushi-gedza',
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(200);
      expect(mockLoginToTenant).toHaveBeenCalledOnce();
      expect(mockLoginToTenant.mock.calls[0][3]).toBe('203.0.113.88');
    });

    it('picks the last untrusted IP in chain through server integration with intermediate proxies', async () => {
      const { url, mockLoginToTenant } = await startServer({
        trustedProxies: new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1', '10.0.0.1']),
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': 'spoofed.attacker.ip, 198.51.100.77, 10.0.0.1',
        },
        body: JSON.stringify({
          domain: 'sushi-gedza',
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(200);
      expect(mockLoginToTenant).toHaveBeenCalledOnce();
      // 10.0.0.1 is trusted proxy -> skipped
      // 198.51.100.77 is untrusted -> chosen
      // spoofed.attacker.ip is ignored
      expect(mockLoginToTenant.mock.calls[0][3]).toBe('198.51.100.77');
    });

    it('reads TRUSTED_PROXY_IPS from process.env when trustedProxies option is omitted', async () => {
      const prevEnv = process.env[TRUSTED_PROXY_IPS_ENV];
      try {
        process.env[TRUSTED_PROXY_IPS_ENV] = '127.0.0.1, ::ffff:127.0.0.1, ::1';
        const { url, mockLoginToTenant } = await startServer();

        const response = await fetch(`${url}/sessions/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.99',
          },
          body: JSON.stringify({
            domain: 'sushi-gedza',
            email: 'owner@example.test',
            password: 'secret-password',
          }),
        });

        expect(response.status).toBe(200);
        expect(mockLoginToTenant).toHaveBeenCalledOnce();
        expect(mockLoginToTenant.mock.calls[0][3]).toBe('203.0.113.99');
      } finally {
        if (prevEnv === undefined) {
          delete process.env[TRUSTED_PROXY_IPS_ENV];
        } else {
          process.env[TRUSTED_PROXY_IPS_ENV] = prevEnv;
        }
      }
    });

    it('returns socket address when trusted proxy connection does not send X-Forwarded-For header', async () => {
      const { url, mockLoginToTenant } = await startServer({
        trustedProxies: new Set(['127.0.0.1', '::ffff:127.0.0.1', '::1']),
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          domain: 'sushi-gedza',
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(200);
      expect(mockLoginToTenant).toHaveBeenCalledOnce();
      expect(mockLoginToTenant.mock.calls[0][3]).toMatch(/^(127\.0\.0\.1|::ffff:127\.0\.0\.1|::1)$/);
    });
  });
});
