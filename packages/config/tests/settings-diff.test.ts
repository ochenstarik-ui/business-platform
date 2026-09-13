import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  diffSettingsValues,
  type SettingsDiff,
  type SettingsChange,
  type SettingsChangeKind,
  type SettingsValue,
} from '../src/index.js';

describe('FND-CFG-3 — diffSettingsValues', () => {
  function expectOk(result: Result<SettingsDiff, ValidationError>): SettingsDiff {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError(result: Result<SettingsDiff, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): Record<string, unknown> {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('Surface & exports', () => {
    it('exports diffSettingsValues function', () => {
      expect(typeof diffSettingsValues).toBe('function');
    });

    it('type coverage for SettingsChangeKind, SettingsChange, SettingsDiff, SettingsValue', () => {
      const kind: SettingsChangeKind = 'added';
      const change: SettingsChange = { key: 'sample', change: kind };
      const diff: SettingsDiff = { changes: [change] };
      const valStr: SettingsValue = 'hello';
      const valBool: SettingsValue = true;
      const valArr: SettingsValue = ['a', 'b'];

      expect(diff.changes[0].key).toBe('sample');
      expect(valStr).toBe('hello');
      expect(valBool).toBe(true);
      expect(valArr).toHaveLength(2);
    });
  });

  describe('Requirement 1: Input type validation (previous / next)', () => {
    it('returns err(field: "previous", reason: "invalid_type") when previous is null or undefined', () => {
      for (const val of [null, undefined]) {
        const err = expectError(diffSettingsValues(val, {}));
        const details = getDetails(err);
        expect(details.field).toBe('previous');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "previous", reason: "invalid_type") when previous is a primitive', () => {
      for (const primitive of [123, 0, -1, NaN, Infinity, 'string', true, false, 42n, Symbol('test')]) {
        const err = expectError(diffSettingsValues(primitive, {}));
        const details = getDetails(err);
        expect(details.field).toBe('previous');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "previous", reason: "invalid_type") when previous is an array', () => {
      for (const arr of [[], [1, 2], ['a', 'b']]) {
        const err = expectError(diffSettingsValues(arr, {}));
        const details = getDetails(err);
        expect(details.field).toBe('previous');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "previous", reason: "invalid_type") when previous is a function', () => {
      const fn = () => {};
      const err = expectError(diffSettingsValues(fn, {}));
      const details = getDetails(err);
      expect(details.field).toBe('previous');
      expect(details.reason).toBe('invalid_type');
    });

    it('returns err(field: "next", reason: "invalid_type") when next is null or undefined', () => {
      for (const val of [null, undefined]) {
        const err = expectError(diffSettingsValues({}, val));
        const details = getDetails(err);
        expect(details.field).toBe('next');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "next", reason: "invalid_type") when next is a primitive', () => {
      for (const primitive of [123, 0, -1, NaN, Infinity, 'string', true, false, 42n, Symbol('test')]) {
        const err = expectError(diffSettingsValues({}, primitive));
        const details = getDetails(err);
        expect(details.field).toBe('next');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "next", reason: "invalid_type") when next is an array', () => {
      for (const arr of [[], [1, 2], ['a', 'b']]) {
        const err = expectError(diffSettingsValues({}, arr));
        const details = getDetails(err);
        expect(details.field).toBe('next');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "next", reason: "invalid_type") when next is a function', () => {
      const fn = () => {};
      const err = expectError(diffSettingsValues({}, fn));
      const details = getDetails(err);
      expect(details.field).toBe('next');
      expect(details.reason).toBe('invalid_type');
    });

    it('evaluates previous before next when both are invalid', () => {
      const err = expectError(diffSettingsValues(null, null));
      const details = getDetails(err);
      expect(details.field).toBe('previous');
      expect(details.reason).toBe('invalid_type');
    });
  });

  describe('Requirement 2: Value types validation (string | boolean | string[])', () => {
    it('returns err(field: <key>, reason: "invalid_value") for non-allowed types in previous', () => {
      const invalidValues = [
        123,
        0,
        null,
        undefined,
        { nested: 'object' },
        42n,
        Symbol('sym'),
        () => {},
      ];

      for (const val of invalidValues) {
        const err = expectError(diffSettingsValues({ badKey: val }, {}));
        const details = getDetails(err);
        expect(details.field).toBe('badKey');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('returns err(field: <key>, reason: "invalid_value") for non-allowed types in next', () => {
      const invalidValues = [
        123,
        0,
        null,
        undefined,
        { nested: 'object' },
        42n,
        Symbol('sym'),
        () => {},
      ];

      for (const val of invalidValues) {
        const err = expectError(diffSettingsValues({}, { invalidNextKey: val }));
        const details = getDetails(err);
        expect(details.field).toBe('invalidNextKey');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('returns err(field: <key>, reason: "invalid_value") for arrays containing non-strings in previous', () => {
      const invalidArrays = [
        [1, 2],
        ['valid', 2],
        [null],
        ['valid', null],
        [undefined],
        ['valid', undefined],
        [true],
        ['valid', false],
        [{}],
        [['nested']],
      ];

      for (const arr of invalidArrays) {
        const err = expectError(diffSettingsValues({ arrKey: arr }, {}));
        const details = getDetails(err);
        expect(details.field).toBe('arrKey');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('returns err(field: <key>, reason: "invalid_value") for arrays containing non-strings in next', () => {
      const invalidArrays = [
        [1, 2],
        ['valid', 2],
        [null],
        ['valid', null],
        [undefined],
        ['valid', undefined],
        [true],
        ['valid', false],
        [{}],
        [['nested']],
      ];

      for (const arr of invalidArrays) {
        const err = expectError(diffSettingsValues({}, { arrKey: arr }));
        const details = getDetails(err);
        expect(details.field).toBe('arrKey');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('accepts valid string, boolean, and empty/non-empty string array values', () => {
      const res = expectOk(
        diffSettingsValues(
          { s: 'str', b: true, b2: false, a0: [], a1: ['x', 'y'] },
          { s: 'str', b: true, b2: false, a0: [], a1: ['x', 'y'] }
        )
      );
      expect(res.changes).toEqual([]);
    });

    it('does NOT leak invalid value in error details or error message', () => {
      const secretToken = 'super-secret-sensitive-token-999';
      const err = expectError(diffSettingsValues({ apiKey: { secret: secretToken } }, {}));
      const details = getDetails(err);
      expect(details.field).toBe('apiKey');
      expect(details.reason).toBe('invalid_value');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain(secretToken);
      expect(err.message).not.toContain(secretToken);
    });
  });

  describe('Requirement 3: Detecting changes (added, removed, changed)', () => {
    it('detects added keys', () => {
      const diff = expectOk(
        diffSettingsValues(
          {},
          { title: 'New App', enabled: true, tags: ['v1'] }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'enabled', change: 'added' },
        { key: 'tags', change: 'added' },
        { key: 'title', change: 'added' },
      ]);
    });

    it('detects removed keys', () => {
      const diff = expectOk(
        diffSettingsValues(
          { title: 'Old App', enabled: false, tags: ['legacy'] },
          {}
        )
      );
      expect(diff.changes).toEqual([
        { key: 'enabled', change: 'removed' },
        { key: 'tags', change: 'removed' },
        { key: 'title', change: 'removed' },
      ]);
    });

    it('detects changed string values', () => {
      const diff = expectOk(
        diffSettingsValues(
          { title: 'Alpha' },
          { title: 'Beta' }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'title', change: 'changed' },
      ]);
    });

    it('detects changed boolean values', () => {
      const diff = expectOk(
        diffSettingsValues(
          { active: true },
          { active: false }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'active', change: 'changed' },
      ]);
    });

    it('detects changed multiselect array values', () => {
      const diff = expectOk(
        diffSettingsValues(
          { roles: ['admin', 'viewer'] },
          { roles: ['admin', 'editor'] }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'roles', change: 'changed' },
      ]);
    });

    it('omits unchanged values from result', () => {
      const diff = expectOk(
        diffSettingsValues(
          {
            sameStr: 'hello',
            sameBool: true,
            sameBoolFalse: false,
            sameArr: ['a', 'b'],
            changedStr: 'old',
          },
          {
            sameStr: 'hello',
            sameBool: true,
            sameBoolFalse: false,
            sameArr: ['a', 'b'],
            changedStr: 'new',
          }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'changedStr', change: 'changed' },
      ]);
    });

    it('handles combination of added, removed, changed and unchanged keys', () => {
      const diff = expectOk(
        diffSettingsValues(
          {
            kept: 'same',
            toRemove: 'bye',
            toModify: 'before',
          },
          {
            kept: 'same',
            toModify: 'after',
            toAdd: 'welcome',
          }
        )
      );
      expect(diff.changes).toEqual([
        { key: 'toAdd', change: 'added' },
        { key: 'toModify', change: 'changed' },
        { key: 'toRemove', change: 'removed' },
      ]);
    });
  });

  describe('Requirement 4: Value comparison rules', () => {
    it('compares strings and booleans strictly without type coercion', () => {
      // 'true' !== true
      const d1 = expectOk(diffSettingsValues({ flag: 'true' }, { flag: true }));
      expect(d1.changes).toEqual([{ key: 'flag', change: 'changed' }]);

      // 'false' !== false
      const d2 = expectOk(diffSettingsValues({ flag: 'false' }, { flag: false }));
      expect(d2.changes).toEqual([{ key: 'flag', change: 'changed' }]);

      // '1' !== true
      const d3 = expectOk(diffSettingsValues({ flag: '1' }, { flag: true }));
      expect(d3.changes).toEqual([{ key: 'flag', change: 'changed' }]);

      // '0' !== false
      const d4 = expectOk(diffSettingsValues({ flag: '0' }, { flag: false }));
      expect(d4.changes).toEqual([{ key: 'flag', change: 'changed' }]);

      // '' !== false
      const d5 = expectOk(diffSettingsValues({ flag: '' }, { flag: false }));
      expect(d5.changes).toEqual([{ key: 'flag', change: 'changed' }]);
    });

    it('compares arrays by composition regardless of element order', () => {
      // ['a', 'b'] equals ['b', 'a']
      const d1 = expectOk(
        diffSettingsValues(
          { perms: ['read', 'write'] },
          { perms: ['write', 'read'] }
        )
      );
      expect(d1.changes).toEqual([]);

      // 3 elements reordered
      const d2 = expectOk(
        diffSettingsValues(
          { perms: ['x', 'y', 'z'] },
          { perms: ['z', 'x', 'y'] }
        )
      );
      expect(d2.changes).toEqual([]);

      // duplicate handling: same counts of duplicates in different order
      const d3 = expectOk(
        diffSettingsValues(
          { tags: ['a', 'b', 'a'] },
          { tags: ['a', 'a', 'b'] }
        )
      );
      expect(d3.changes).toEqual([]);
    });

    it('marks array as changed when elements differ or counts differ', () => {
      // different elements
      const d1 = expectOk(
        diffSettingsValues(
          { perms: ['read', 'write'] },
          { perms: ['read', 'execute'] }
        )
      );
      expect(d1.changes).toEqual([{ key: 'perms', change: 'changed' }]);

      // different lengths / subsets
      const d2 = expectOk(
        diffSettingsValues(
          { perms: ['read', 'write'] },
          { perms: ['read'] }
        )
      );
      expect(d2.changes).toEqual([{ key: 'perms', change: 'changed' }]);

      // different duplicate counts
      const d3 = expectOk(
        diffSettingsValues(
          { tags: ['a', 'a', 'b'] },
          { tags: ['a', 'b'] }
        )
      );
      expect(d3.changes).toEqual([{ key: 'tags', change: 'changed' }]);

      // empty array vs non-empty array
      const d4 = expectOk(
        diffSettingsValues(
          { tags: [] },
          { tags: ['a'] }
        )
      );
      expect(d4.changes).toEqual([{ key: 'tags', change: 'changed' }]);
    });

    it('marks as changed when key changes type (e.g. string vs array, boolean vs array)', () => {
      const d1 = expectOk(
        diffSettingsValues(
          { item: 'value' },
          { item: ['value'] }
        )
      );
      expect(d1.changes).toEqual([{ key: 'item', change: 'changed' }]);

      const d2 = expectOk(
        diffSettingsValues(
          { item: true },
          { item: 'true' }
        )
      );
      expect(d2.changes).toEqual([{ key: 'item', change: 'changed' }]);

      const d3 = expectOk(
        diffSettingsValues(
          { item: false },
          { item: [] }
        )
      );
      expect(d3.changes).toEqual([{ key: 'item', change: 'changed' }]);
    });
  });

  describe('Requirement 5: Deterministic order of changes', () => {
    it('orders changes by key ascending via </>, without localeCompare', () => {
      const previous = {
        zeta: '1',
        beta: '2',
        Alpha: '3',
        gamma: '4',
        alpha: '5',
      };
      const next = {
        zeta: '10',
        beta: '20',
        Alpha: '30',
        gamma: '40',
        alpha: '50',
      };

      const diff = expectOk(diffSettingsValues(previous, next));
      const keys = diff.changes.map((c) => c.key);

      // In ASCII/Unicode: 'Alpha' (65) < 'alpha' (97) < 'beta' < 'gamma' < 'zeta'
      // Note: localeCompare might put 'alpha' before 'Alpha' depending on locale.
      // Strict </>-sorting ensures 'Alpha' comes before 'alpha'.
      expect(keys).toEqual(['Alpha', 'alpha', 'beta', 'gamma', 'zeta']);

      for (let i = 0; i < keys.length - 1; i++) {
        expect(keys[i] < keys[i + 1]).toBe(true);
      }
    });

    it('maintains deterministic sorting regardless of property insertion order in inputs', () => {
      const obj1A = { c: '3', a: '1', b: '2' };
      const obj1B = { a: '1', c: '3', b: '2' };
      const obj2A = { b: '20', a: '10', c: '30' };
      const obj2B = { c: '30', b: '20', a: '10' };

      const diffA = expectOk(diffSettingsValues(obj1A, obj2A));
      const diffB = expectOk(diffSettingsValues(obj1B, obj2B));

      expect(diffA.changes.map((c) => c.key)).toEqual(['a', 'b', 'c']);
      expect(diffB.changes.map((c) => c.key)).toEqual(['a', 'b', 'c']);
    });

    it('is reproducible across multiple randomized executions', () => {
      const keysSource = ['omega', 'delta', 'sigma', 'tau', 'mu', 'lambda', 'kappa', 'iota', 'eta', 'theta'];
      const prev: Record<string, string> = {};
      const next: Record<string, string> = {};

      for (const k of keysSource) {
        prev[k] = 'old';
        next[k] = 'new';
      }

      const expectedSortedKeys = [...keysSource].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

      for (let run = 0; run < 10; run++) {
        const diff = expectOk(diffSettingsValues(prev, next));
        const resKeys = diff.changes.map((c) => c.key);
        expect(resKeys).toEqual(expectedSortedKeys);
      }
    });
  });

  describe('Requirement 6: Empty inputs and no changes', () => {
    it('returns ok({ changes: [] }) when both inputs are empty objects', () => {
      const diff = expectOk(diffSettingsValues({}, {}));
      expect(diff.changes).toEqual([]);
    });

    it('returns ok({ changes: [] }) when all keys have identical values', () => {
      const diff = expectOk(
        diffSettingsValues(
          { a: 'hello', b: false, c: ['one', 'two'] },
          { a: 'hello', b: false, c: ['one', 'two'] }
        )
      );
      expect(diff.changes).toEqual([]);
    });
  });

  describe('Requirement 7: Prototype-safety, immutability, and frozen result', () => {
    it('ignores inherited prototype properties on previous and next', () => {
      const proto = { inheritedProp: 'inherited' };
      const prev = Object.create(proto);
      prev.ownProp = 'val';

      const next = Object.create(proto);
      next.ownProp = 'val';

      const diff = expectOk(diffSettingsValues(prev, next));
      expect(diff.changes).toEqual([]);
    });

    it('handles Object.create(null) without failing on hasOwnProperty lookup', () => {
      const prev = Object.create(null);
      prev.key1 = 'v1';

      const next = Object.create(null);
      next.key1 = 'v2';

      const diff = expectOk(diffSettingsValues(prev, next));
      expect(diff.changes).toEqual([{ key: 'key1', change: 'changed' }]);
    });

    it('handles objects with dangerous property names like toString or constructor', () => {
      const prev = { constructor: 'custom', toString: 'customStr' };
      const next = { constructor: 'custom', toString: 'customStr' };

      const diff = expectOk(diffSettingsValues(prev, next));
      expect(diff.changes).toEqual([]);
    });

    it('does not mutate input objects or arrays', () => {
      const prev = Object.freeze({
        str: 'initial',
        tags: Object.freeze(['a', 'b']),
      });
      const next = Object.freeze({
        str: 'updated',
        tags: Object.freeze(['b', 'a']),
      });

      const diff = expectOk(diffSettingsValues(prev, next));
      expect(prev.str).toBe('initial');
      expect(prev.tags).toEqual(['a', 'b']);
      expect(next.str).toBe('updated');
      expect(next.tags).toEqual(['b', 'a']);
      expect(diff.changes).toHaveLength(1);
    });

    it('freezes the result deeply (result, changes array, and change objects)', () => {
      const diff = expectOk(
        diffSettingsValues(
          { a: '1', b: '2' },
          { a: '10', c: '3' }
        )
      );

      expect(Object.isFrozen(diff)).toBe(true);
      expect(Object.isFrozen(diff.changes)).toBe(true);

      for (const change of diff.changes) {
        expect(Object.isFrozen(change)).toBe(true);
        expect(() => {
          (change as { key: string }).key = 'mutation';
        }).toThrow();
      }

      expect(() => {
        (diff.changes as SettingsChange[]).push({ key: 'd', change: 'added' });
      }).toThrow();
    });
  });

  describe('Requirement 8: No throw — returns Result', () => {
    it('returns Err<ValidationError> without throwing on invalid input', () => {
      expect(() => diffSettingsValues(null, {})).not.toThrow();
      expect(() => diffSettingsValues({}, null)).not.toThrow();
      expect(() => diffSettingsValues({ k: 123 }, {})).not.toThrow();

      const res = diffSettingsValues(123, 'str');
      expect(isErr(res)).toBe(true);
    });
  });

  describe('Requirement 9: Numbers/Money as strings (no number parsing)', () => {
    it('compares minor-unit numbers/money as strict strings without parsing', () => {
      // '100' !== '100.0'
      const d1 = expectOk(diffSettingsValues({ amount: '100' }, { amount: '100.0' }));
      expect(d1.changes).toEqual([{ key: 'amount', change: 'changed' }]);

      // '01' !== '1'
      const d2 = expectOk(diffSettingsValues({ count: '01' }, { count: '1' }));
      expect(d2.changes).toEqual([{ key: 'count', change: 'changed' }]);

      // '0' !== '-0'
      const d3 = expectOk(diffSettingsValues({ val: '0' }, { val: '-0' }));
      expect(d3.changes).toEqual([{ key: 'val', change: 'changed' }]);

      // Large numeric strings exceeding Number.MAX_SAFE_INTEGER
      const big1 = '90071992547409930001';
      const big2 = '90071992547409930002';
      const d4 = expectOk(diffSettingsValues({ balance: big1 }, { balance: big2 }));
      expect(d4.changes).toEqual([{ key: 'balance', change: 'changed' }]);
    });
  });

  describe('KEY SECURITY REQUIREMENT: Zero value leakage', () => {
    it('contains ONLY key and change in change objects — no values, previews, or lengths', () => {
      const secretPrev = 'super-secret-password-12345';
      const secretNext = 'super-secret-password-67890';
      const apiToken = 'bearer-prod-token-xyz';

      const diff = expectOk(
        diffSettingsValues(
          {
            password: secretPrev,
            token: apiToken,
            list: ['secret1', 'secret2'],
          },
          {
            password: secretNext,
            newSecret: 'brand-new-secret',
            list: ['secret1', 'secret3'],
          }
        )
      );

      // Verify overall result keys
      expect(Object.keys(diff)).toEqual(['changes']);

      // Verify every change object has only 'key' and 'change'
      for (const change of diff.changes) {
        const changeKeys = Object.keys(change).sort();
        expect(changeKeys).toEqual(['change', 'key']);

        const rec = change as Record<string, unknown>;
        expect(rec['value']).toBeUndefined();
        expect(rec['before']).toBeUndefined();
        expect(rec['after']).toBeUndefined();
        expect(rec['previous']).toBeUndefined();
        expect(rec['next']).toBeUndefined();
        expect(rec['length']).toBeUndefined();
        expect(rec['diff']).toBeUndefined();
      }

      // Stringified diff must not contain any sensitive values
      const json = JSON.stringify(diff);
      expect(json).not.toContain(secretPrev);
      expect(json).not.toContain(secretNext);
      expect(json).not.toContain(apiToken);
      expect(json).not.toContain('brand-new-secret');
      expect(json).not.toContain('secret1');
      expect(json).not.toContain('secret2');
      expect(json).not.toContain('secret3');
    });
  });
});
