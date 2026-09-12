import { describe, it, expect } from 'vitest';
import { setConfigPath } from '../src/index.js';

describe('CFG-16 — setConfigPath', () => {
  describe('Requirement 1: Запись значения по dot-пути', () => {
    it('writes top-level single property: setConfigPath({}, "a", 1)', () => {
      const res = setConfigPath({}, 'a', 1);
      expect(res).toEqual({ a: 1 });
    });

    it('writes nested property: setConfigPath({}, "a.b", 2)', () => {
      const res = setConfigPath({}, 'a.b', 2);
      expect(res).toEqual({ a: { b: 2 } });
    });

    it('writes deeply nested property: "server.http.port"', () => {
      const res = setConfigPath({}, 'server.http.port', 8080);
      expect(res).toEqual({ server: { http: { port: 8080 } } });
    });

    it('preserves sibling properties when updating a nested property', () => {
      const initial = { a: { b: 1, c: 2 }, d: 3 };
      const res = setConfigPath(initial, 'a.b', 42);
      expect(res).toEqual({ a: { b: 42, c: 2 }, d: 3 });
    });

    it('adds a new nested property while preserving existing nested siblings', () => {
      const initial = { config: { logging: { level: 'info' } } };
      const res = setConfigPath(initial, 'config.logging.format', 'json');
      expect(res).toEqual({ config: { logging: { level: 'info', format: 'json' } } });
    });

    it('preserves generic return type inference', () => {
      interface AppConfig extends Record<string, unknown> {
        server?: { port?: number };
      }
      const initial: AppConfig = { server: { port: 3000 } };
      const res = setConfigPath<AppConfig>(initial, 'server.port', 8080);
      expect(res.server?.port).toBe(8080);
    });
  });

  describe('Requirement 2: Иммутабельность и structural sharing', () => {
    it('never mutates the input object', () => {
      const initial = { a: { b: 1 } };
      const copyBefore = JSON.parse(JSON.stringify(initial));
      const res = setConfigPath(initial, 'a.b', 99);
      expect(initial).toEqual(copyBefore);
      expect(initial.a.b).toBe(1);
      expect(res.a.b).toBe(99);
    });

    it('returns a new root object reference (result !== obj)', () => {
      const initial = { a: 1 };
      const res = setConfigPath(initial, 'a', 2);
      expect(res).not.toBe(initial);
    });

    it('clones objects along the path (result.a !== obj.a)', () => {
      const initial = { a: { b: { c: 1 } } };
      const res = setConfigPath(initial, 'a.b.c', 2);
      expect(res).not.toBe(initial);
      expect(res.a).not.toBe(initial.a);
      expect(res.a.b).not.toBe(initial.a.b);
    });

    it('preserves references of nodes not on the path (structural sharing)', () => {
      const siblingSub = { secret: 'preserve-me' };
      const unrelated = { deep: { prop: 123 } };
      const initial = {
        nested: {
          target: 1,
          sibling: siblingSub,
        },
        other: unrelated,
      };

      const res = setConfigPath(initial, 'nested.target', 2);
      expect(res).not.toBe(initial);
      expect(res.nested).not.toBe(initial.nested);
      expect(res.nested.sibling).toBe(siblingSub);
      expect(res.other).toBe(unrelated);
    });

    it('works on frozen input objects without mutating or throwing', () => {
      const initial = Object.freeze({
        server: Object.freeze({
          port: 8080,
          host: 'localhost',
        }),
      });

      let res: typeof initial | undefined;
      expect(() => {
        res = setConfigPath(initial, 'server.port', 9000);
      }).not.toThrow();

      expect(res).toEqual({
        server: {
          port: 9000,
          host: 'localhost',
        },
      });
      expect(initial.server.port).toBe(8080);
      expect(Object.isFrozen(initial)).toBe(true);
      expect(Object.isFrozen(initial.server)).toBe(true);
    });
  });

  describe('Requirement 3: Промежуточные объекты создаются по мере необходимости', () => {
    it('creates nested hierarchy from empty object for multi-segment path', () => {
      const res = setConfigPath({}, 'first.second.third', 'deep-value');
      expect(res).toEqual({
        first: {
          second: {
            third: 'deep-value',
          },
        },
      });
    });

    it('creates missing intermediate objects when partial path exists', () => {
      const initial = { a: {} };
      const res = setConfigPath(initial, 'a.b.c.d', 100);
      expect(res).toEqual({
        a: {
          b: {
            c: {
              d: 100,
            },
          },
        },
      });
    });

    it('handles single level path on empty object', () => {
      const res = setConfigPath({}, 'key', 'value');
      expect(res).toEqual({ key: 'value' });
    });
  });

  describe('Requirement 4: Перезапись значений и замена не-объектов на пути', () => {
    it('overwrites primitive with primitive', () => {
      const initial = { count: 10 };
      expect(setConfigPath(initial, 'count', 20)).toEqual({ count: 20 });
    });

    it('overwrites object with primitive', () => {
      const initial = { a: { b: 1 } };
      expect(setConfigPath(initial, 'a', 42)).toEqual({ a: 42 });
    });

    it('overwrites primitive with object', () => {
      const initial = { a: 42 };
      expect(setConfigPath(initial, 'a', { b: 1 })).toEqual({ a: { b: 1 } });
    });

    it('replaces a primitive intermediate value with an object when path extends through it', () => {
      const initial = { a: 'i-am-a-string' };
      const res = setConfigPath(initial, 'a.b', 123);
      expect(res).toEqual({ a: { b: 123 } });
    });

    it('replaces null intermediate value with an object', () => {
      const initial = { a: null };
      const res = setConfigPath(initial, 'a.b.c', 'value');
      expect(res).toEqual({ a: { b: { c: 'value' } } });
    });

    it('replaces boolean intermediate value with an object', () => {
      const initial = { a: false };
      const res = setConfigPath(initial, 'a.b', true);
      expect(res).toEqual({ a: { b: true } });
    });

    it('replaces number/bigint intermediate value with an object', () => {
      const initial = { a: 42, b: 100n };
      const res1 = setConfigPath(initial, 'a.x', 1);
      expect(res1).toEqual({ a: { x: 1 }, b: 100n });
      const res2 = setConfigPath(initial, 'b.y', 2);
      expect(res2).toEqual({ a: 42, b: { y: 2 } });
    });
  });

  describe('Requirement 5: Prototype-safe: __proto__, constructor, prototype → no-op', () => {
    it('is a no-op when path segment is "__proto__" at top level', () => {
      const initial = { a: 1 };
      const res = setConfigPath(initial, '__proto__', { admin: true });
      expect(res).toEqual({ a: 1 });
      expect(({} as Record<string, unknown>).admin).toBeUndefined();
    });

    it('is a no-op when path contains "__proto__" as intermediate or nested segment', () => {
      const initial = { a: { b: 1 } };
      const res1 = setConfigPath(initial, '__proto__.polluted', 'danger');
      expect(res1).toEqual({ a: { b: 1 } });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      const res2 = setConfigPath(initial, 'a.__proto__.b', 2);
      expect(res2).toEqual({ a: { b: 1 } });
      expect(({} as Record<string, unknown>).b).toBeUndefined();
    });

    it('is a no-op when path segment is "constructor"', () => {
      const initial = { a: 1 };
      const res1 = setConfigPath(initial, 'constructor', { hijacked: true });
      expect(res1).toEqual({ a: 1 });

      const res2 = setConfigPath(initial, 'constructor.prototype.polluted', true);
      expect(res2).toEqual({ a: 1 });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      const res3 = setConfigPath(initial, 'a.constructor.b', 42);
      expect(res3).toEqual({ a: 1 });

      const nested = { a: { b: 1 } };
      const res4 = setConfigPath(nested, 'a.constructor.b', 42);
      expect(res4).toEqual({ a: { b: 1 } });
    });

    it('is a no-op when path segment is "prototype"', () => {
      const initial = { a: 1 };
      const res1 = setConfigPath(initial, 'prototype', { hijacked: true });
      expect(res1).toEqual({ a: 1 });

      const res2 = setConfigPath(initial, 'prototype.polluted', true);
      expect(res2).toEqual({ a: 1 });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();

      const res3 = setConfigPath(initial, 'a.prototype.b', 42);
      expect(res3).toEqual({ a: 1 });

      const nested = { a: { b: 1 } };
      const res4 = setConfigPath(nested, 'a.prototype.b', 42);
      expect(res4).toEqual({ a: { b: 1 } });
    });

    it('does not pollute Object.prototype under any attempt', () => {
      const probeKey = '__krona_cfg16_pollution_probe__';
      expect((Object.prototype as Record<string, unknown>)[probeKey]).toBeUndefined();

      setConfigPath({}, `__proto__.${probeKey}`, 'polluted');
      setConfigPath({}, `constructor.prototype.${probeKey}`, 'polluted');
      setConfigPath({}, `prototype.${probeKey}`, 'polluted');
      setConfigPath({ a: {} }, `a.__proto__.${probeKey}`, 'polluted');

      expect((Object.prototype as Record<string, unknown>)[probeKey]).toBeUndefined();
      expect(({} as Record<string, unknown>)[probeKey]).toBeUndefined();
    });
  });

  describe('Requirement 6: Пустой/не-строковый path или obj не объект → вернуть obj без изменений', () => {
    it('returns obj unchanged when path is empty string', () => {
      const initial = { a: 1 };
      const res = setConfigPath(initial, '', 42);
      expect(res).toEqual(initial);
    });

    it('returns obj unchanged when path is non-string', () => {
      const initial = { a: 1 };
      expect(setConfigPath(initial, null as unknown as string, 42)).toEqual(initial);
      expect(setConfigPath(initial, undefined as unknown as string, 42)).toEqual(initial);
      expect(setConfigPath(initial, 123 as unknown as string, 42)).toEqual(initial);
      expect(setConfigPath(initial, {} as unknown as string, 42)).toEqual(initial);
      expect(setConfigPath(initial, false as unknown as string, 42)).toEqual(initial);
    });

    it('returns obj unchanged when obj is not an object', () => {
      expect(setConfigPath(null as unknown as Record<string, unknown>, 'a.b', 1)).toBeNull();
      expect(setConfigPath(undefined as unknown as Record<string, unknown>, 'a.b', 1)).toBeUndefined();
      expect(setConfigPath(42 as unknown as Record<string, unknown>, 'a.b', 1)).toBe(42);
      expect(setConfigPath('string' as unknown as Record<string, unknown>, 'a.b', 1)).toBe('string');
      expect(setConfigPath(true as unknown as Record<string, unknown>, 'a.b', 1)).toBe(true);
    });
  });

  describe('Requirement 7: value может быть любым (в т.ч. undefined, null, массив, объект) — записывается как есть', () => {
    it('writes undefined value as-is (property exists with undefined value)', () => {
      const res = setConfigPath<{ a?: { b?: unknown } }>({}, 'a.b', undefined);
      expect(res).toEqual({ a: { b: undefined } });
      expect('b' in (res.a as object)).toBe(true);
      expect(res.a?.b).toBeUndefined();
    });

    it('writes null value as-is', () => {
      const res = setConfigPath<{ a?: { b?: unknown } }>({}, 'a.b', null);
      expect(res).toEqual({ a: { b: null } });
      expect(res.a?.b).toBeNull();
    });

    it('writes boolean values (true, false) as-is', () => {
      const res1 = setConfigPath({}, 'feature.enabled', true);
      expect(res1).toEqual({ feature: { enabled: true } });

      const res2 = setConfigPath({}, 'feature.debug', false);
      expect(res2).toEqual({ feature: { debug: false } });
    });

    it('writes numeric values (0, -0, NaN, Infinity, -Infinity) as-is', () => {
      const resZero = setConfigPath<{ nums?: { zero?: number } }>({}, 'nums.zero', 0);
      expect(resZero.nums?.zero).toBe(0);

      const resNegZero = setConfigPath<{ nums?: { negZero?: number } }>({}, 'nums.negZero', -0);
      expect(Object.is(resNegZero.nums?.negZero, -0)).toBe(true);

      const resNaN = setConfigPath<{ nums?: { nan?: number } }>({}, 'nums.nan', Number.NaN);
      expect(Number.isNaN(resNaN.nums?.nan)).toBe(true);

      const resInf = setConfigPath<{ nums?: { inf?: number } }>({}, 'nums.inf', Number.POSITIVE_INFINITY);
      expect(resInf.nums?.inf).toBe(Number.POSITIVE_INFINITY);
    });

    it('writes bigint value (0n, 1000n) as-is', () => {
      const res = setConfigPath<{ money?: { amount?: bigint } }>({}, 'money.amount', 1000n);
      expect(res.money?.amount).toBe(1000n);
    });

    it('writes empty string "" as-is', () => {
      const res = setConfigPath({}, 'prefix', '');
      expect(res).toEqual({ prefix: '' });
    });

    it('writes array as-is', () => {
      const arr = [1, 'two', { three: 3 }];
      const res = setConfigPath<{ items?: { list?: unknown } }>({}, 'items.list', arr);
      expect(res.items?.list).toBe(arr);
    });

    it('writes nested object as-is', () => {
      const complex = { foo: 'bar', list: [1, 2] };
      const res = setConfigPath<{ meta?: { extra?: unknown } }>({}, 'meta.extra', complex);
      expect(res.meta?.extra).toBe(complex);
    });

    it('writes symbol and function values as-is', () => {
      const sym = Symbol('token');
      const fn = () => 'test';
      const res1 = setConfigPath<{ meta?: { sym?: symbol } }>({}, 'meta.sym', sym);
      expect(res1.meta?.sym).toBe(sym);
      const res2 = setConfigPath<{ meta?: { fn?: () => string } }>({}, 'meta.fn', fn);
      expect(res2.meta?.fn).toBe(fn);
    });
  });

  describe('Requirement 8: Без throw, чистая функция', () => {
    it('never throws on odd paths (multiple dots, leading/trailing dots)', () => {
      const cfg = { a: { b: 1 } };
      expect(() => setConfigPath(cfg, '.', 'val')).not.toThrow();
      expect(() => setConfigPath(cfg, '..', 'val')).not.toThrow();
      expect(() => setConfigPath(cfg, '...', 'val')).not.toThrow();
      expect(() => setConfigPath(cfg, '.a.b.', 'val')).not.toThrow();
      expect(() => setConfigPath(cfg, 'a..b', 'val')).not.toThrow();
    });

    it('works on objects created with Object.create(null)', () => {
      const dict: Record<string, unknown> = Object.create(null);
      const inner: Record<string, unknown> = Object.create(null);
      inner.port = 3000;
      dict.server = inner;

      let res: Record<string, unknown> | undefined;
      expect(() => {
        res = setConfigPath(dict, 'server.port', 8080);
      }).not.toThrow();

      expect((res?.server as Record<string, unknown>)?.port).toBe(8080);
      expect(inner.port).toBe(3000);
    });

    it('never throws on unexpected inputs of any shape', () => {
      const badInputs: Array<[unknown, unknown, unknown]> = [
        [null, 'a.b', 1],
        [undefined, 'a.b', 1],
        [{}, '', 1],
        [[], '0', 'item'],
        [true, 'prop', 1],
        [12345, 'prop', 1],
        [Symbol('sym'), 'prop', 1],
        [{ [Symbol('key')]: 'val' }, 'key', 1],
      ];

      for (const [o, p, v] of badInputs) {
        expect(() =>
          setConfigPath(o as Record<string, unknown>, p as string, v),
        ).not.toThrow();
      }
    });
  });
});
