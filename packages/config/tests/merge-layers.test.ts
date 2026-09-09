import { describe, it, expect } from 'vitest';
import { mergeConfigLayers } from '../src/index.js';

describe('CFG-12 — mergeConfigLayers', () => {
  describe('Requirement 1: Нет слоёв / все пустые → {}', () => {
    it('returns an empty object when called with no arguments', () => {
      const result = mergeConfigLayers();
      expect(result).toEqual({});
      expect(Object.keys(result)).toHaveLength(0);
    });

    it('returns an empty object when called with a single empty object', () => {
      const empty = {};
      const result = mergeConfigLayers(empty);
      expect(result).toEqual({});
      expect(Object.keys(result)).toHaveLength(0);
      expect(result).not.toBe(empty);
    });

    it('returns an empty object when called with multiple empty objects', () => {
      const result = mergeConfigLayers({}, {}, {});
      expect(result).toEqual({});
      expect(Object.keys(result)).toHaveLength(0);
    });
  });

  describe('Requirement 2: Скаляры: более поздний слой переопределяет более ранний (last-wins)', () => {
    it('overrides numbers with later layers', () => {
      const result = mergeConfigLayers({ port: 3000 }, { port: 8080 });
      expect(result).toEqual({ port: 8080 });
    });

    it('overrides strings with later layers', () => {
      const result = mergeConfigLayers({ host: 'localhost' }, { host: '0.0.0.0' });
      expect(result).toEqual({ host: '0.0.0.0' });
    });

    it('overrides booleans with later layers', () => {
      const result1 = mergeConfigLayers({ debug: true }, { debug: false });
      expect(result1).toEqual({ debug: false });

      const result2 = mergeConfigLayers({ debug: false }, { debug: true });
      expect(result2).toEqual({ debug: true });
    });

    it('overrides BigInt values with later layers', () => {
      const result = mergeConfigLayers({ amount: 100n }, { amount: 200n });
      expect(result).toEqual({ amount: 200n });
    });

    it('preserves falsy scalar values (0, false, empty string) without treating them as missing', () => {
      const result = mergeConfigLayers(
        { count: 10, flag: true, name: 'default' },
        { count: 0, flag: false, name: '' },
      );
      expect(result).toEqual({ count: 0, flag: false, name: '' });
    });

    it('replaces scalar types when types differ between layers', () => {
      const result = mergeConfigLayers({ value: 123 }, { value: '123' });
      expect(result).toEqual({ value: '123' });
    });

    it('preserves disjoint keys across multiple layers', () => {
      const result = mergeConfigLayers(
        { a: 1, b: 2 },
        { c: 3, d: 4 },
        { e: 5 },
      );
      expect(result).toEqual({ a: 1, b: 2, c: 3, d: 4, e: 5 });
    });

    it('correctly applies last-wins across three or more layers', () => {
      const result = mergeConfigLayers(
        { key: 'first', shared: 1 },
        { key: 'second', other: true },
        { key: 'third', shared: 3 },
      );
      expect(result).toEqual({
        key: 'third',
        shared: 3,
        other: true,
      });
    });
  });

  describe('Requirement 3: Вложенные простые объекты сливаются рекурсивно', () => {
    it('merges single-level nested objects combining properties', () => {
      const result = mergeConfigLayers(
        { server: { host: 'localhost', port: 3000 } },
        { server: { port: 8080, ssl: true } },
      );
      expect(result).toEqual({
        server: { host: 'localhost', port: 8080, ssl: true },
      });
    });

    it('merges deeply nested objects recursively across multiple levels', () => {
      const result = mergeConfigLayers(
        {
          level1: {
            level2: {
              level3: {
                a: 1,
                b: 'keep',
              },
              sibling: 'preserve',
            },
            topSibling: true,
          },
        },
        {
          level1: {
            level2: {
              level3: {
                a: 99,
                c: 'added',
              },
            },
          },
        },
      );
      expect(result).toEqual({
        level1: {
          level2: {
            level3: {
              a: 99,
              b: 'keep',
              c: 'added',
            },
            sibling: 'preserve',
          },
          topSibling: true,
        },
      });
    });

    it('replaces scalar with an object if later layer provides an object', () => {
      const result = mergeConfigLayers(
        { database: 'postgres://localhost/test' },
        { database: { host: 'localhost', name: 'test' } },
      );
      expect(result).toEqual({
        database: { host: 'localhost', name: 'test' },
      });
    });

    it('replaces object with scalar if later layer provides a scalar', () => {
      const result = mergeConfigLayers(
        { database: { host: 'localhost', name: 'test' } },
        { database: 'postgres://localhost/test' },
      );
      expect(result).toEqual({
        database: 'postgres://localhost/test',
      });
    });

    it('handles object created with Object.create(null) as plain object', () => {
      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto.custom = 'value';
      const result = mergeConfigLayers(
        { base: { x: 1 } },
        { base: nullProto },
      );
      expect(result).toEqual({
        base: { x: 1, custom: 'value' },
      });
    });
  });

  describe('Requirement 4: Массивы заменяются более поздним слоем целиком', () => {
    it('replaces primitive arrays entirely instead of concatenating or merging', () => {
      const result = mergeConfigLayers(
        { origins: ['https://a.com', 'https://b.com'] },
        { origins: ['https://c.com'] },
      );
      expect(result).toEqual({ origins: ['https://c.com'] });
    });

    it('replaces non-empty array with an empty array if later layer defines empty array', () => {
      const result = mergeConfigLayers(
        { roles: ['admin', 'user', 'guest'] },
        { roles: [] },
      );
      expect(result).toEqual({ roles: [] });
    });

    it('replaces arrays of objects entirely without merging items', () => {
      const result = mergeConfigLayers(
        { items: [{ id: 1, active: true }, { id: 2, active: false }] },
        { items: [{ id: 1, active: false }] },
      );
      expect(result).toEqual({
        items: [{ id: 1, active: false }],
      });
    });

    it('replaces nested array inside objects entirely', () => {
      const result = mergeConfigLayers(
        { app: { tags: ['alpha', 'beta'], version: '1.0' } },
        { app: { tags: ['release'] } },
      );
      expect(result).toEqual({
        app: { tags: ['release'], version: '1.0' },
      });
    });

    it('replaces array with scalar or scalar with array', () => {
      const res1 = mergeConfigLayers({ val: ['a', 'b'] }, { val: 'scalar' });
      expect(res1).toEqual({ val: 'scalar' });

      const res2 = mergeConfigLayers({ val: 'scalar' }, { val: ['a', 'b'] });
      expect(res2).toEqual({ val: ['a', 'b'] });
    });
  });

  describe('Requirement 5: Значение undefined не переопределяет, null переопределяет', () => {
    it('does not override earlier scalar with undefined in later layer', () => {
      const result = mergeConfigLayers(
        { host: 'localhost', port: 3000 },
        { port: undefined },
      );
      expect(result).toEqual({ host: 'localhost', port: 3000 });
    });

    it('does not override earlier nested object with undefined in later layer', () => {
      const result = mergeConfigLayers(
        { nested: { x: 10, y: 20 } },
        { nested: undefined },
      );
      expect(result).toEqual({ nested: { x: 10, y: 20 } });
    });

    it('does not override nested property with undefined in later layer', () => {
      const result = mergeConfigLayers(
        { config: { a: 1, b: 2 } },
        { config: { a: undefined, c: 3 } },
      );
      expect(result).toEqual({ config: { a: 1, b: 2, c: 3 } });
    });

    it('does not override earlier array with undefined in later layer', () => {
      const result = mergeConfigLayers(
        { items: [1, 2, 3] },
        { items: undefined },
      );
      expect(result).toEqual({ items: [1, 2, 3] });
    });

    it('allows earlier undefined to be overridden by later defined value', () => {
      const result = mergeConfigLayers(
        { key: undefined },
        { key: 'present' },
      );
      expect(result).toEqual({ key: 'present' });
    });

    it('overrides scalar with explicit null in later layer', () => {
      const result = mergeConfigLayers(
        { timeout: 5000 },
        { timeout: null },
      );
      expect(result).toEqual({ timeout: null });
    });

    it('overrides nested object with explicit null in later layer', () => {
      const result = mergeConfigLayers(
        { database: { host: 'localhost', port: 5432 } },
        { database: null },
      );
      expect(result).toEqual({ database: null });
    });

    it('overrides array with explicit null in later layer', () => {
      const result = mergeConfigLayers(
        { origins: ['https://example.com'] },
        { origins: null },
      );
      expect(result).toEqual({ origins: null });
    });

    it('overrides earlier null with later scalar, object, or array', () => {
      const resScalar = mergeConfigLayers({ val: null }, { val: 'restored' });
      expect(resScalar).toEqual({ val: 'restored' });

      const resObj = mergeConfigLayers({ val: null }, { val: { nested: true } });
      expect(resObj).toEqual({ val: { nested: true } });

      const resArr = mergeConfigLayers({ val: null }, { val: [1, 2] });
      expect(resArr).toEqual({ val: [1, 2] });
    });
  });

  describe('Requirement 6: Не-простые значения трактуются как скаляры (заменяются, не сливаются)', () => {
    it('treats Date instances as scalars (replaces instead of merging properties)', () => {
      const d1 = new Date('2025-01-01T00:00:00.000Z');
      const d2 = new Date('2026-06-15T12:00:00.000Z');
      const result = mergeConfigLayers({ created: d1 }, { created: d2 });
      expect(result.created).toBe(d2);
      expect(result.created).toBeInstanceOf(Date);
      expect((result.created as Date).getTime()).toBe(d2.getTime());
    });

    it('treats functions as scalars (replaces instead of merging)', () => {
      const fn1 = () => 'first';
      const fn2 = () => 'second';
      const result = mergeConfigLayers({ handler: fn1 }, { handler: fn2 });
      expect(result.handler).toBe(fn2);
      expect((result.handler as () => string)()).toBe('second');
    });

    it('treats class instances as scalars (replaces instead of merging)', () => {
      class ServiceClient {
        constructor(public endpoint: string) {}
      }
      const s1 = new ServiceClient('https://api1.local');
      const s2 = new ServiceClient('https://api2.local');

      const result = mergeConfigLayers({ client: s1 }, { client: s2 });
      expect(result.client).toBe(s2);
      expect(result.client).toBeInstanceOf(ServiceClient);
      expect((result.client as ServiceClient).endpoint).toBe('https://api2.local');
    });

    it('treats RegExp, Map, and Set as scalars (replaces instead of merging)', () => {
      const r1 = /foo/g;
      const r2 = /bar/i;
      const m1 = new Map([['a', 1]]);
      const m2 = new Map([['b', 2]]);
      const set1 = new Set([1, 2]);
      const set2 = new Set([3, 4]);

      const result = mergeConfigLayers(
        { regex: r1, map: m1, set: set1 },
        { regex: r2, map: m2, set: set2 },
      );
      expect(result.regex).toBe(r2);
      expect(result.map).toBe(m2);
      expect(result.set).toBe(set2);
    });

    it('replaces a plain object with a Date instance or vice versa', () => {
      const d = new Date('2026-01-01T00:00:00.000Z');
      const res1 = mergeConfigLayers({ val: { day: 1, month: 1 } }, { val: d });
      expect(res1.val).toBe(d);

      const res2 = mergeConfigLayers({ val: d }, { val: { day: 1, month: 1 } });
      expect(res2).toEqual({ val: { day: 1, month: 1 } });
    });
  });

  describe('Requirement 7: Защита от prototype-pollution', () => {
    it('ignores __proto__ key at root level without polluting Object.prototype', () => {
      const malicious = JSON.parse('{"__proto__": {"pollutedRoot": true}}');
      const result = mergeConfigLayers({}, malicious);

      expect((result as Record<string, unknown>).pollutedRoot).toBeUndefined();
      expect(({} as Record<string, unknown>).pollutedRoot).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollutedRoot')).toBe(false);
    });

    it('ignores constructor key at root level without polluting Object.prototype', () => {
      const malicious = JSON.parse('{"constructor": {"prototype": {"pollutedConstructor": true}}}');
      const result = mergeConfigLayers({}, malicious);

      expect((result as Record<string, unknown>).pollutedConstructor).toBeUndefined();
      expect(({} as Record<string, unknown>).pollutedConstructor).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollutedConstructor')).toBe(false);
    });

    it('ignores prototype key at root level', () => {
      const malicious = { prototype: { maliciousField: 'danger' } };
      const result = mergeConfigLayers({}, malicious);

      expect((result as Record<string, unknown>).maliciousField).toBeUndefined();
      expect(({} as Record<string, unknown>).maliciousField).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'maliciousField')).toBe(false);
    });

    it('ignores nested __proto__, constructor, and prototype keys', () => {
      const maliciousNestedProto = {
        nested: JSON.parse('{"__proto__": {"pollutedNestedProto": true}}'),
      };
      const maliciousNestedCtor = {
        nested: JSON.parse('{"constructor": {"prototype": {"pollutedNestedCtor": true}}}'),
      };
      const maliciousNestedProtoProp = {
        nested: { prototype: { pollutedNestedProtoProp: true } },
      };

      const result = mergeConfigLayers(
        {},
        maliciousNestedProto,
        maliciousNestedCtor,
        maliciousNestedProtoProp,
      );

      expect(({} as Record<string, unknown>).pollutedNestedProto).toBeUndefined();
      expect(({} as Record<string, unknown>).pollutedNestedCtor).toBeUndefined();
      expect(({} as Record<string, unknown>).pollutedNestedProtoProp).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollutedNestedProto')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollutedNestedCtor')).toBe(false);
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'pollutedNestedProtoProp')).toBe(false);
      expect(result).toBeDefined();
    });
  });

  describe('Requirement 8: Входные объекты НЕ мутируются, без throw', () => {
    it('does not mutate input objects during merge', () => {
      const layer1 = {
        app: 'krona',
        server: { host: 'localhost', port: 3000 },
        tags: ['core', 'admin'],
      };
      const layer2 = {
        server: { port: 8080, ssl: true },
        tags: ['prod'],
      };

      const layer1Snapshot = JSON.parse(JSON.stringify(layer1));
      const layer2Snapshot = JSON.parse(JSON.stringify(layer2));

      mergeConfigLayers(layer1, layer2);

      expect(layer1).toEqual(layer1Snapshot);
      expect(layer2).toEqual(layer2Snapshot);
    });

    it('returns a new object and creates new nested objects (deep clone of merged paths)', () => {
      const layer1 = {
        nested: {
          inner: { val: 42 },
        },
        arr: [1, 2, 3],
      };

      const result = mergeConfigLayers(layer1);

      expect(result).toEqual(layer1);
      expect(result).not.toBe(layer1);
      expect(result.nested).not.toBe(layer1.nested);
      expect((result.nested as { inner: { val: number } }).inner).not.toBe(layer1.nested.inner);
      expect(result.arr).not.toBe(layer1.arr);
    });

    it('modifying result object does not alter any input layer', () => {
      const layer = {
        db: { pool: { min: 2, max: 10 } },
        hosts: ['primary'],
      };

      const result = mergeConfigLayers(layer);

      const dbObj = result.db as { pool: { min: number; max: number } };
      dbObj.pool.max = 999;
      (result.hosts as string[]).push('secondary');

      expect(layer.db.pool.max).toBe(10);
      expect(layer.hosts).toEqual(['primary']);
    });

    it('merges frozen objects successfully without throwing errors', () => {
      const frozen1 = Object.freeze({
        base: 'immutable',
        nested: Object.freeze({ a: 1, b: 2 }),
        list: Object.freeze(['x', 'y']),
      });
      const frozen2 = Object.freeze({
        nested: Object.freeze({ b: 20, c: 30 }),
        list: Object.freeze(['z']),
      });

      let result: Record<string, unknown> | undefined;
      expect(() => {
        result = mergeConfigLayers(
          frozen1 as unknown as Record<string, unknown>,
          frozen2 as unknown as Record<string, unknown>,
        );
      }).not.toThrow();

      expect(result).toEqual({
        base: 'immutable',
        nested: { a: 1, b: 20, c: 30 },
        list: ['z'],
      });
    });

    it('never throws on various edge inputs', () => {
      expect(() => mergeConfigLayers()).not.toThrow();
      expect(() => mergeConfigLayers({})).not.toThrow();
      expect(() => mergeConfigLayers({}, {}, {})).not.toThrow();
      expect(() =>
        mergeConfigLayers(
          { a: undefined, b: null },
          { b: undefined, c: 0 },
          { d: false, e: '' },
        ),
      ).not.toThrow();
    });
  });
});
