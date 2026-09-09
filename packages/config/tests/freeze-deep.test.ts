import { describe, it, expect } from 'vitest';
import { freezeDeep } from '../src/index.js';

describe('CFG-13 — freezeDeep', () => {
  describe('Requirement 1: Примитивы возвращаются как есть', () => {
    it('returns string primitives as-is without modification', () => {
      expect(freezeDeep('hello')).toBe('hello');
      expect(freezeDeep('')).toBe('');
    });

    it('returns number primitives as-is including edge numbers', () => {
      expect(freezeDeep(42)).toBe(42);
      expect(freezeDeep(0)).toBe(0);
      expect(freezeDeep(-0)).toBe(-0);
      expect(freezeDeep(3.14159)).toBe(3.14159);
      expect(freezeDeep(Infinity)).toBe(Infinity);
      expect(freezeDeep(-Infinity)).toBe(-Infinity);
      expect(Number.isNaN(freezeDeep(NaN))).toBe(true);
    });

    it('returns boolean primitives as-is', () => {
      expect(freezeDeep(true)).toBe(true);
      expect(freezeDeep(false)).toBe(false);
    });

    it('returns null and undefined as-is', () => {
      expect(freezeDeep(null)).toBeNull();
      expect(freezeDeep(undefined)).toBeUndefined();
    });

    it('returns bigint primitives as-is', () => {
      expect(freezeDeep(0n)).toBe(0n);
      expect(freezeDeep(100n)).toBe(100n);
      expect(freezeDeep(-999999999999999999n)).toBe(-999999999999999999n);
    });

    it('returns symbol primitives as-is', () => {
      const sym = Symbol('config-sym');
      expect(freezeDeep(sym)).toBe(sym);
      const symFor = Symbol.for('krona.config.test');
      expect(freezeDeep(symFor)).toBe(symFor);
    });
  });

  describe('Requirement 2: Простой объект — рекурсивная заморозка на месте', () => {
    it('freezes a shallow plain object in-place and returns the same reference', () => {
      const obj = { host: 'localhost', port: 3000 };
      const result = freezeDeep(obj);

      expect(result).toBe(obj);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(obj)).toBe(true);
    });

    it('freezes an empty object in-place', () => {
      const empty = {};
      const result = freezeDeep(empty);

      expect(result).toBe(empty);
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('freezes an object created with Object.create(null)', () => {
      const nullProto = Object.create(null) as Record<string, unknown>;
      nullProto.key = 'value';
      nullProto.nested = { count: 10 };

      const result = freezeDeep(nullProto);

      expect(result).toBe(nullProto);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.nested)).toBe(true);
    });

    it('recursively freezes nested plain objects at multiple levels', () => {
      const deepConfig = {
        server: {
          http: {
            port: 8080,
            ssl: {
              enabled: true,
              cert: 'path/to/cert',
            },
          },
        },
        database: {
          pool: {
            min: 2,
            max: 10,
          },
        },
      };

      const result = freezeDeep(deepConfig);

      expect(result).toBe(deepConfig);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.server)).toBe(true);
      expect(Object.isFrozen(result.server.http)).toBe(true);
      expect(Object.isFrozen(result.server.http.ssl)).toBe(true);
      expect(Object.isFrozen(result.database)).toBe(true);
      expect(Object.isFrozen(result.database.pool)).toBe(true);
    });

    it('prevents modification, addition, and deletion of properties on frozen objects', () => {
      const config = {
        name: 'krona',
        nested: { count: 1 },
      };

      const result = freezeDeep(config);

      expect(() => {
        (result as Record<string, unknown>).name = 'other';
      }).toThrow(TypeError);

      expect(() => {
        (result.nested as Record<string, unknown>).count = 2;
      }).toThrow(TypeError);

      expect(() => {
        (result as Record<string, unknown>).newProp = 123;
      }).toThrow(TypeError);

      expect(() => {
        delete (result as Record<string, unknown>).name;
      }).toThrow(TypeError);
    });
  });

  describe('Requirement 3: Массивы — элементы замораживаются рекурсивно, затем сам массив', () => {
    it('freezes an empty array in-place', () => {
      const arr: number[] = [];
      const result = freezeDeep(arr);

      expect(result).toBe(arr);
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('freezes arrays of primitive values in-place', () => {
      const numbers = [1, 2, 3];
      const result = freezeDeep(numbers);

      expect(result).toBe(numbers);
      expect(Object.isFrozen(result)).toBe(true);

      expect(() => {
        result.push(4);
      }).toThrow(TypeError);
      expect(() => {
        result[0] = 99;
      }).toThrow(TypeError);
    });

    it('freezes arrays containing objects and freezes each object element', () => {
      const list = [
        { id: 'a', active: true },
        { id: 'b', active: false, meta: { tag: 'vip' } },
      ];

      const result = freezeDeep(list);

      expect(result).toBe(list);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result[0])).toBe(true);
      expect(Object.isFrozen(result[1])).toBe(true);
      expect(Object.isFrozen(result[1]?.meta)).toBe(true);

      expect(() => {
        (result[0] as Record<string, unknown>).active = false;
      }).toThrow(TypeError);
    });

    it('freezes nested arrays recursively', () => {
      const matrix = [
        [1, 2],
        [3, [4, 5]],
      ];

      const result = freezeDeep(matrix);

      expect(result).toBe(matrix);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result[0])).toBe(true);
      expect(Object.isFrozen(result[1])).toBe(true);
      expect(Object.isFrozen(result[1]?.[1])).toBe(true);
    });

    it('freezes complex mixed structures of objects and arrays', () => {
      const config = {
        routes: [
          {
            path: '/api/v1',
            middleware: ['auth', 'rateLimit'],
            handlers: [{ name: 'getUsers', roles: ['admin', 'viewer'] }],
          },
        ],
      };

      const result = freezeDeep(config);

      expect(result).toBe(config);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.routes)).toBe(true);
      expect(Object.isFrozen(result.routes[0])).toBe(true);
      expect(Object.isFrozen(result.routes[0]?.middleware)).toBe(true);
      expect(Object.isFrozen(result.routes[0]?.handlers)).toBe(true);
      expect(Object.isFrozen(result.routes[0]?.handlers[0])).toBe(true);
      expect(Object.isFrozen(result.routes[0]?.handlers[0]?.roles)).toBe(true);
    });
  });

  describe('Requirement 4: Циклические ссылки обрабатываются без бесконечной рекурсии (WeakSet)', () => {
    it('handles a self-referencing object without stack overflow', () => {
      interface CircularObj {
        id: string;
        self?: CircularObj;
      }
      const obj: CircularObj = { id: 'self-ref' };
      obj.self = obj;

      const result = freezeDeep(obj);

      expect(result).toBe(obj);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.self).toBe(obj);
      expect(Object.isFrozen(result.self)).toBe(true);
    });

    it('handles mutually circular objects without stack overflow', () => {
      interface NodeA {
        name: string;
        partner?: NodeB;
      }
      interface NodeB {
        name: string;
        partner?: NodeA;
      }

      const a: NodeA = { name: 'NodeA' };
      const b: NodeB = { name: 'NodeB' };
      a.partner = b;
      b.partner = a;

      const result = freezeDeep(a);

      expect(result).toBe(a);
      expect(Object.isFrozen(a)).toBe(true);
      expect(Object.isFrozen(b)).toBe(true);
      expect(a.partner).toBe(b);
      expect(b.partner).toBe(a);
    });

    it('handles self-referencing arrays without stack overflow', () => {
      const arr: unknown[] = [1, 2];
      arr.push(arr);

      const result = freezeDeep(arr);

      expect(result).toBe(arr);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result[2]).toBe(arr);
    });

    it('handles mixed object and array circular references', () => {
      interface MixedCirc {
        list: unknown[];
      }
      const obj: MixedCirc = { list: [] };
      obj.list.push(obj);

      const result = freezeDeep(obj);

      expect(result).toBe(obj);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.list)).toBe(true);
      expect(result.list[0]).toBe(obj);
    });

    it('handles diamond-shaped repeated references (DAG) correctly', () => {
      const sharedLeaf = { value: 100 };
      const root = {
        left: { child: sharedLeaf },
        right: { child: sharedLeaf },
        direct: sharedLeaf,
      };

      const result = freezeDeep(root);

      expect(result).toBe(root);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.left)).toBe(true);
      expect(Object.isFrozen(result.right)).toBe(true);
      expect(Object.isFrozen(sharedLeaf)).toBe(true);
      expect(result.left.child).toBe(sharedLeaf);
      expect(result.right.child).toBe(sharedLeaf);
    });
  });

  describe('Requirement 5: Уже замороженные узлы не обходятся повторно', () => {
    it('handles pre-frozen root object gracefully', () => {
      const preFrozen = Object.freeze({ a: 1, b: 'ready' });
      const result = freezeDeep(preFrozen);

      expect(result).toBe(preFrozen);
      expect(Object.isFrozen(result)).toBe(true);
    });

    it('handles pre-frozen nested objects and arrays without error', () => {
      const preFrozenChild = Object.freeze({ score: 10 });
      const preFrozenArray = Object.freeze(['a', 'b']);
      const parent = {
        child: preFrozenChild,
        items: preFrozenArray,
        status: 'active',
      };

      const result = freezeDeep(parent);

      expect(result).toBe(parent);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.child)).toBe(true);
      expect(Object.isFrozen(result.items)).toBe(true);
    });

    it('freezes unfrozen siblings even if one child is already frozen', () => {
      const alreadyFrozen = Object.freeze({ x: 1 });
      const notFrozen = { y: 2 };
      const container = { alreadyFrozen, notFrozen };

      const result = freezeDeep(container);

      expect(result).toBe(container);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.alreadyFrozen)).toBe(true);
      expect(Object.isFrozen(result.notFrozen)).toBe(true);
    });
  });

  describe('Requirement 6: Не-простые объекты замораживаются поверхностно', () => {
    it('freezes Date instances shallowly and preserves Date methods', () => {
      const date = new Date('2026-09-10T12:00:00.000Z');
      const result = freezeDeep(date);

      expect(result).toBe(date);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.toISOString()).toBe('2026-09-10T12:00:00.000Z');
    });

    it('freezes Date inside a plain object', () => {
      const config = {
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        version: '1.0.0',
      };

      const result = freezeDeep(config);

      expect(result).toBe(config);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.createdAt)).toBe(true);
      expect(result.createdAt.getTime()).toBe(config.createdAt.getTime());
    });

    it('freezes class instances shallowly without recursing into internals', () => {
      class ServiceClient {
        public internalConfig = { timeoutMs: 5000 };
        constructor(public endpoint: string) {}
      }

      const client = new ServiceClient('https://api.krona.local');
      const result = freezeDeep(client);

      expect(result).toBe(client);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.endpoint).toBe('https://api.krona.local');
    });

    it('freezes RegExp instances shallowly', () => {
      const pattern = /^https?:\/\//i;
      const result = freezeDeep(pattern);

      expect(result).toBe(pattern);
      expect(Object.isFrozen(result)).toBe(true);
      expect(result.test('https://krona.local')).toBe(true);
    });

    it('freezes Map and Set instances shallowly', () => {
      const map = new Map<string, number>([['port', 8080]]);
      const set = new Set<string>(['admin', 'editor']);

      const resultObj = freezeDeep({ map, set });

      expect(Object.isFrozen(resultObj)).toBe(true);
      expect(Object.isFrozen(resultObj.map)).toBe(true);
      expect(Object.isFrozen(resultObj.set)).toBe(true);
      expect(resultObj.map.get('port')).toBe(8080);
      expect(resultObj.set.has('admin')).toBe(true);
    });
  });

  describe('Requirement 7: Возвращаемый тип T и отсутствие throw', () => {
    it('preserves strong TypeScript types on returned value', () => {
      interface AppConfig {
        host: string;
        port: number;
        ssl: boolean;
        tags?: string[];
      }

      const config: AppConfig = {
        host: '127.0.0.1',
        port: 9000,
        ssl: false,
        tags: ['web', 'backend'],
      };

      const frozenConfig: AppConfig = freezeDeep(config);

      expect(frozenConfig.host).toBe('127.0.0.1');
      expect(frozenConfig.port).toBe(9000);
      expect(frozenConfig.ssl).toBe(false);
      expect(frozenConfig.tags).toEqual(['web', 'backend']);
    });

    it('does not throw on null, undefined, primitives, or any valid input', () => {
      expect(() => freezeDeep(null)).not.toThrow();
      expect(() => freezeDeep(undefined)).not.toThrow();
      expect(() => freezeDeep('')).not.toThrow();
      expect(() => freezeDeep(0)).not.toThrow();
      expect(() => freezeDeep(false)).not.toThrow();
      expect(() => freezeDeep({})).not.toThrow();
      expect(() => freezeDeep([])).not.toThrow();
      expect(() => freezeDeep(new Date())).not.toThrow();
    });
  });
});
