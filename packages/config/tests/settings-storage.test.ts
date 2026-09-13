import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  serializeSettingsValues,
  parseSettingsValues,
  type SettingsValue,
} from '../src/index.js';

describe('FND-CFG-4 — serializeSettingsValues / parseSettingsValues', () => {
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
    it('exports serializeSettingsValues as function', () => {
      expect(typeof serializeSettingsValues).toBe('function');
    });

    it('exports parseSettingsValues as function', () => {
      expect(typeof parseSettingsValues).toBe('function');
    });

    it('supports SettingsValue type variants', () => {
      const stringVal: SettingsValue = 'minor_cents_1000';
      const boolVal: SettingsValue = false;
      const arrayVal: SettingsValue = ['option1', 'option2'];

      expect(typeof stringVal).toBe('string');
      expect(typeof boolVal).toBe('boolean');
      expect(Array.isArray(arrayVal)).toBe(true);
    });
  });

  describe('serializeSettingsValues: Requirement 1 — Input type validation', () => {
    it('returns err(field: "values", reason: "invalid_type") when values is null or undefined', () => {
      for (const val of [null, undefined]) {
        const err = expectError(serializeSettingsValues(val));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") when values is a primitive', () => {
      for (const primitive of [123, 0, -1, NaN, Infinity, 'string', true, false, 42n, Symbol('test')]) {
        const err = expectError(serializeSettingsValues(primitive));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") when values is an array', () => {
      for (const arr of [[], [1, 2], ['a', 'b']]) {
        const err = expectError(serializeSettingsValues(arr));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(field: "values", reason: "invalid_type") when values is a function', () => {
      const fn = () => {};
      const err = expectError(serializeSettingsValues(fn));
      const details = getDetails(err);
      expect(details.field).toBe('values');
      expect(details.reason).toBe('invalid_type');
    });
  });

  describe('serializeSettingsValues: Requirement 2 — Value types validation', () => {
    it('allows valid string, boolean, and string array values', () => {
      const input = {
        title: 'Platform Settings',
        enabled: true,
        disabled: false,
        empty_str: '',
        tags: ['tag1', 'tag2'],
        empty_tags: [],
      };
      const result = serializeSettingsValues(input);
      expect(isOk(result)).toBe(true);
    });

    it('rejects number values with err(field: <key>, reason: "invalid_value")', () => {
      for (const num of [42, 0, -100, 3.14, NaN, Infinity]) {
        const err = expectError(serializeSettingsValues({ port: num }));
        const details = getDetails(err);
        expect(details.field).toBe('port');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects null and undefined property values with err(field: <key>, reason: "invalid_value")', () => {
      const errNull = expectError(serializeSettingsValues({ setting_a: null }));
      expect(getDetails(errNull).field).toBe('setting_a');
      expect(getDetails(errNull).reason).toBe('invalid_value');

      const errUndef = expectError(serializeSettingsValues({ setting_b: undefined }));
      expect(getDetails(errUndef).field).toBe('setting_b');
      expect(getDetails(errUndef).reason).toBe('invalid_value');
    });

    it('rejects nested objects with err(field: <key>, reason: "invalid_value")', () => {
      const err = expectError(serializeSettingsValues({ nested: { a: '1' } }));
      const details = getDetails(err);
      expect(details.field).toBe('nested');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects bigint and symbol values with err(field: <key>, reason: "invalid_value")', () => {
      const errBig = expectError(serializeSettingsValues({ big: 100n }));
      expect(getDetails(errBig).field).toBe('big');
      expect(getDetails(errBig).reason).toBe('invalid_value');

      const errSym = expectError(serializeSettingsValues({ sym: Symbol('foo') }));
      expect(getDetails(errSym).field).toBe('sym');
      expect(getDetails(errSym).reason).toBe('invalid_value');
    });

    it('rejects arrays containing non-strings with err(field: <key>, reason: "invalid_value")', () => {
      const invalidArrays = [
        [1, 2],
        ['valid', 2],
        ['valid', null],
        ['valid', undefined],
        ['valid', true],
        ['valid', {}],
        ['valid', ['nested']],
      ];

      for (const arr of invalidArrays) {
        const err = expectError(serializeSettingsValues({ bad_list: arr }));
        const details = getDetails(err);
        expect(details.field).toBe('bad_list');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('returns error on the first encountered invalid field', () => {
      const input = {
        first_bad: 123,
        second_bad: null,
      };
      const err = expectError(serializeSettingsValues(input));
      const details = getDetails(err);
      expect(details.reason).toBe('invalid_value');
      expect(['first_bad', 'second_bad']).toContain(details.field);
    });
  });

  describe('serializeSettingsValues: Requirement 3 — Canonical key sorting (< / > binary order, NOT localeCompare)', () => {
    it('sorts keys strictly ascending using binary comparison < and >', () => {
      // In ASCII: '-' (45) < '1' (49) < 'A' (65) < 'B' (66) < '_' (95) < 'a' (97) < 'b' (98)
      const input = {
        b: 'val_b',
        a: 'val_a',
        _: 'val_underscore',
        B: 'val_B',
        A: 'val_A',
        1: 'val_1',
        '-': 'val_dash',
      };

      const serialized = expectOk(serializeSettingsValues(input));
      // Extract keys in the serialized JSON order (using string regex to avoid V8 integer key reordering)
      const parsedKeys = [...serialized.matchAll(/"([^"\\]+)":/g)].map((m) => m[1]);

      // Verify that for all adjacent keys, prev < next
      for (let i = 0; i < parsedKeys.length - 1; i++) {
        const current = parsedKeys[i];
        const next = parsedKeys[i + 1];
        expect(current < next).toBe(true);
      }

      // Explicit expected order based on ASCII comparison
      const expectedKeys = ['-', '1', 'A', 'B', '_', 'a', 'b'];
      expect(parsedKeys).toEqual(expectedKeys);
    });

    it('preserves element order within arrays unchanged', () => {
      const input = {
        multiselect: ['zebra', 'apple', 'banana', 'orange'],
      };
      const serialized = expectOk(serializeSettingsValues(input));
      const parsed = JSON.parse(serialized) as { multiselect: string[] };
      expect(parsed.multiselect).toEqual(['zebra', 'apple', 'banana', 'orange']);
    });
  });

  describe('serializeSettingsValues: Requirement 4 — Deterministic output', () => {
    it('produces byte-for-byte identical output for objects with identical data but different key insertion orders', () => {
      const obj1: Record<string, SettingsValue> = {};
      obj1.zebra = 'stripe';
      obj1.alpha = 'first';
      obj1.beta = true;
      obj1.list = ['1', '2', '3'];

      const obj2: Record<string, SettingsValue> = {};
      obj2.beta = true;
      obj2.list = ['1', '2', '3'];
      obj2.alpha = 'first';
      obj2.zebra = 'stripe';

      const obj3: Record<string, SettingsValue> = {
        list: ['1', '2', '3'],
        zebra: 'stripe',
        beta: true,
        alpha: 'first',
      };

      const str1 = expectOk(serializeSettingsValues(obj1));
      const str2 = expectOk(serializeSettingsValues(obj2));
      const str3 = expectOk(serializeSettingsValues(obj3));

      expect(str1).toBe(str2);
      expect(str2).toBe(str3);
    });
  });

  describe('serializeSettingsValues: Requirement 5 — Prototype safety & immutability', () => {
    it('does not mutate the input object', () => {
      const input = {
        title: 'Original Title',
        roles: ['admin', 'viewer'],
        active: true,
      };
      const snapshot = JSON.stringify(input);

      expectOk(serializeSettingsValues(input));

      expect(JSON.stringify(input)).toBe(snapshot);
      expect(input.title).toBe('Original Title');
      expect(input.roles).toEqual(['admin', 'viewer']);
      expect(input.active).toBe(true);
    });

    it('ignores inherited properties from prototype (serializes only own enumerable keys)', () => {
      const proto = {
        inheritedKey: 'should_not_appear',
        inheritedFlag: true,
      };
      const input = Object.create(proto);
      input.ownKey = 'own_value';

      const serialized = expectOk(serializeSettingsValues(input));
      const parsed = JSON.parse(serialized);

      expect(parsed).toHaveProperty('ownKey', 'own_value');
      expect(parsed).not.toHaveProperty('inheritedKey');
      expect(parsed).not.toHaveProperty('inheritedFlag');
    });

    it('supports objects created with Object.create(null)', () => {
      const nullObj = Object.create(null);
      nullObj.setting_a = 'val_a';
      nullObj.setting_b = false;

      const serialized = expectOk(serializeSettingsValues(nullObj));
      const parsed = JSON.parse(serialized);
      expect(parsed).toEqual({ setting_a: 'val_a', setting_b: false });
    });
  });

  describe('parseSettingsValues: Requirement 6 — Input validation & JSON parsing', () => {
    it('returns err(field: "raw", reason: "invalid_type") when raw is not a string', () => {
      for (const val of [null, undefined, 123, true, false, {}, [], () => {}]) {
        const err = expectError(parseSettingsValues(val));
        const details = getDetails(err);
        expect(details.field).toBe('raw');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('returns err(reason: "invalid_json") when raw is malformed JSON without throwing', () => {
      const invalidJsonStrings = [
        '{ bad json',
        '{ "unclosed": ',
        'undefined',
        '',
        '   ',
        '{"a": 1,}',
        '{"a": \'single_quotes\'}',
      ];

      for (const badJson of invalidJsonStrings) {
        expect(() => {
          const err = expectError(parseSettingsValues(badJson));
          const details = getDetails(err);
          expect(details.reason).toBe('invalid_json');
        }).not.toThrow();
      }
    });

    it('returns err(reason: "invalid_type") when parsed JSON is primitive, null or array', () => {
      const nonObjectJson = [
        '123',
        '0',
        '-42',
        '"just a string"',
        'true',
        'false',
        'null',
        '[]',
        '["item1", "item2"]',
        '[1, 2, 3]',
      ];

      for (const json of nonObjectJson) {
        const err = expectError(parseSettingsValues(json));
        const details = getDetails(err);
        expect(details.reason).toBe('invalid_type');
      }
    });
  });

  describe('parseSettingsValues: Requirement 7 — Dangerous keys rejection (__proto__, constructor, prototype)', () => {
    it('rejects __proto__ key with err(field: "__proto__", reason: "unsafe_key")', () => {
      const payload = '{"__proto__": "polluted", "safe": "val"}';
      const err = expectError(parseSettingsValues(payload));
      const details = getDetails(err);
      expect(details.field).toBe('__proto__');
      expect(details.reason).toBe('unsafe_key');
    });

    it('rejects constructor key with err(field: "constructor", reason: "unsafe_key")', () => {
      const payload = '{"constructor": "danger", "safe": "val"}';
      const err = expectError(parseSettingsValues(payload));
      const details = getDetails(err);
      expect(details.field).toBe('constructor');
      expect(details.reason).toBe('unsafe_key');
    });

    it('rejects prototype key with err(field: "prototype", reason: "unsafe_key")', () => {
      const payload = '{"prototype": "danger", "safe": "val"}';
      const err = expectError(parseSettingsValues(payload));
      const details = getDetails(err);
      expect(details.field).toBe('prototype');
      expect(details.reason).toBe('unsafe_key');
    });

    it('does not silently ignore dangerous keys but explicitly rejects them', () => {
      const dangerousKeys = ['__proto__', 'constructor', 'prototype'];
      for (const key of dangerousKeys) {
        const payload = JSON.stringify({ [key]: 'test_val' });
        const err = expectError(parseSettingsValues(payload));
        const details = getDetails(err);
        expect(details.field).toBe(key);
        expect(details.reason).toBe('unsafe_key');
      }
    });
  });

  describe('parseSettingsValues: Requirement 8 — Safe object construction (no prototype pollution)', () => {
    it('does not pollute Object.prototype when parsing', () => {
      // Check prototype before
      expect((Object.prototype as unknown as Record<string, unknown>).pollutedProp).toBeUndefined();

      const input = '{"safe_key": "safe_val"}';
      const result = expectOk(parseSettingsValues(input));

      expect(result.safe_key).toBe('safe_val');
      expect((Object.prototype as unknown as Record<string, unknown>).pollutedProp).toBeUndefined();
    });

    it('creates object safely without prototype vulnerability', () => {
      const parsed = expectOk(parseSettingsValues('{"a": "hello"}'));
      expect(parsed.a).toBe('hello');
      expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'a')).toBe(false);
    });
  });

  describe('parseSettingsValues: Requirement 9 — Parsed value types validation', () => {
    it('rejects number values in parsed JSON with err(field: <key>, reason: "invalid_value")', () => {
      const raw = '{"port": 8080}';
      const err = expectError(parseSettingsValues(raw));
      const details = getDetails(err);
      expect(details.field).toBe('port');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects null values in parsed JSON with err(field: <key>, reason: "invalid_value")', () => {
      const raw = '{"empty_key": null}';
      const err = expectError(parseSettingsValues(raw));
      const details = getDetails(err);
      expect(details.field).toBe('empty_key');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects nested objects in parsed JSON with err(field: <key>, reason: "invalid_value")', () => {
      const raw = '{"nested": {"inner": "value"}}';
      const err = expectError(parseSettingsValues(raw));
      const details = getDetails(err);
      expect(details.field).toBe('nested');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects arrays with non-string elements in parsed JSON with err(field: <key>, reason: "invalid_value")', () => {
      const testCases = [
        '{"items": [1, 2, 3]}',
        '{"items": ["valid", 123]}',
        '{"items": ["valid", null]}',
        '{"items": ["valid", true]}',
        '{"items": [false]}',
        '{"items": [{}]}',
        '{"items": [["nested"]]}',
      ];

      for (const raw of testCases) {
        const err = expectError(parseSettingsValues(raw));
        const details = getDetails(err);
        expect(details.field).toBe('items');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('allows strings, booleans, and string arrays', () => {
      const raw = JSON.stringify({
        title: 'Platform',
        active: true,
        debug: false,
        tags: ['a', 'b'],
        empty_tags: [],
      });
      const parsed = expectOk(parseSettingsValues(raw));
      expect(parsed.title).toBe('Platform');
      expect(parsed.active).toBe(true);
      expect(parsed.debug).toBe(false);
      expect(parsed.tags).toEqual(['a', 'b']);
      expect(parsed.empty_tags).toEqual([]);
    });
  });

  describe('Requirement 10 — Roundtrip test (parse(serialize(x)) === x)', () => {
    it('satisfies roundtrip equality for various valid data structures', () => {
      const testCases: Record<string, SettingsValue>[] = [
        {},
        { single: 'value' },
        { flag_on: true, flag_off: false },
        { roles: ['admin', 'manager', 'viewer'] },
        { empty_arr: [] },
        {
          app_name: 'Krona',
          is_active: true,
          maintenance: false,
          features: ['f1', 'f2'],
          empty: '',
          zero_cents: '0',
          cents: '100500',
        },
      ];

      for (const original of testCases) {
        const serialized = expectOk(serializeSettingsValues(original));
        const deserialized = expectOk(parseSettingsValues(serialized));

        expect(Object.keys(deserialized).length).toBe(Object.keys(original).length);
        for (const [k, v] of Object.entries(original)) {
          expect(deserialized[k]).toEqual(v);
        }
      }
    });
  });

  describe('Requirement 11 — Numbers and minor units handled strictly as strings', () => {
    it('preserves minor unit strings as strings without numeric conversion', () => {
      const input = {
        amount_cents: '100500',
        zero_amount: '0',
        negative_cents: '-500',
        decimal_like_string: '123.45',
      };

      const serialized = expectOk(serializeSettingsValues(input));
      const parsed = expectOk(parseSettingsValues(serialized));

      expect(typeof parsed.amount_cents).toBe('string');
      expect(parsed.amount_cents).toBe('100500');

      expect(typeof parsed.zero_amount).toBe('string');
      expect(parsed.zero_amount).toBe('0');

      expect(typeof parsed.negative_cents).toBe('string');
      expect(parsed.negative_cents).toBe('-500');

      expect(typeof parsed.decimal_like_string).toBe('string');
      expect(parsed.decimal_like_string).toBe('123.45');
    });
  });

  describe('Requirement 12 — No throw, no leaking sensitive values in errors', () => {
    it('never throws on any abnormal input', () => {
      const weirdInputs = [
        null,
        undefined,
        '',
        '{',
        '{"__proto__": 1}',
        12345,
        Symbol('weird'),
        NaN,
        Infinity,
        { [Symbol('sym')]: 'val' },
      ];

      for (const input of weirdInputs) {
        expect(() => serializeSettingsValues(input)).not.toThrow();
        expect(() => parseSettingsValues(input)).not.toThrow();
      }
    });

    it('does not reflect sensitive values in error details or messages', () => {
      const secretToken = 'super_secret_token_xyz123';
      const secretKey = 'stripe_api_key';

      // Pass an invalid value containing sensitive string inside a disallowed type
      const err = expectError(
        serializeSettingsValues({
          [secretKey]: { leak: secretToken },
        })
      );

      const errString = JSON.stringify(err);
      expect(errString).not.toContain(secretToken);

      const details = getDetails(err);
      expect(details.field).toBe(secretKey);
      expect(details.reason).toBe('invalid_value');
      expect(JSON.stringify(details)).not.toContain(secretToken);
    });

    it('does not reflect parsed sensitive values when invalid value encountered', () => {
      const secretToken = '99999999';
      // In JSON, secret token is an invalid type (number)
      const rawJson = `{"api_secret": ${secretToken}}`;
      const err = expectError(parseSettingsValues(rawJson));

      const errString = JSON.stringify(err);
      expect(errString).not.toContain(secretToken);

      const details = getDetails(err);
      expect(details.field).toBe('api_secret');
      expect(details.reason).toBe('invalid_value');
      expect(JSON.stringify(details)).not.toContain(secretToken);
    });
  });
});
