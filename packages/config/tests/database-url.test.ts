import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import { parseDatabaseUrl, type DatabaseUrlParts } from '../src/index.js';

describe('CFG-4 — parseDatabaseUrl', () => {
  describe('Requirement 1: Valid PostgreSQL connection URLs and parsing', () => {
    it('parses a full standard URL with user, password, host, port, dbname, and query params', () => {
      const url = 'postgres://user:pass@host:5432/dbname?sslmode=require';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const parts: DatabaseUrlParts = result.value;
        expect(parts.scheme).toBe('postgres');
        expect(parts.host).toBe('host');
        expect(parts.port).toBe(5432);
        expect(typeof parts.port).toBe('number');
        expect(parts.database).toBe('dbname');
        expect(parts.user).toBe('user');
        expect(parts.params).toEqual({ sslmode: 'require' });
      }
    });

    it('accepts postgresql scheme as valid', () => {
      const url = 'postgresql://admin:secret@pg.cluster.internal:5432/orders_prod?sslmode=verify-full';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.scheme).toBe('postgresql');
        expect(result.value.host).toBe('pg.cluster.internal');
        expect(result.value.port).toBe(5432);
        expect(result.value.database).toBe('orders_prod');
        expect(result.value.user).toBe('admin');
        expect(result.value.params).toEqual({ sslmode: 'verify-full' });
      }
    });

    it('defaults port to 5432 when port is omitted in URL', () => {
      const urls = [
        'postgres://app_user:pwd@dbhost/mydb',
        'postgresql://app_user:pwd@dbhost/mydb',
        'postgres://dbhost/mydb',
      ];

      for (const url of urls) {
        const result = parseDatabaseUrl(url);
        expect(isOk(result), `Failed to parse portless url: ${url}`).toBe(true);
        if (isOk(result)) {
          expect(result.value.port).toBe(5432);
          expect(typeof result.value.port).toBe('number');
        }
      }
    });

    it('parses custom non-default port correctly as a number', () => {
      const url = 'postgres://user:pass@host:5433/mydb';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.port).toBe(5433);
        expect(typeof result.value.port).toBe('number');
      }
    });

    it('parses multiple query parameters into params record', () => {
      const url =
        'postgres://svc_account:auth@pg-master.lan:5432/analytics?sslmode=require&connect_timeout=10&application_name=krona_backend';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({
          sslmode: 'require',
          connect_timeout: '10',
          application_name: 'krona_backend',
        });
      }
    });

    it('handles query parameters with percent-encoded values', () => {
      const url = 'postgres://user:pass@host:5432/mydb?search_path=schema1%2Cschema2';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({
          search_path: 'schema1,schema2',
        });
      }
    });

    it('returns empty params object when no query string is provided', () => {
      const url = 'postgres://user:pass@localhost:5432/krona';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.params).toEqual({});
      }
    });

    it('handles URL with user only (no password)', () => {
      const url = 'postgres://readonly_user@db.prod:5432/metrics';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.user).toBe('readonly_user');
        expect(result.value.host).toBe('db.prod');
        expect(result.value.database).toBe('metrics');
      }
    });

    it('handles URL without user or password', () => {
      const url = 'postgres://localhost:5432/local_dev';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.user).toBeUndefined();
        expect(result.value.host).toBe('localhost');
        expect(result.value.database).toBe('local_dev');
      }
    });

    it('handles percent-encoded usernames and database names', () => {
      const url = 'postgres://user%40example.com:p%40ssword@localhost:5432/my%20db';
      const result = parseDatabaseUrl(url);

      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.user).toBe('user@example.com');
        expect(result.value.database).toBe('my db');
      }
    });

    it('handles IPv4 and IPv6 hostnames', () => {
      const ipv4Url = 'postgres://user:pass@127.0.0.1:5432/mydb';
      const r4 = parseDatabaseUrl(ipv4Url);
      expect(isOk(r4)).toBe(true);
      if (isOk(r4)) {
        expect(r4.value.host).toBe('127.0.0.1');
      }

      const ipv6Url = 'postgres://user:pass@[::1]:5432/mydb';
      const r6 = parseDatabaseUrl(ipv6Url);
      expect(isOk(r6)).toBe(true);
      if (isOk(r6)) {
        expect(r6.value.host).toMatch(/^(::1|\[::1\])$/);
      }
    });
  });

  describe('Requirement 2: Password security and leak prevention', () => {
    const SECRET_PASSWORDS = [
      'super_secret_password_123',
      'P@$$w0rd!#%^&*()_+=~`',
      'very-confidential-token-xyz',
    ];

    it('never includes password property or value in successful DatabaseUrlParts', () => {
      for (const secret of SECRET_PASSWORDS) {
        const url = `postgres://krona_admin:${secret}@db-cluster:5432/prod_db?sslmode=require`;
        const result = parseDatabaseUrl(url);

        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          const parts = result.value as Record<string, unknown>;

          // Explicit key checks
          expect('password' in parts).toBe(false);
          expect('pass' in parts).toBe(false);
          expect('passwd' in parts).toBe(false);

          // Value check across all properties
          for (const key of Object.keys(parts)) {
            expect(parts[key]).not.toBe(secret);
          }

          // Full JSON serialization check
          const serialized = JSON.stringify(parts);
          expect(serialized).not.toContain(secret);
        }
      }
    });

    it('never leaks password into ValidationError message or details on invalid URLs', () => {
      const secret = 'UnpublishedSecret987!';
      const invalidUrlsWithSecret = [
        `postgres://user:${secret}@:5432/mydb`, // missing host
        `postgres://user:${secret}@myhost:5432`, // missing db
        `postgres://user:${secret}@myhost:5432/`, // empty db
        `postgres://user:${secret}@myhost:invalid_port/mydb`, // non-numeric port
        `postgres://user:${secret}@myhost:999999/mydb`, // port out of range
        `mysql://user:${secret}@myhost:5432/mydb`, // unsupported scheme
        `redis://user:${secret}@myhost:6379/mydb`, // unsupported scheme
        `postgres://user:${secret}@myhost:5432/mydb?%ZZ`, // malformed query
      ];

      for (const invalidUrl of invalidUrlsWithSecret) {
        const result = parseDatabaseUrl(invalidUrl);

        expect(isErr(result), `Expected URL to fail validation: ${invalidUrl}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);

          // Error message must not contain secret
          expect(result.error.message).not.toContain(secret);

          // JSON serialization of error must not contain secret
          const serializedError = JSON.stringify(result.error);
          expect(serializedError).not.toContain(secret);

          // String representation must not contain secret
          expect(String(result.error)).not.toContain(secret);

          // Any additional properties on error
          const errRecord = result.error as unknown as Record<string, unknown>;
          for (const key of Object.keys(errRecord)) {
            expect(String(errRecord[key])).not.toContain(secret);
          }
        }
      }
    });
  });

  describe('Requirement 3: Validation, edge cases, and error handling (never throws)', () => {
    it('returns ValidationError when host is missing', () => {
      const invalidHosts = [
        'postgres:///dbname',
        'postgres://:5432/dbname',
        'postgres://user:pass@/dbname',
        'postgres://@/dbname',
        'postgresql:///dbname',
      ];

      for (const url of invalidHosts) {
        const result = parseDatabaseUrl(url);
        expect(isErr(result), `Expected error for missing host in "${url}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError when database name is missing or empty', () => {
      const invalidDatabases = [
        'postgres://myhost:5432',
        'postgres://myhost:5432/',
        'postgres://myhost',
        'postgres://myhost/',
        'postgres://user:pass@myhost:5432',
        'postgres://user:pass@myhost:5432/',
        'postgres://myhost:5432/   ',
      ];

      for (const url of invalidDatabases) {
        const result = parseDatabaseUrl(url);
        expect(isErr(result), `Expected error for missing database in "${url}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for unsupported schemes', () => {
      const wrongSchemes = [
        'mysql://user:pass@host:5432/mydb',
        'http://host:5432/mydb',
        'https://host:5432/mydb',
        'redis://host:6379/mydb',
        'mongodb://host:27017/mydb',
        'sqlite:///path/to/db.sqlite',
        'postgresq://host:5432/mydb',
        'postgress://host:5432/mydb',
        'ftp://host:5432/mydb',
        'tcp://host:5432/mydb',
      ];

      for (const url of wrongSchemes) {
        const result = parseDatabaseUrl(url);
        expect(isErr(result), `Expected error for scheme in "${url}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for non-numeric or invalid port numbers', () => {
      const invalidPorts = [
        'postgres://host:abc/mydb',
        'postgres://host:5432a/mydb',
        'postgres://host:54.32/mydb',
        'postgres://host:-5432/mydb',
        'postgres://host:0/mydb',
        'postgres://host:65536/mydb',
        'postgres://host:999999/mydb',
      ];

      for (const url of invalidPorts) {
        const result = parseDatabaseUrl(url);
        expect(isErr(result), `Expected error for invalid port in "${url}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError for completely malformed URL strings', () => {
      const malformedInputs = [
        '',
        '   ',
        'not-a-url',
        'postgres://',
        'postgresql://',
        '://host:5432/mydb',
        'postgres:/host:5432/mydb',
        'postgres://[invalid-ipv6/mydb',
      ];

      for (const input of malformedInputs) {
        expect(() => parseDatabaseUrl(input)).not.toThrow();
        const result = parseDatabaseUrl(input);
        expect(isErr(result), `Expected error for malformed input: "${input}"`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('returns ValidationError without throwing when passed non-string runtime values', () => {
      const nonStringInputs = [
        null,
        undefined,
        12345,
        {},
        [],
        true,
      ];

      for (const input of nonStringInputs) {
        expect(() => parseDatabaseUrl(input as unknown as string)).not.toThrow();
        const result = parseDatabaseUrl(input as unknown as string);
        expect(isErr(result), `Expected error for non-string input: ${String(input)}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('Requirement 4: Purity, immutability, and environment independence', () => {
    it('is deterministic: repeated calls with identical input return equal results', () => {
      const url = 'postgres://app:token@db.prod:5432/krona_db?sslmode=require&pool=10';
      const res1 = parseDatabaseUrl(url);
      const res2 = parseDatabaseUrl(url);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value).toEqual(res2.value);
        // Each call returns distinct object instances (no shared mutation)
        expect(res1.value).not.toBe(res2.value);
        expect(res1.value.params).not.toBe(res2.value.params);
      }
    });

    it('does not depend on process.env or environment variables', () => {
      const url = 'postgres://user:pwd@host/mydb';
      const before = parseDatabaseUrl(url);

      const oldEnv = { ...process.env };
      try {
        process.env.PGHOST = 'foreign_host';
        process.env.PGDATABASE = 'foreign_db';
        process.env.PGPORT = '9999';
        process.env.DATABASE_URL = 'postgres://foreign_env:pass@fake:5432/fakedb';

        const after = parseDatabaseUrl(url);
        expect(before).toEqual(after);
      } finally {
        process.env = oldEnv;
      }
    });
  });
});
