import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { parseRedisUrl, type RedisUrlParts } from '../src/index.js';

describe('CFG-5 — parseRedisUrl', () => {
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  describe('Requirement 1 & 2: Valid Redis connection URLs and parsing', () => {
    it('parses a basic standard redis URL with host and port', () => {
      const url = 'redis://localhost:6379';
      const result = parseRedisUrl(url);

      const parts: RedisUrlParts = expectOk(result);
      expect(parts.scheme).toBe('redis');
      expect(parts.host).toBe('localhost');
      expect(parts.port).toBe(6379);
      expect(typeof parts.port).toBe('number');
      expect(parts.db).toBeUndefined();
      expect(parts.username).toBeUndefined();
      expect(parts.params).toEqual({});
    });

    it('defaults port to 6379 when port is omitted in URL', () => {
      const urls = [
        'redis://redis-server',
        'rediss://redis-server',
        'redis://redis-server/',
      ];

      for (const url of urls) {
        const result = parseRedisUrl(url);
        const val = expectOk(result);
        expect(val.port).toBe(6379);
        expect(typeof val.port).toBe('number');
      }
    });

    it('accepts rediss scheme as valid', () => {
      const url = 'rediss://secure-cache.internal:6380/1';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.scheme).toBe('rediss');
      expect(val.host).toBe('secure-cache.internal');
      expect(val.port).toBe(6380);
      expect(val.db).toBe(1);
    });

    it('handles schemes case-insensitively (normalizing to lowercase)', () => {
      const urls = ['REDIS://myhost:6379', 'Rediss://myhost:6380/0'];
      for (const url of urls) {
        const result = parseRedisUrl(url);
        const val = expectOk(result);
        expect(val.scheme).toMatch(/^redis|rediss$/);
      }
    });

    it('parses custom valid port numbers', () => {
      const ports = [1, 80, 443, 6380, 16379, 65535];
      for (const port of ports) {
        const result = parseRedisUrl(`redis://cache.lan:${port}`);
        const val = expectOk(result);
        expect(val.port).toBe(port);
        expect(typeof val.port).toBe('number');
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
        const val = expectOk(result);
        expect(val.db).toBe(expectedDb);
        expect(typeof val.db).toBe('number');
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
        const val = expectOk(result);
        expect(val.db).toBeUndefined();
      }
    });

    it('parses ACL username when provided', () => {
      const url = 'redis://alice@redis.lan:6379/0';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.username).toBe('alice');
      expect(val.host).toBe('redis.lan');
    });

    it('parses ACL username when both username and password are provided', () => {
      const url = 'redis://krona_worker:s3cr3t@redis.lan:6379/2';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.username).toBe('krona_worker');
      expect(val.host).toBe('redis.lan');
      expect(val.db).toBe(2);
    });

    it('leaves username undefined when only password or no userinfo is provided', () => {
      const urls = [
        'redis://:mypassword@localhost:6379/0',
        'redis://@localhost:6379/0',
        'redis://localhost:6379/0',
      ];

      for (const url of urls) {
        const result = parseRedisUrl(url);
        const val = expectOk(result);
        expect(val.username).toBeUndefined();
      }
    });

    it('handles percent-encoded usernames', () => {
      const url = 'redis://user%40example.com:p%40ss@localhost:6379/0';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.username).toBe('user@example.com');
    });

    it('parses query parameters into params record with db path', () => {
      const url = 'redis://redis-node:6379/0?family=4&timeout=3000&maxRetriesPerRequest=3';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.db).toBe(0);
      expect(val.params).toEqual({
        family: '4',
        timeout: '3000',
        maxRetriesPerRequest: '3',
      });
    });

    it('handles query parameters with percent-encoded values', () => {
      const url = 'redis://host:6379?clientName=krona%20service&connectionName=worker%231';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.params).toEqual({
        clientName: 'krona service',
        connectionName: 'worker#1',
      });
    });

    it('returns empty params object when no query string is provided', () => {
      const url = 'redis://localhost:6379/0';
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.params).toEqual({});
    });

    it('handles IPv4 and IPv6 hostnames', () => {
      const ipv4Url = 'redis://127.0.0.1:6379/0';
      const r4 = parseRedisUrl(ipv4Url);
      const v4 = expectOk(r4);
      expect(v4.host).toBe('127.0.0.1');

      const ipv6Url = 'redis://[::1]:6379/0';
      const r6 = parseRedisUrl(ipv6Url);
      const v6 = expectOk(r6);
      expect(v6.host).toMatch(/^(::1|\[::1\])$/);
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

        const parts = expectOk(result) as unknown as Record<string, unknown>;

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
    });

    it('safely handles passwords with special unescaped characters without leaking secrets', () => {
      const rawSecret = 'complex:p@ss#word?token';
      const url = `redis://krona_worker:${encodeURIComponent(rawSecret)}@myredis:6379/1`;
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.username).toBe('krona_worker');
      expect(val.host).toBe('myredis');
      expect(val.port).toBe(6379);
      expect(val.db).toBe(1);

      const serialized = JSON.stringify(val);
      expect(serialized).not.toContain(rawSecret);
    });

    it('filters password/pass/pwd keys out of params query parameters case-insensitively', () => {
      const secrets = ['secretPass1', 'secretPass2', 'secretPass3', 'secretPass4'];
      const url = `redis://localhost:6379/0?password=${secrets[0]}&PASS=${secrets[1]}&pwd=${secrets[2]}&Password=${secrets[3]}&allowedKey=safeValue`;
      const result = parseRedisUrl(url);

      const val = expectOk(result);
      expect(val.params).toEqual({
        allowedKey: 'safeValue',
      });
      expect('password' in val.params).toBe(false);
      expect('pass' in val.params).toBe(false);
      expect('pwd' in val.params).toBe(false);
      expect('PASS' in val.params).toBe(false);
      expect('Password' in val.params).toBe(false);

      const serialized = JSON.stringify(val);
      for (const secret of secrets) {
        expect(serialized).not.toContain(secret);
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

        const error = expectError(result);

        // Error message must not contain secret
        expect(error.message).not.toContain(secret);

        // Error serialized JSON must not contain secret
        const serializedError = JSON.stringify(error);
        expect(serializedError).not.toContain(secret);

        // Error string representation must not contain secret
        expect(String(error)).not.toContain(secret);

        // Any error properties must not contain secret
        const errRecord = error as unknown as Record<string, unknown>;
        for (const key of Object.keys(errRecord)) {
          expect(String(errRecord[key])).not.toContain(secret);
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
        const error = expectError(result);
        const details = error.details as Record<string, unknown> | undefined;
        const errRecord = error as unknown as Record<string, unknown>;
        const field = details?.field ?? errRecord.field;
        const reason = details?.reason ?? errRecord.reason;
        expect(field).toBe('scheme');
        expect(reason).toBe('invalid_scheme');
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
        const error = expectError(result);
        const details = error.details as Record<string, unknown> | undefined;
        const errRecord = error as unknown as Record<string, unknown>;
        const field = details?.field ?? errRecord.field;
        expect(field).toBe('host');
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
        const error = expectError(result);
        const details = error.details as Record<string, unknown> | undefined;
        const errRecord = error as unknown as Record<string, unknown>;
        const field = details?.field ?? errRecord.field;
        const reason = details?.reason ?? errRecord.reason;
        expect(field).toBe('port');
        expect(reason).toBe('invalid_port');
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
        const error = expectError(result);
        const details = error.details as Record<string, unknown> | undefined;
        const errRecord = error as unknown as Record<string, unknown>;
        const field = details?.field ?? errRecord.field;
        const reason = details?.reason ?? errRecord.reason;
        expect(field).toBe('db');
        expect(reason).toBe('invalid_db');
      }
    });

    it('does not reflect raw input URL in ValidationError (only field and reason codes)', () => {
      const rawInput = 'redis://custom-secret-domain-not-to-leak:999999/0';
      const result = parseRedisUrl(rawInput);

      const error = expectError(result);
      expect(error.message).not.toContain('custom-secret-domain-not-to-leak');
      expect(JSON.stringify(error)).not.toContain('custom-secret-domain-not-to-leak');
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
        expectError(result);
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
        expectError(result);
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

      const val1 = expectOk(res1);
      const val2 = expectOk(res2);
      expect(val1).toEqual(val2);
      expect(val1).not.toBe(val2);
      expect(val1.params).not.toBe(val2.params);
    });

    it('does not depend on process.env or environment variables', () => {
      const url = 'redis://mycache:6379/1';
      const before = parseRedisUrl(url);
      const beforeVal = expectOk(before);

      const oldEnv = { ...process.env };
      try {
        process.env.REDIS_URL = 'redis://otherhost:6379/9';
        process.env.REDIS_HOST = 'otherhost';
        process.env.REDIS_PORT = '9999';

        const after = parseRedisUrl(url);
        const afterVal = expectOk(after);
        expect(beforeVal).toEqual(afterVal);
      } finally {
        process.env = oldEnv;
      }
    });
  });
});
