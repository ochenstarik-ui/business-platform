import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import { parseRedisUrl, type RedisUrlParts } from '../src/index.js';

describe('CFG-5 — parseRedisUrl', () => {
  describe('Requirement 1 & 2: Valid Redis connection URLs and parsing', () => {
    it('parses a basic standard redis URL with host and port', () => {
      const url = 'redis://localhost:6379';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const parts: RedisUrlParts = result.value;
        expect(parts.scheme).toBe('redis');
        expect(parts.host).toBe('localhost');
        expect(parts.port).toBe(6379);
        expect(typeof parts.port).toBe('number');
        expect(parts.db).toBeUndefined();
        expect(parts.username).toBeUndefined();
        expect(parts.params).toEqual({});
      }
    });

    it('defaults port to 6379 when port is omitted in URL', () => {
      const urls = [
        'redis://redis-server',
        'rediss://redis-server',
        'redis://redis-server/',
      ];

      for (const url of urls) {
        const result = parseRedisUrl(url);
        expect(isOk(result), `Failed to parse portless url: ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.port).toBe(6379);
          expect(typeof result.value.port).toBe('number');
        }
      }
    });

    it('accepts rediss scheme as valid', () => {
      const url = 'rediss://secure-cache.internal:6380/1';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.scheme).toBe('rediss');
        expect(result.value.host).toBe('secure-cache.internal');
        expect(result.value.port).toBe(6380);
        expect(result.value.db).toBe(1);
      }
    });

    it('handles schemes case-insensitively (normalizing to lowercase)', () => {
      const urls = ['REDIS://myhost:6379', 'Rediss://myhost:6380/0'];
      for (const url of urls) {
        const result = parseRedisUrl(url);
        expect(isOk(result), `Failed to parse case-insensitive url: ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.scheme).toMatch(/^redis|rediss$/);
        }
      }
    });

    it('parses custom valid port numbers', () => {
      const ports = [1, 80, 443, 6380, 16379, 65535];
      for (const port of ports) {
        const result = parseRedisUrl(`redis://cache.lan:${port}`);
        expect(isOk(result), `Failed for port ${port}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.port).toBe(port);
          expect(typeof result.value.port).toBe('number');
        }
      }
    });

    it('parses database index from path (/0, /15, /255)', () => {
      const testCases = [
        { url: 'redis://host:6379/0', expectedDb: 0 },
        { url: 'redis://host:6379/1', expectedDb: 1 },
        { url: 'redis://host:6379/15', expectedDb: 15 },
        { url: 'rediss://host:6380/3', expectedDb: 3 },
        { url: 'redis://host:6379/255', expectedDb: 255 },
      ];

      for (const { url, expectedDb } of testCases) {
        const result = parseRedisUrl(url);
        expect(isOk(result), `Failed to parse DB index for ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.db).toBe(expectedDb);
          expect(typeof result.value.db).toBe('number');
        }
      }
    });

    it('leaves db undefined when path is omitted or empty slash', () => {
      const urls = [
        'redis://host:6379',
        'redis://host:6379/',
        'rediss://host',
        'rediss://host/',
      ];

      for (const url of urls) {
        const result = parseRedisUrl(url);
        expect(isOk(result), `Failed to parse url: ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.db).toBeUndefined();
        }
      }
    });

    it('parses ACL username when provided', () => {
      const url = 'redis://alice@redis.lan:6379/0';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.username).toBe('alice');
        expect(result.value.host).toBe('redis.lan');
      }
    });

    it('parses ACL username when both username and password are provided', () => {
      const url = 'redis://krona_worker:s3cr3t@redis.lan:6379/2';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.username).toBe('krona_worker');
        expect(result.value.host).toBe('redis.lan');
        expect(result.value.db).toBe(2);
      }
    });

    it('leaves username undefined when only password or no userinfo is provided', () => {
      const urls = [
        'redis://:mypassword@localhost:6379/0',
        'redis://@localhost:6379/0',
        'redis://localhost:6379/0',
      ];

      for (const url of urls) {
        const result = parseRedisUrl(url);
        expect(isOk(result), `Failed for url: ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.username).toBeUndefined();
        }
      }
    });

    it('handles percent-encoded usernames', () => {
      const url = 'redis://user%40example.com:p%40ss@localhost:6379/0';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.username).toBe('user@example.com');
      }
    });

    it('parses query parameters into params record with db path', () => {
      const url = 'redis://redis-node:6379/0?family=4&timeout=3000&maxRetriesPerRequest=3';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.db).toBe(0);
        expect(result.value.params).toEqual({
          family: '4',
          timeout: '3000',
          maxRetriesPerRequest: '3',
        });
      }
    });

    it('handles query parameters with percent-encoded values', () => {
      const url = 'redis://host:6379?clientName=krona%20service&connectionName=worker%231';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({
          clientName: 'krona service',
          connectionName: 'worker#1',
        });
      }
    });

    it('returns empty params object when no query string is provided', () => {
      const url = 'redis://localhost:6379/0';
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({});
      }
    });

    it('handles IPv4 and IPv6 hostnames', () => {
      const ipv4Url = 'redis://127.0.0.1:6379/0';
      const r4 = parseRedisUrl(ipv4Url);
      expect(isOk(r4)).toBe(true);
      if (isOk(r4)) {
        expect(r4.value.host).toBe('127.0.0.1');
      }

      const ipv6Url = 'redis://[::1]:6379/0';
      const r6 = parseRedisUrl(ipv6Url);
      expect(isOk(r6)).toBe(true);
      if (isOk(r6)) {
        expect(r6.value.host).toMatch(/^(::1|\[::1\])$/);
      }
    });
  });

  describe('Requirement 4: Password security and secret leak prevention', () => {
    const SECRET_PASSWORDS = [
      'very-secret-redis-auth-token',
      'p@$$w0rd!#%^&*()_+=~`',
      'P@ss:w#rd/?!$@special',
    ];

    it('never includes password in RedisUrlParts keys or values', () => {
      for (const secret of SECRET_PASSWORDS) {
        const url = `redis://default:${encodeURIComponent(secret)}@redis-prod:6379/0?clientName=app`;
        const result = parseRedisUrl(url);

        expect(isOk(result), `Failed to parse url with secret: ${url}`).toBe(true);
        if (isOk(result)) {
          const parts = result.value as unknown as Record<string, unknown>;

          // Explicit key checks
          expect('password' in parts).toBe(false);
          expect('pass' in parts).toBe(false);
          expect('passwd' in parts).toBe(false);

          // Values must not contain secret
          for (const key of Object.keys(parts)) {
            expect(parts[key]).not.toBe(secret);
          }

          // Full JSON serialization check
          const serialized = JSON.stringify(parts);
          expect(serialized).not.toContain(secret);
        }
      }
    });

    it('safely handles passwords with special unescaped characters without leaking secrets', () => {
      const rawSecret = 'complex:p@ss#word?token';
      const url = `redis://krona_worker:${encodeURIComponent(rawSecret)}@myredis:6379/1`;
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.username).toBe('krona_worker');
        expect(result.value.host).toBe('myredis');
        expect(result.value.port).toBe(6379);
        expect(result.value.db).toBe(1);

        const serialized = JSON.stringify(result.value);
        expect(serialized).not.toContain(rawSecret);
      }
    });

    it('filters password/pass/pwd keys out of params query parameters case-insensitively', () => {
      const secrets = ['secretPass1', 'secretPass2', 'secretPass3', 'secretPass4'];
      const url = `redis://localhost:6379/0?password=${secrets[0]}&PASS=${secrets[1]}&pwd=${secrets[2]}&Password=${secrets[3]}&allowedKey=safeValue`;
      const result = parseRedisUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({
          allowedKey: 'safeValue',
        });
        expect('password' in result.value.params).toBe(false);
        expect('pass' in result.value.params).toBe(false);
        expect('pwd' in result.value.params).toBe(false);
        expect('PASS' in result.value.params).toBe(false);
        expect('Password' in result.value.params).toBe(false);

        const serialized = JSON.stringify(result.value);
        for (const secret of secrets) {
          expect(serialized).not.toContain(secret);
        }
      }
    });

    it('never leaks password into ValidationError on invalid URLs', () => {
      const secret = 'TopSecretRedisAuth999!';
      const invalidUrlsWithSecret = [
        `redis://user:${encodeURIComponent(secret)}@:6379/0`, // missing host
        `redis://user:${encodeURIComponent(secret)}@myhost:invalid_port/0`, // invalid port
        `redis://user:${encodeURIComponent(secret)}@myhost:999999/0`, // out of range port
        `redis://user:${encodeURIComponent(secret)}@myhost:6379/-1`, // negative db
        `redis://user:${encodeURIComponent(secret)}@myhost:6379/invalid_db`, // non-numeric db
        `postgres://user:${encodeURIComponent(secret)}@myhost:6379/0`, // invalid scheme
        `http://user:${encodeURIComponent(secret)}@myhost:6379/0`, // invalid scheme
        `redis://user:${encodeURIComponent(secret)}@myhost:6379/0?%ZZ`, // malformed query
      ];

      for (const invalidUrl of invalidUrlsWithSecret) {
        const result = parseRedisUrl(invalidUrl);

        expect(isErr(result), `Expected failure for: ${invalidUrl}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);

          // Error message must not contain secret
          expect(result.error.message).not.toContain(secret);

          // Error serialized JSON must not contain secret
          const serializedError = JSON.stringify(result.error);
          expect(serializedError).not.toContain(secret);

          // Error string representation must not contain secret
          expect(String(result.error)).not.toContain(secret);

          // Any error properties must not contain secret
          const errRecord = result.error as unknown as Record<string, unknown>;
          for (const key of Object.keys(errRecord)) {
            expect(String(errRecord[key])).not.toContain(secret);
          }
        }
      }
    });
  });

  describe('Requirement 1, 2, 3, 5: Validation errors and error codes', () => {
    it('returns ValidationError with { field: "scheme", reason: "invalid_scheme" } for invalid schemes', () => {
      const invalidSchemeUrls = [
        'postgres://localhost:6379/0',
        'postgresql://localhost:6379/0',
        'mysql://localhost:6379/0',
        'http://localhost:6379/0',
        'https://localhost:6379/0',
        'valkey://localhost:6379/0',
        'memcached://localhost:6379/0',
        'tcp://localhost:6379/0',
        'redissql://localhost:6379/0',
      ];

      for (const url of invalidSchemeUrls) {
        const result = parseRedisUrl(url);
        expect(isErr(result), `Expected invalid scheme error for: ${url}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          const details = result.error.details as Record<string, unknown> | undefined;
          const errRecord = result.error as unknown as Record<string, unknown>;
          const field = details?.field ?? errRecord.field;
          const reason = details?.reason ?? errRecord.reason;
          expect(field).toBe('scheme');
          expect(reason).toBe('invalid_scheme');
        }
      }
    });

    it('returns ValidationError for missing host', () => {
      const missingHostUrls = [
        'redis:///0',
        'redis://:6379/0',
        'redis://user:pass@/0',
        'redis://@/0',
        'rediss:///1',
        'redis://:6379',
      ];

      for (const url of missingHostUrls) {
        const result = parseRedisUrl(url);
        expect(isErr(result), `Expected missing host error for: ${url}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          const details = result.error.details as Record<string, unknown> | undefined;
          const errRecord = result.error as unknown as Record<string, unknown>;
          const field = details?.field ?? errRecord.field;
          expect(field).toBe('host');
        }
      }
    });

    it('returns ValidationError with reason "invalid_port" for non-numeric or out-of-range ports', () => {
      const invalidPortUrls = [
        'redis://localhost:abc/0',
        'redis://localhost:6379a/0',
        'redis://localhost:63.79/0',
        'redis://localhost:-6379/0',
        'redis://localhost:0/0',
        'redis://localhost:65536/0',
        'redis://localhost:999999/0',
      ];

      for (const url of invalidPortUrls) {
        const result = parseRedisUrl(url);
        expect(isErr(result), `Expected invalid port error for: ${url}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          const details = result.error.details as Record<string, unknown> | undefined;
          const errRecord = result.error as unknown as Record<string, unknown>;
          const field = details?.field ?? errRecord.field;
          const reason = details?.reason ?? errRecord.reason;
          expect(field).toBe('port');
          expect(reason).toBe('invalid_port');
        }
      }
    });

    it('returns ValidationError with reason "invalid_db" for invalid database index in path', () => {
      const invalidDbUrls = [
        'redis://localhost:6379/-1',
        'redis://localhost:6379/abc',
        'redis://localhost:6379/1.5',
        'redis://localhost:6379/0/1',
        'redis://localhost:6379/mydb',
      ];

      for (const url of invalidDbUrls) {
        const result = parseRedisUrl(url);
        expect(isErr(result), `Expected invalid db error for: ${url}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          const details = result.error.details as Record<string, unknown> | undefined;
          const errRecord = result.error as unknown as Record<string, unknown>;
          const field = details?.field ?? errRecord.field;
          const reason = details?.reason ?? errRecord.reason;
          expect(field).toBe('db');
          expect(reason).toBe('invalid_db');
        }
      }
    });

    it('does not reflect raw input URL in ValidationError (only field and reason codes)', () => {
      const rawInput = 'redis://custom-secret-domain-not-to-leak:999999/0';
      const result = parseRedisUrl(rawInput);

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error.message).not.toContain('custom-secret-domain-not-to-leak');
        expect(JSON.stringify(result.error)).not.toContain('custom-secret-domain-not-to-leak');
      }
    });
  });

  describe('Requirement 6: Never throws — returns Result on malformed or non-string inputs', () => {
    it('returns Err(ValidationError) without throwing for completely malformed URL strings', () => {
      const malformedInputs = [
        '',
        '   ',
        'not-a-url',
        'redis://',
        'rediss://',
        '://localhost:6379/0',
        'redis:/localhost:6379/0',
        'redis:localhost:6379/0',
        'redis://[invalid-ipv6/0',
      ];

      for (const input of malformedInputs) {
        expect(() => parseRedisUrl(input)).not.toThrow();
        const result = parseRedisUrl(input);
        expect(isErr(result), `Expected error for malformed input: "${input}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns Err(ValidationError) without throwing for non-string runtime inputs', () => {
      const nonStringInputs = [
        null,
        undefined,
        12345,
        {},
        [],
        true,
      ];

      for (const input of nonStringInputs) {
        expect(() => parseRedisUrl(input as unknown as string)).not.toThrow();
        const result = parseRedisUrl(input as unknown as string);
        expect(isErr(result), `Expected error for non-string input: ${String(input)}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('Server-only module boundary', () => {
    it('is not exported from index.browser.js', async () => {
      const browserModule = await import('../src/index.browser.js');
      expect('parseRedisUrl' in browserModule).toBe(false);
    });
  });

  describe('Purity, determinism, and immutability', () => {
    it('is deterministic: repeated calls with identical input return equal results and distinct objects', () => {
      const url = 'redis://alice:secret@cache.internal:6380/3?timeout=5000&cluster=true';
      const res1 = parseRedisUrl(url);
      const res2 = parseRedisUrl(url);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value).toEqual(res2.value);
        expect(res1.value).not.toBe(res2.value);
        expect(res1.value.params).not.toBe(res2.value.params);
      }
    });

    it('does not depend on process.env or environment variables', () => {
      const url = 'redis://mycache:6379/1';
      const before = parseRedisUrl(url);

      const oldEnv = { ...process.env };
      try {
        process.env.REDIS_URL = 'redis://otherhost:6379/9';
        process.env.REDIS_HOST = 'otherhost';
        process.env.REDIS_PORT = '9999';

        const after = parseRedisUrl(url);
        expect(before).toEqual(after);
      } finally {
        process.env = oldEnv;
      }
    });
  });
});
