import { describe, it, expect } from 'vitest';
import {
  collectResults,
  partitionResults,
  ok,
  err,
  isOk,
  isErr,
  type Result,
} from '../src/index';

describe('PILOT-7: collectResults and partitionResults', () => {
  describe('collectResults', () => {
    it('returns ok([]) for an empty array', () => {
      const input: Result<number, string>[] = [];
      const res = collectResults(input);

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual([]);
        expect(Array.isArray(res.value)).toBe(true);
      }
    });

    it('returns ok([value]) for a single ok result', () => {
      const input = [ok(42)];
      const res = collectResults(input);

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual([42]);
      }
    });

    it('returns err(error) for a single err result', () => {
      const input = [err('failure')];
      const res = collectResults(input);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('failure');
      }
    });

    it('collects all ok values in exact order when all results are ok', () => {
      const input = [ok('first'), ok('second'), ok('third')];
      const res = collectResults(input);

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual(['first', 'second', 'third']);
      }
    });

    it('preserves diverse data types including BigInt, objects, and symbols', () => {
      const sym = Symbol('test');
      const obj = { id: 1, name: 'krona' };
      const arr = [10, 20];
      const big = 9007199254740993n;

      const input = [
        ok(sym),
        ok(obj),
        ok(arr),
        ok(big),
      ];

      const res = collectResults(input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value[0]).toBe(sym);
        expect(res.value[1]).toBe(obj);
        expect(res.value[2]).toBe(arr);
        expect(res.value[3]).toBe(big);
      }
    });

    it('preserves falsy values without misinterpreting them', () => {
      const input: Result<unknown, string>[] = [
        ok(0),
        ok(''),
        ok(false),
        ok(null),
        ok(undefined),
        ok(NaN),
      ];

      const res = collectResults(input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value[0]).toBe(0);
        expect(res.value[1]).toBe('');
        expect(res.value[2]).toBe(false);
        expect(res.value[3]).toBeNull();
        expect(res.value[4]).toBeUndefined();
        expect(Number.isNaN(res.value[5])).toBe(true);
      }
    });

    it('returns the first err when the first item is an error', () => {
      const input = [
        err('first-error'),
        ok(10),
        ok(20),
      ];
      const res = collectResults(input);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('first-error');
      }
    });

    it('returns the first err when an error is in the middle', () => {
      const input = [
        ok(1),
        ok(2),
        err('middle-error'),
        ok(4),
        err('subsequent-error'),
      ];
      const res = collectResults(input);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('middle-error');
      }
    });

    it('returns the error when it is the last item', () => {
      const input = [
        ok('a'),
        ok('b'),
        err('last-error'),
      ];
      const res = collectResults(input);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('last-error');
      }
    });

    it('short-circuits and does not inspect subsequent results after the first err', () => {
      let inspectedAfterError = false;

      const proxyItem: Result<number, string> = new Proxy(ok(999), {
        get(target, prop, receiver) {
          inspectedAfterError = true;
          return Reflect.get(target, prop, receiver);
        },
      });

      const input: Result<number, string>[] = [
        ok(1),
        err('stop'),
        proxyItem,
      ];

      const res = collectResults(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('stop');
      }
      expect(inspectedAfterError).toBe(false);
    });

    it('short-circuits on array index access past the first error', () => {
      let accessedIndex2 = false;
      const rawList = [ok(1), err('halt'), ok(3)];

      const proxyList = new Proxy(rawList, {
        get(target, prop, receiver) {
          if (prop === '2') {
            accessedIndex2 = true;
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const res = collectResults(proxyList);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBe('halt');
      }
      expect(accessedIndex2).toBe(false);
    });

    it('is a pure function and does not mutate the input array', () => {
      const original = [ok(1), ok(2), ok(3)];
      const frozen = Object.freeze([...original]);

      expect(() => collectResults(frozen)).not.toThrow();
      const res = collectResults(frozen);
      expect(isOk(res)).toBe(true);
      expect(frozen).toEqual(original);
    });

    it('returns a new array instance in ok value', () => {
      const input = [ok(1), ok(2)];
      const res = collectResults(input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).not.toBe(input);
      }
    });

    it('accepts readonly array type', () => {
      const readonlyInput: readonly Result<number, string>[] = [ok(10), ok(20)];
      const res = collectResults(readonlyInput);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual([10, 20]);
      }
    });

    it('never throws an exception on valid Result items', () => {
      expect(() => collectResults([])).not.toThrow();
      expect(() => collectResults([ok(1)])).not.toThrow();
      expect(() => collectResults([err('x')])).not.toThrow();
      expect(() => collectResults([ok(1), err('x')])).not.toThrow();
    });
  });

  describe('partitionResults', () => {
    it('returns { values: [], errors: [] } for an empty array', () => {
      const input: Result<number, string>[] = [];
      const res = partitionResults(input);

      expect(res).toEqual({ values: [], errors: [] });
      expect(Array.isArray(res.values)).toBe(true);
      expect(Array.isArray(res.errors)).toBe(true);
    });

    it('returns all values and empty errors when all are ok', () => {
      const input = [ok(10), ok(20), ok(30)];
      const res = partitionResults(input);

      expect(res.values).toEqual([10, 20, 30]);
      expect(res.errors).toEqual([]);
    });

    it('returns all errors and empty values when all are err', () => {
      const input = [err('e1'), err('e2'), err('e3')];
      const res = partitionResults(input);

      expect(res.values).toEqual([]);
      expect(res.errors).toEqual(['e1', 'e2', 'e3']);
    });

    it('partitions mixed successes and errors while preserving relative order', () => {
      const input = [
        ok('val-1'),
        err('err-1'),
        ok('val-2'),
        err('err-2'),
        ok('val-3'),
      ];
      const res = partitionResults(input);

      expect(res.values).toEqual(['val-1', 'val-2', 'val-3']);
      expect(res.errors).toEqual(['err-1', 'err-2']);
    });

    it('does not short-circuit and collects every error and success', () => {
      const input = [
        err('err-1'),
        ok(1),
        err('err-2'),
        ok(2),
        err('err-3'),
      ];
      const res = partitionResults(input);

      expect(res.values).toHaveLength(2);
      expect(res.errors).toHaveLength(3);
      expect(res.values).toEqual([1, 2]);
      expect(res.errors).toEqual(['err-1', 'err-2', 'err-3']);
    });

    it('preserves falsy values in both values and errors', () => {
      const input: Result<unknown, unknown>[] = [
        ok(0),
        err(0),
        ok(''),
        err(''),
        ok(false),
        err(false),
        ok(null),
        err(null),
        ok(undefined),
        err(undefined),
      ];

      const res = partitionResults(input);

      expect(res.values).toEqual([0, '', false, null, undefined]);
      expect(res.errors).toEqual([0, '', false, null, undefined]);
    });

    it('preserves object identities without cloning payloads', () => {
      const valObj = { type: 'val' };
      const errObj = new Error('test-err');

      const input = [ok(valObj), err(errObj)];
      const res = partitionResults(input);

      expect(res.values[0]).toBe(valObj);
      expect(res.errors[0]).toBe(errObj);
    });

    it('is a pure function and does not mutate the input array', () => {
      const original = [ok(1), err('e'), ok(2)];
      const frozen = Object.freeze([...original]);

      expect(() => partitionResults(frozen)).not.toThrow();
      const res = partitionResults(frozen);

      expect(res.values).toEqual([1, 2]);
      expect(res.errors).toEqual(['e']);
      expect(frozen).toEqual(original);
    });

    it('returns new array instances for values and errors', () => {
      const input = [ok(1), err('e')];
      const res = partitionResults(input);

      expect(res.values).not.toBe(input);
      expect(res.errors).not.toBe(input);
    });

    it('accepts readonly array type', () => {
      const readonlyInput: readonly Result<number, string>[] = [ok(1), err('e')];
      const res = partitionResults(readonlyInput);

      expect(res.values).toEqual([1]);
      expect(res.errors).toEqual(['e']);
    });

    it('never throws an exception on valid Result items', () => {
      expect(() => partitionResults([])).not.toThrow();
      expect(() => partitionResults([ok(1)])).not.toThrow();
      expect(() => partitionResults([err('x')])).not.toThrow();
    });
  });

  describe('invariants and algebraic consistency', () => {
    it('satisfies collectResults(xs) == ok(partitionResults(xs).values) when there are no errors', () => {
      const input = [ok(1), ok(2), ok(3), ok(4)];
      const collected = collectResults(input);
      const partitioned = partitionResults(input);

      expect(partitioned.errors).toHaveLength(0);
      expect(isOk(collected)).toBe(true);
      if (collected.ok) {
        expect(collected.value).toEqual(partitioned.values);
      }
    });

    it('satisfies collectResults(xs) == err(partitionResults(xs).errors[0]) when there are errors', () => {
      const input = [ok(10), err('first-err'), ok(20), err('second-err')];
      const collected = collectResults(input);
      const partitioned = partitionResults(input);

      expect(partitioned.errors.length).toBeGreaterThan(0);
      expect(isErr(collected)).toBe(true);
      if (!collected.ok) {
        expect(collected.error).toBe(partitioned.errors[0]);
      }
    });

    it('partitionResults values and errors count always sums to input length', () => {
      const testCases = [
        [],
        [ok(1)],
        [err('e')],
        [ok(1), ok(2)],
        [ok(1), err('e'), ok(3)],
        [err('e1'), err('e2'), err('e3')],
      ];

      for (const input of testCases) {
        const partitioned = partitionResults(input);
        expect(partitioned.values.length + partitioned.errors.length).toBe(input.length);
      }
    });

    it('property-based randomized testing over 100 random sequences', () => {
      let seed = 98765;
      function nextRand(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      }

      for (let i = 0; i < 100; i++) {
        const length = Math.floor(nextRand() * 25); // 0 to 24
        const items: Result<number, string>[] = [];
        const expectedValues: number[] = [];
        const expectedErrors: string[] = [];

        for (let j = 0; j < length; j++) {
          const isSuccess = nextRand() > 0.4;
          if (isSuccess) {
            const val = Math.floor(nextRand() * 1000);
            items.push(ok(val));
            expectedValues.push(val);
          } else {
            const errStr = `err-${j}-${Math.floor(nextRand() * 1000)}`;
            items.push(err(errStr));
            expectedErrors.push(errStr);
          }
        }

        // Test partitionResults
        const part = partitionResults(items);
        expect(part.values, `Iteration ${i}: partition values mismatch`).toEqual(expectedValues);
        expect(part.errors, `Iteration ${i}: partition errors mismatch`).toEqual(expectedErrors);
        expect(part.values.length + part.errors.length).toBe(length);

        // Test collectResults
        const coll = collectResults(items);
        if (expectedErrors.length === 0) {
          expect(isOk(coll), `Iteration ${i}: expected ok`).toBe(true);
          if (coll.ok) {
            expect(coll.value).toEqual(expectedValues);
          }
        } else {
          expect(isErr(coll), `Iteration ${i}: expected err`).toBe(true);
          if (!coll.ok) {
            expect(coll.error).toBe(expectedErrors[0]);
          }
        }
      }
    });
  });
});
