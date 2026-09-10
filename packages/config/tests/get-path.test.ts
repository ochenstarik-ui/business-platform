import { describe, it, expect } from 'vitest';
import { getConfigPath } from '../src/index.js';

describe('CFG-15 — getConfigPath', () => {
  describe('Requirement 1: Чтение значения по dot-пути', () => {
    it('reads top-level single property: getConfigPath({ a: 1 }, "a")', () => {
      expect(getConfigPath({ a: 1 }, 'a')).toBe(1);
    });

    it('reads nested property: getConfigPath({ a: { b: 2 } }, "a.b")', () => {
      expect(getConfigPath({ a: { b: 2 } }, 'a.b')).toBe(2);
    });

    it('reads deeply nested property: "server.http.port"', () => {
      const cfg = { server: { http: { port: 8080 } } };
      expect(getConfigPath(cfg, 'server.http.port')).toBe(8080);
    });

    it('reads leaf property of various types (string, boolean, bigint, object, array, null)', () => {
      const complex = {
        meta: {
          name: 'krona-service',
          enabled: true,
          limit: 1000n,
          tags: ['prod', 'api'],
          details: { code: 'KR-100' },
          nullable: null,
        },
      };
      expect(getConfigPath(complex, 'meta.name')).toBe('krona-service');
      expect(getConfigPath(complex, 'meta.enabled')).toBe(true);
      expect(getConfigPath(complex, 'meta.limit')).toBe(1000n);
      expect(getConfigPath(complex, 'meta.tags')).toEqual(['prod', 'api']);
      expect(getConfigPath(complex, 'meta.details')).toEqual({ code: 'KR-100' });
      expect(getConfigPath(complex, 'meta.nullable')).toBeNull();
    });

    it('preserves generic return type inference', () => {
      const cfg = { timeout: 5000 };
      const val = getConfigPath<number>(cfg, 'timeout', 1000);
      expect(val).toBe(5000);
    });
  });

  describe('Requirement 2: Отсутствующий путь возвращает defaultValue (или undefined)', () => {
    it('returns undefined when property is missing and no defaultValue provided', () => {
      expect(getConfigPath({}, 'missing')).toBeUndefined();
      expect(getConfigPath({ a: { b: 1 } }, 'a.c')).toBeUndefined();
      expect(getConfigPath({ a: { b: 1 } }, 'x.y.z')).toBeUndefined();
    });

    it('returns defaultValue when property is missing', () => {
      expect(getConfigPath({}, 'missing', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: { b: 1 } }, 'a.c', 42)).toBe(42);
      expect(getConfigPath({ a: { b: 1 } }, 'x.y.z', 'default-val')).toBe('default-val');
    });

    it('returns defaultValue of different types (objects, arrays, null, false, 0)', () => {
      const defaultObj = { fallback: true };
      const defaultArr = [1, 2, 3];
      expect(getConfigPath({}, 'missing', defaultObj)).toBe(defaultObj);
      expect(getConfigPath({}, 'missing', defaultArr)).toBe(defaultArr);
      expect(getConfigPath({}, 'missing', null)).toBeNull();
      expect(getConfigPath({}, 'missing', false)).toBe(false);
      expect(getConfigPath({}, 'missing', 0)).toBe(0);
    });
  });

  describe('Requirement 3: Путь проходит через не-объект → defaultValue', () => {
    it('returns defaultValue when path traverses through a number', () => {
      expect(getConfigPath({ a: 1 }, 'a.b')).toBeUndefined();
      expect(getConfigPath({ a: 1 }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: 1 }, 'a.b.c', 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when path traverses through a string', () => {
      expect(getConfigPath({ a: 'hello' }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: 'hello' }, 'a.length', 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when path traverses through a boolean', () => {
      expect(getConfigPath({ a: true }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: false }, 'a.b', 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when path traverses through null', () => {
      expect(getConfigPath({ a: null }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: null }, 'a.b.c', 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when path traverses through undefined', () => {
      expect(getConfigPath({ a: undefined }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: undefined }, 'a.b.c', 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when path traverses through bigint or symbol', () => {
      expect(getConfigPath({ a: 100n }, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: Symbol('test') }, 'a.b', 'fallback')).toBe('fallback');
    });
  });

  describe('Requirement 4: Пустой путь / не-строка / obj не объект → defaultValue', () => {
    it('returns defaultValue when path is empty string', () => {
      expect(getConfigPath({ a: 1 }, '', 'fallback')).toBe('fallback');
      expect(getConfigPath({ a: 1 }, '')).toBeUndefined();
    });

    it('returns defaultValue when path is not a string (untyped calls)', () => {
      const untyped = getConfigPath as (obj: unknown, path: unknown, def?: unknown) => unknown;
      expect(untyped({ a: 1 }, null, 'fallback')).toBe('fallback');
      expect(untyped({ a: 1 }, undefined, 'fallback')).toBe('fallback');
      expect(untyped({ a: 1 }, 123, 'fallback')).toBe('fallback');
      expect(untyped({ a: 1 }, true, 'fallback')).toBe('fallback');
      expect(untyped({ a: 1 }, {}, 'fallback')).toBe('fallback');
      expect(untyped({ a: 1 }, [], 'fallback')).toBe('fallback');
    });

    it('returns defaultValue when obj is null or undefined', () => {
      expect(getConfigPath(null, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(undefined, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(null, 'a.b')).toBeUndefined();
      expect(getConfigPath(undefined, 'a.b')).toBeUndefined();
    });

    it('returns defaultValue when obj is a primitive (number, string, boolean, bigint, symbol)', () => {
      expect(getConfigPath(42, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath('config', 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(true, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(false, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(100n, 'a.b', 'fallback')).toBe('fallback');
      expect(getConfigPath(Symbol('sym'), 'a.b', 'fallback')).toBe('fallback');
    });
  });

  describe('Requirement 5: Читаются только собственные свойства (Object.prototype.hasOwnProperty)', () => {
    it('does not read inherited properties from object prototype chain', () => {
      const proto = { inheritedProp: 'secret', common: 123 };
      const child = Object.create(proto);
      (child as Record<string, unknown>).ownProp = 'visible';

      expect(getConfigPath(child, 'ownProp')).toBe('visible');
      expect(getConfigPath(child, 'inheritedProp')).toBeUndefined();
      expect(getConfigPath(child, 'inheritedProp', 'def')).toBe('def');
      expect(getConfigPath(child, 'common', 'def')).toBe('def');
    });

    it('does not read built-in Object.prototype methods or properties', () => {
      const empty = {};
      expect(getConfigPath(empty, 'toString', 'fallback')).toBe('fallback');
      expect(getConfigPath(empty, 'valueOf', 'fallback')).toBe('fallback');
      expect(getConfigPath(empty, 'hasOwnProperty', 'fallback')).toBe('fallback');
      expect(getConfigPath(empty, 'isPrototypeOf', 'fallback')).toBe('fallback');
      expect(getConfigPath(empty, 'propertyIsEnumerable', 'fallback')).toBe('fallback');
      expect(getConfigPath(empty, 'toLocaleString', 'fallback')).toBe('fallback');
    });

    it('does not read inherited properties in nested objects', () => {
      const proto = { nestedInherited: 999 };
      const child = Object.create(proto);
      const root = { level1: child };

      expect(getConfigPath(root, 'level1.nestedInherited', 'fallback')).toBe('fallback');
    });

    it('allows accessing property named toString/valueOf if it is an own property', () => {
      const custom = {
        toString: 'custom-to-string',
        valueOf: 42,
      };
      expect(getConfigPath(custom, 'toString')).toBe('custom-to-string');
      expect(getConfigPath(custom, 'valueOf')).toBe(42);
    });

    it('works on objects created with Object.create(null)', () => {
      const dict: Record<string, unknown> = Object.create(null);
      const server: Record<string, unknown> = Object.create(null);
      server.port = 3000;
      dict.server = server;

      expect(getConfigPath(dict, 'server.port')).toBe(3000);
      expect(getConfigPath(dict, 'server.host', 'localhost')).toBe('localhost');
      expect(getConfigPath(dict, 'toString', 'def')).toBe('def');
    });
  });

  describe('Requirement 6: Prototype-safe: __proto__, constructor, prototype → defaultValue', () => {
    it('returns defaultValue when segment is "__proto__"', () => {
      expect(getConfigPath({}, '__proto__', 'safe')).toBe('safe');
      expect(getConfigPath({}, '__proto__.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.__proto__', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.__proto__.b', 'safe')).toBe('safe');
    });

    it('returns defaultValue when segment is "constructor"', () => {
      expect(getConfigPath({}, 'constructor', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'constructor.prototype', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'constructor.prototype.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.constructor', 'safe')).toBe('safe');
    });

    it('returns defaultValue when segment is "prototype"', () => {
      expect(getConfigPath({}, 'prototype', 'safe')).toBe('safe');
      expect(getConfigPath({}, 'prototype.polluted', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.prototype', 'safe')).toBe('safe');
      expect(getConfigPath({ a: { b: 1 } }, 'a.prototype.foo', 'safe')).toBe('safe');
    });

    it('blocks prototype pollution vectors even if own property has that name', () => {
      const malicious = {
        __proto__: { admin: true },
        constructor: { role: 'admin' },
        prototype: { token: 'secret' },
      };
      expect(getConfigPath(malicious, '__proto__', 'safe')).toBe('safe');
      expect(getConfigPath(malicious, 'constructor', 'safe')).toBe('safe');
      expect(getConfigPath(malicious, 'prototype', 'safe')).toBe('safe');
      expect(getConfigPath(malicious, '__proto__.admin', 'safe')).toBe('safe');
      expect(getConfigPath(malicious, 'constructor.role', 'safe')).toBe('safe');
      expect(getConfigPath(malicious, 'prototype.token', 'safe')).toBe('safe');
    });
  });

  describe('Requirement 7: undefined возвращает defaultValue; falsy (null, 0, "", false) возвращаются как есть', () => {
    it('returns defaultValue when leaf value is explicitly undefined', () => {
      expect(getConfigPath({ a: undefined }, 'a', 'default')).toBe('default');
      expect(getConfigPath({ a: { b: undefined } }, 'a.b', 42)).toBe(42);
      expect(getConfigPath({ a: undefined }, 'a')).toBeUndefined();
    });

    it('returns null as-is (does not replace with defaultValue)', () => {
      expect(getConfigPath({ a: null }, 'a', 'default')).toBeNull();
      expect(getConfigPath({ server: { socket: null } }, 'server.socket', '/tmp/sock')).toBeNull();
    });

    it('returns 0 and -0 as-is', () => {
      expect(getConfigPath({ count: 0 }, 'count', 10)).toBe(0);
      expect(getConfigPath({ count: -0 }, 'count', 10)).toBe(-0);
      expect(getConfigPath({ a: { b: 0 } }, 'a.b', 99)).toBe(0);
    });

    it('returns empty string "" as-is', () => {
      expect(getConfigPath({ prefix: '' }, 'prefix', 'default-prefix')).toBe('');
      expect(getConfigPath({ a: { b: '' } }, 'a.b', 'non-empty')).toBe('');
    });

    it('returns boolean false as-is', () => {
      expect(getConfigPath({ debug: false }, 'debug', true)).toBe(false);
      expect(getConfigPath({ a: { b: false } }, 'a.b', true)).toBe(false);
    });

    it('returns NaN and 0n as-is', () => {
      const obj = { nanVal: Number.NaN, zeroBig: 0n };
      expect(Number.isNaN(getConfigPath(obj, 'nanVal', 42))).toBe(true);
      expect(getConfigPath(obj, 'zeroBig', 100n)).toBe(0n);
    });
  });

  describe('Requirement 8: Без throw, чистая, без мутаций', () => {
    it('never mutates input objects', () => {
      const original = Object.freeze({
        server: Object.freeze({
          port: 8080,
          host: 'localhost',
        }),
      });
      const result = getConfigPath(original, 'server.port');
      expect(result).toBe(8080);
      expect(Object.isFrozen(original)).toBe(true);
      expect(Object.isFrozen(original.server)).toBe(true);
    });

    it('never throws on odd paths (multiple dots, leading/trailing dots)', () => {
      const cfg = { a: { b: 1 } };
      expect(() => getConfigPath(cfg, '.')).not.toThrow();
      expect(() => getConfigPath(cfg, '..')).not.toThrow();
      expect(() => getConfigPath(cfg, '...')).not.toThrow();
      expect(() => getConfigPath(cfg, '.a.b.')).not.toThrow();
      expect(() => getConfigPath(cfg, 'a..b')).not.toThrow();
    });

    it('never throws on unexpected inputs of any shape', () => {
      const inputs: Array<[unknown, unknown, unknown?]> = [
        [null, 'a.b'],
        [undefined, 'a.b'],
        [{}, ''],
        [[], '0'],
        [true, 'prop'],
        [12345, 'prop'],
        [Symbol('sym'), 'prop'],
        [{ [Symbol('key')]: 'val' }, 'key'],
      ];

      for (const [o, p, d] of inputs) {
        expect(() => getConfigPath(o, p as string, d)).not.toThrow();
      }
    });

    it('handles arrays safely when accessed as objects', () => {
      const cfg = { items: ['first', 'second'] };
      expect(() => getConfigPath(cfg, 'items.0')).not.toThrow();
      expect(() => getConfigPath(cfg, 'items.length', 'def')).not.toThrow();
    });
  });
});
