import { describe, it, expect } from 'vitest';
import { redactUrl } from '../src/index.js';

describe('CFG-7 — redactUrl', () => {
  describe('Requirement 1: Password in userinfo is masked and structure is preserved', () => {
    it('masks password in postgresql URL conforming to specification example', () => {
      const url = 'postgres://user:secret@host:5432/db';
      const result = redactUrl(url);
      expect(result).toBe('postgres://user:[REDACTED]@host:5432/db');
    });

    it('masks password across different database and web schemes', () => {
      const testCases = [
        {
          input: 'postgresql://dbuser:my_secret_pass@localhost:5432/app',
          expected: 'postgresql://dbuser:[REDACTED]@localhost:5432/app',
        },
        {
          input: 'mysql://root:s3cr3tP@ss!@127.0.0.1:3306/main',
          expected: 'mysql://root:[REDACTED]@127.0.0.1:3306/main',
        },
        {
          input: 'https://alice:supersecret@example.com/api/v1',
          expected: 'https://alice:[REDACTED]@example.com/api/v1',
        },
        {
          input: 'http://serviceuser:pass123@internal.net:8080/health',
          expected: 'http://serviceuser:[REDACTED]@internal.net:8080/health',
        },
        {
          input: 'mongodb://mongouser:secret99@cluster0.example.com/analytics',
          expected: 'mongodb://mongouser:[REDACTED]@cluster0.example.com/analytics',
        },
        {
          input: 'amqp://guest:secretGuest@broker.local:5672/vhost',
          expected: 'amqp://guest:[REDACTED]@broker.local:5672/vhost',
        },
      ];

      for (const { input, expected } of testCases) {
        expect(redactUrl(input)).toBe(expected);
      }
    });

    it('preserves path, port, search parameters and hash while masking userinfo password', () => {
      const url = 'https://admin:secretPassword123@example.com:8443/deep/path?filter=active&sort=desc#frag';
      const result = redactUrl(url);
      expect(result).toBe('https://admin:[REDACTED]@example.com:8443/deep/path?filter=active&sort=desc#frag');
    });
  });

  describe('Requirement 2: Password in userinfo without username is masked', () => {
    it('masks password without username in redis URL conforming to specification example', () => {
      const url = 'redis://:secret@host:6379/0';
      const result = redactUrl(url);
      expect(result).toBe('redis://:[REDACTED]@host:6379/0');
    });

    it('masks password without username for rediss and http schemes', () => {
      expect(redactUrl('rediss://:cluster_secret@redis-cluster.internal:6380/2'))
        .toBe('rediss://:[REDACTED]@redis-cluster.internal:6380/2');
      expect(redactUrl('http://:onlypassword@localhost:3000/'))
        .toBe('http://:[REDACTED]@localhost:3000/');
    });
  });

  describe('Requirement 3: Query parameters (password, pass, pwd) are masked case-insensitively', () => {
    it('masks password query parameter', () => {
      const url = 'https://api.example.com/connect?user=admin&password=mySecretPassword&format=json';
      const result = redactUrl(url);
      expect(result).toBe('https://api.example.com/connect?user=admin&password=[REDACTED]&format=json');
    });

    it('masks pass query parameter', () => {
      const url = 'https://api.example.com/connect?user=admin&pass=mySecretPass&format=json';
      const result = redactUrl(url);
      expect(result).toBe('https://api.example.com/connect?user=admin&pass=[REDACTED]&format=json');
    });

    it('masks pwd query parameter', () => {
      const url = 'https://api.example.com/connect?user=admin&pwd=mySecretPwd&format=json';
      const result = redactUrl(url);
      expect(result).toBe('https://api.example.com/connect?user=admin&pwd=[REDACTED]&format=json');
    });

    it('masks query parameter keys case-insensitively', () => {
      const variations = [
        'https://api.example.com/?PASSWORD=sensitive1',
        'https://api.example.com/?Password=sensitive2',
        'https://api.example.com/?PASS=sensitive3',
        'https://api.example.com/?Pass=sensitive4',
        'https://api.example.com/?PWD=sensitive5',
        'https://api.example.com/?Pwd=sensitive6',
        'https://api.example.com/?pAsSwOrD=sensitive7',
      ];

      for (const input of variations) {
        const result = redactUrl(input);
        expect(result).not.toMatch(/sensitive[0-9]/);
        expect(result).toMatch(/[?&](?:password|pass|pwd)=\[REDACTED\]/i);
      }
    });

    it('masks multiple sensitive query parameters in a single URL', () => {
      const url = 'https://api.example.com/query?user=admin&pass=secretA&other=val&password=secretB&pwd=secretC';
      const result = redactUrl(url);

      expect(result).not.toContain('secretA');
      expect(result).not.toContain('secretB');
      expect(result).not.toContain('secretC');
      expect(result).toContain('user=admin');
      expect(result).toContain('other=val');
      expect(result).toMatch(/[?&]pass=\[REDACTED\]/i);
      expect(result).toMatch(/[?&]password=\[REDACTED\]/i);
      expect(result).toMatch(/[?&]pwd=\[REDACTED\]/i);
    });

    it('does not mask query parameters that only contain secret keywords as substrings', () => {
      const url = 'https://example.com/api?password_reset_token=xyz123&bypass=true&compass=north&pwd_hash=abc987';
      const result = redactUrl(url);
      expect(result).toBe(url);
    });
  });

  describe('Combination: Userinfo password and query parameter password', () => {
    it('masks both userinfo password and query parameter secrets', () => {
      const url = 'postgres://user:userSecret@db.internal:5432/main?ssl=true&password=querySecret';
      const result = redactUrl(url);

      expect(result).not.toContain('userSecret');
      expect(result).not.toContain('querySecret');
      expect(result).toBe('postgres://user:[REDACTED]@db.internal:5432/main?ssl=true&password=[REDACTED]');
    });
  });

  describe('Requirement 4: URL without password returned unchanged / Idempotency', () => {
    it('returns clean URLs without password unchanged', () => {
      const cleanUrls = [
        'postgres://localhost:5432/mydb',
        'redis://localhost:6379',
        'redis://localhost:6379/0',
        'https://example.com',
        'https://example.com/some/path?foo=bar&baz=qux#fragment',
        'http://user@example.com/path',
        'ssh://git@github.com:22/owner/repo.git',
      ];

      for (const url of cleanUrls) {
        expect(redactUrl(url)).toBe(url);
      }
    });

    it('is idempotent on already redacted and clean URLs', () => {
      const testUrls = [
        'postgres://user:secret@host:5432/db',
        'redis://:secret@host:6379/0',
        'https://example.com/?password=secret123&user=admin',
        'postgres://localhost:5432/mydb',
        'https://api.example.com/connect?user=john&pass=secret&token=keep',
      ];

      for (const url of testUrls) {
        const once = redactUrl(url);
        const twice = redactUrl(once);
        expect(twice).toBe(once);
      }
    });
  });

  describe('Requirement 5: Custom mask option is respected', () => {
    it('masks userinfo password using custom mask', () => {
      const result = redactUrl('postgres://user:secret@host:5432/db', '***');
      expect(result).toBe('postgres://user:***@host:5432/db');
    });

    it('masks password without username using custom mask', () => {
      const result = redactUrl('redis://:secret@host:6379/0', '[HIDDEN]');
      expect(result).toBe('redis://:[HIDDEN]@host:6379/0');
    });

    it('masks query parameters using custom mask', () => {
      const result = redactUrl('https://api.example.com/?pwd=secretVal', 'MASKED');
      expect(result).toBe('https://api.example.com/?pwd=MASKED');
    });

    it('masks both userinfo and query parameters using custom mask', () => {
      const result = redactUrl('postgres://user:secret1@host:5432/db?pass=secret2', '***');
      expect(result).toBe('postgres://user:***@host:5432/db?pass=***');
    });

    it('supports empty string as custom mask', () => {
      const result = redactUrl('postgres://user:secret@host:5432/db', '');
      expect(result).toBe('postgres://user:@host:5432/db');
    });
  });

  describe('Requirement 6: Unrecognizable / garbage input returned as is without throw', () => {
    it('returns garbage non-URL inputs as is without throwing', () => {
      const garbageInputs = [
        '',
        '   ',
        'not a url',
        '12345',
        '://missing-scheme',
        'http://',
        'postgres://',
        'just some text with user:pass@host in middle',
        'random/path/without/scheme',
      ];

      for (const input of garbageInputs) {
        expect(() => redactUrl(input)).not.toThrow();
        expect(redactUrl(input)).toBe(input);
      }
    });

    it('does not throw on unusual or malformed strings', () => {
      const trickyStrings = [
        'http:///example.com',
        'scheme://',
        'postgres://user@',
        'redis://:@',
        'https://[invalid-ipv6-bracket',
      ];

      for (const input of trickyStrings) {
        expect(() => redactUrl(input)).not.toThrow();
      }
    });
  });

  describe('Requirement 7: Secret does not remain anywhere in the output', () => {
    it('verifies raw secret does not remain in output for userinfo password', () => {
      const secret = 'RAW_SECRET_PASSWORD_ALPHA_123';
      const url = `postgres://appuser:${secret}@db.internal:5432/mydb`;
      const result = redactUrl(url);

      expect(result).not.toContain(secret);
    });

    it('verifies raw secret does not remain in output for password without username', () => {
      const secret = 'RAW_REDIS_SECRET_BETA_456';
      const url = `redis://:${secret}@cache.internal:6379/0`;
      const result = redactUrl(url);

      expect(result).not.toContain(secret);
    });

    it('verifies raw secret does not remain in output for query parameter password', () => {
      const secret = 'RAW_QUERY_SECRET_GAMMA_789';
      const url = `https://service.internal/webhook?token=safe&password=${secret}&active=1`;
      const result = redactUrl(url);

      expect(result).not.toContain(secret);
    });

    it('verifies URL-encoded secrets do not remain in output', () => {
      const rawSecret = 'p@ss:w%rd#99';
      const encodedSecret = encodeURIComponent(rawSecret);
      const url = `postgres://user:${encodedSecret}@host:5432/db?pwd=${encodedSecret}`;
      const result = redactUrl(url);

      expect(result).not.toContain(rawSecret);
      expect(result).not.toContain(encodedSecret);
    });
  });

  describe('Requirement 8: Pure, deterministic function without side effects', () => {
    it('consistently produces identical output for repeated invocations', () => {
      const url = 'postgres://user:mypass@db.internal:5432/db?pwd=qpwd';
      const first = redactUrl(url);
      const second = redactUrl(url);
      const third = redactUrl(url);

      expect(first).toBe(second);
      expect(second).toBe(third);
    });
  });
});
