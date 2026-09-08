import { describe, it, expect } from 'vitest';
import { redactSecrets } from '../src/index.js';
import type { RedactOptions } from '../src/index.js';

describe('CFG-2 — redactSecrets', () => {
  describe('Default secret keys and case-insensitivity', () => {
    it('masks default secret keys with default mask [REDACTED]', () => {
      const input = {
        password: 'my-secret-password',
        token: 'bearer-xyz-123',
        secret: 'super-confidential',
        apiKey: 'api-key-value',
        api_key: 'snake-case-api-key',
        authorization: 'Bearer token-abc',
        cookie: 'session_id=12345',
        privateKey: '-----BEGIN PRIVATE KEY-----',
        private_key: 'snake-case-private-key',
        accessKey: 'access-key-id',
        username: 'john_doe',
        service: 'billing',
      };

      const result = redactSecrets(input);

      expect(result).toEqual({
        password: '[REDACTED]',
        token: '[REDACTED]',
        secret: '[REDACTED]',
        apiKey: '[REDACTED]',
        api_key: '[REDACTED]',
        authorization: '[REDACTED]',
        cookie: '[REDACTED]',
        privateKey: '[REDACTED]',
        private_key: '[REDACTED]',
        accessKey: '[REDACTED]',
        username: 'john_doe',
        service: 'billing',
      });
    });

    it('matches default secret keys case-insensitively', () => {
      const input = {
        PASSWORD: 'pass1',
        Password: 'pass2',
        TOKEN: 'tok1',
        Token: 'tok2',
        SECRET: 'sec1',
        Secret: 'sec2',
        APIKEY: 'key1',
        ApiKey: 'key2',
        API_KEY: 'key3',
        Api_Key: 'key4',
        AUTHORIZATION: 'auth1',
        Authorization: 'auth2',
        COOKIE: 'cook1',
        Cookie: 'cook2',
        PRIVATEKEY: 'pk1',
        PrivateKey: 'pk2',
        PRIVATE_KEY: 'pk3',
        Private_Key: 'pk4',
        ACCESSKEY: 'ak1',
        AccessKey: 'ak2',
      };

      const result = redactSecrets(input);

      for (const [key, value] of Object.entries(result)) {
        expect(value, `Key ${key} should be masked`).toBe('[REDACTED]');
      }
    });

    it('redacts secret keys regardless of their value type', () => {
      const input = {
        password: 12345,
        token: true,
        secret: ['nested', 'array'],
        apiKey: { inner: 'object' },
        normalNumber: 42,
        normalBool: false,
      };

      const result = redactSecrets(input);

      expect(result.password).toBe('[REDACTED]');
      expect(result.token).toBe('[REDACTED]');
      expect(result.secret).toBe('[REDACTED]');
      expect(result.apiKey).toBe('[REDACTED]');
      expect(result.normalNumber).toBe(42);
      expect(result.normalBool).toBe(false);
    });
  });

  describe('Custom keys (opts.keys)', () => {
    it('redacts custom keys specified in opts.keys', () => {
      const input = {
        ssn: '000-12-3456',
        creditCard: '4111-2222-3333-4444',
        userId: 'u-99',
      };

      const opts: RedactOptions = {
        keys: ['ssn', 'creditCard'],
      };

      const result = redactSecrets(input, opts);

      expect(result).toEqual({
        ssn: '[REDACTED]',
        creditCard: '[REDACTED]',
        userId: 'u-99',
      });
    });

    it('supplements default keys with custom keys, rather than replacing them', () => {
      const input = {
        password: 'default-secret',
        customSecret: 'additional-secret',
        safeField: 'visible-data',
      };

      const opts: RedactOptions = {
        keys: ['customSecret'],
      };

      const result = redactSecrets(input, opts);

      expect(result.password).toBe('[REDACTED]');
      expect(result.customSecret).toBe('[REDACTED]');
      expect(result.safeField).toBe('visible-data');
    });

    it('matches custom keys case-insensitively', () => {
      const input = {
        pinCode: '1234',
        PINCODE: '5678',
        PinCode: '9012',
        accountId: 'acc-1',
      };

      const opts: RedactOptions = {
        keys: ['pinCode'],
      };

      const result = redactSecrets(input, opts);

      expect(result.pinCode).toBe('[REDACTED]');
      expect(result.PINCODE).toBe('[REDACTED]');
      expect(result.PinCode).toBe('[REDACTED]');
      expect(result.accountId).toBe('acc-1');
    });

    it('handles empty custom keys array without breaking default behavior', () => {
      const input = {
        token: 'secret-token',
        regular: 'plain',
      };

      const result = redactSecrets(input, { keys: [] });

      expect(result.token).toBe('[REDACTED]');
      expect(result.regular).toBe('plain');
    });
  });

  describe('Custom mask (opts.mask)', () => {
    it('uses custom mask when provided', () => {
      const input = {
        password: 'password123',
        username: 'alice',
      };

      const result = redactSecrets(input, { mask: '***HIDDEN***' });

      expect(result).toEqual({
        password: '***HIDDEN***',
        username: 'alice',
      });
    });

    it('works with custom mask and custom keys together', () => {
      const input = {
        token: 'tok-123',
        passphrase: 'pp-456',
        host: 'localhost',
      };

      const result = redactSecrets(input, {
        keys: ['passphrase'],
        mask: '[MASKED]',
      });

      expect(result).toEqual({
        token: '[MASKED]',
        passphrase: '[MASKED]',
        host: 'localhost',
      });
    });

    it('supports empty string as custom mask', () => {
      const input = {
        secret: 'shh',
        visible: 'ok',
      };

      const result = redactSecrets(input, { mask: '' });

      expect(result).toEqual({
        secret: '',
        visible: 'ok',
      });
    });
  });

  describe('Recursive traversal and complex structures', () => {
    it('redacts secrets in deeply nested objects', () => {
      const input = {
        level1: {
          level2: {
            level3: {
              password: 'deep-secret',
              unrelated: 'safe-value',
            },
            token: 'level2-token',
          },
          publicInfo: 'hello',
        },
      };

      const result = redactSecrets(input);

      expect(result).toEqual({
        level1: {
          level2: {
            level3: {
              password: '[REDACTED]',
              unrelated: 'safe-value',
            },
            token: '[REDACTED]',
          },
          publicInfo: 'hello',
        },
      });
    });

    it('redacts secrets inside arrays of objects', () => {
      const input = {
        users: [
          { id: 1, name: 'Alice', token: 'alice-secret' },
          { id: 2, name: 'Bob', token: 'bob-secret' },
        ],
        tags: ['alpha', 'beta'],
      };

      const result = redactSecrets(input);

      expect(result).toEqual({
        users: [
          { id: 1, name: 'Alice', token: '[REDACTED]' },
          { id: 2, name: 'Bob', token: '[REDACTED]' },
        ],
        tags: ['alpha', 'beta'],
      });
    });

    it('redacts secrets in nested arrays containing objects', () => {
      const input = {
        matrix: [
          [{ secret: 'secret-in-2d-array', score: 10 }],
          [{ secret: 'another-secret', score: 20 }],
        ],
      };

      const result = redactSecrets(input);

      expect(result).toEqual({
        matrix: [
          [{ secret: '[REDACTED]', score: 10 }],
          [{ secret: '[REDACTED]', score: 20 }],
        ],
      });
    });

    it('preserves primitive values and arrays without modifying non-secret data', () => {
      const input = {
        str: 'text',
        num: 123,
        boolTrue: true,
        boolFalse: false,
        bigintVal: 9007199254740991n,
        nullVal: null,
        undefVal: undefined,
        emptyObj: {},
        emptyArr: [],
        stringArr: ['a', 'b', 'c'],
        numberArr: [1, 2, 3],
      };

      const result = redactSecrets(input);

      expect(result).toEqual(input);
    });
  });

  describe('Immutability and input preservation', () => {
    it('does not mutate the original input object', () => {
      const input = {
        database: {
          host: 'db.example.com',
          password: 'supersecretpassword',
          connection: {
            token: 'auth-tok',
            pool: 5,
          },
        },
        services: [
          { name: 'auth', secret: 's1' },
          { name: 'payment', apiKey: 'k1' },
        ],
      };

      const deepCopyBefore = structuredClone(input);

      const result = redactSecrets(input);

      // Input must remain strictly untouched
      expect(input).toEqual(deepCopyBefore);
      expect(input.database.password).toBe('supersecretpassword');
      expect(input.database.connection.token).toBe('auth-tok');
      expect(input.services[0].secret).toBe('s1');
      expect(input.services[1].apiKey).toBe('k1');

      // Returned structure is a new object
      expect(result).not.toBe(input);
      expect(result.database).not.toBe(input.database);
      expect(result.database.connection).not.toBe(input.database.connection);
      expect(result.services).not.toBe(input.services);
      expect(result.services[0]).not.toBe(input.services[0]);
    });

    it('succeeds without error on deeply frozen objects (Object.freeze)', () => {
      const inner = Object.freeze({ password: 'pw', data: 1 });
      const items = Object.freeze([Object.freeze({ token: 'tok', id: 2 })]);
      const frozenInput = Object.freeze({
        inner,
        items,
        secret: 'top-secret',
        regular: 'plain',
      });

      expect(() => redactSecrets(frozenInput)).not.toThrow();

      const result = redactSecrets(frozenInput);
      expect(result.secret).toBe('[REDACTED]');
      expect(result.inner.password).toBe('[REDACTED]');
      expect(result.inner.data).toBe(1);
      expect(result.items[0].token).toBe('[REDACTED]');
      expect(result.items[0].id).toBe(2);
      expect(result.regular).toBe('plain');
    });
  });

  describe('Null, undefined, and circular references handling', () => {
    it('handles null and undefined properties gracefully', () => {
      const input = {
        normalNull: null,
        normalUndef: undefined,
        nested: {
          nullField: null,
          undefField: undefined,
          password: 'pass',
        },
      };

      const result = redactSecrets(input);

      expect(result.normalNull).toBeNull();
      expect(result.normalUndef).toBeUndefined();
      expect(result.nested.nullField).toBeNull();
      expect(result.nested.undefField).toBeUndefined();
      expect(result.nested.password).toBe('[REDACTED]');
    });

    it('handles secret keys whose value is null or undefined without throwing', () => {
      const input = {
        password: null,
        token: undefined,
        apiKey: 'real-key',
      };

      expect(() => redactSecrets(input)).not.toThrow();
      const result = redactSecrets(input);
      expect(result.apiKey).toBe('[REDACTED]');
      // Either masked or maintained as null/undefined, but must not crash
      expect(['[REDACTED]', null]).toContain(result.password);
      expect(['[REDACTED]', undefined]).toContain(result.token);
    });

    it('does not enter infinite recursion on circular object references', () => {
      const cyclic: Record<string, unknown> = {
        name: 'cyclic-node',
        password: 'my-cyclic-secret',
      };
      cyclic.self = cyclic;

      expect(() => redactSecrets(cyclic)).not.toThrow();

      const result = redactSecrets(cyclic);
      expect(result.name).toBe('cyclic-node');
      expect(result.password).toBe('[REDACTED]');
    });

    it('does not enter infinite recursion on mutually circular references', () => {
      const nodeA: Record<string, unknown> = {
        id: 'A',
        secret: 'secret-in-A',
      };
      const nodeB: Record<string, unknown> = {
        id: 'B',
        token: 'token-in-B',
        refA: nodeA,
      };
      nodeA.refB = nodeB;

      expect(() => redactSecrets(nodeA)).not.toThrow();

      const result = redactSecrets(nodeA);
      expect(result.id).toBe('A');
      expect(result.secret).toBe('[REDACTED]');
    });
  });
});
