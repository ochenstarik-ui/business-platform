import { describe, it, expect } from 'vitest';
import {
  ValidationError,
  generateUlid,
  isOk,
  isErr,
  stringSchema,
  intSchema,
  enumSchema,
  ulidSchema,
  currencyCodeSchema,
  moneyTransportSchema,
  utcInstantSchema,
  arraySchema,
  objectSchema,
  optionalSchema,
  parseUnknown,
  DEFAULT_PARSE_LIMITS,
  type ValidationIssue,
} from '../src/index';

function issuesOf(error: ValidationError): ValidationIssue[] {
  const raw = error.details?.issues;
  if (!Array.isArray(raw)) return [];
  return raw as ValidationIssue[];
}

const lineItem = objectSchema({
  sku: stringSchema({ minLength: 1, maxLength: 32 }),
  qty: intSchema({ min: 1, max: 999 }),
  price: moneyTransportSchema(),
});

const orderSchema = objectSchema({
  id: ulidSchema(),
  currency: currencyCodeSchema(),
  status: enumSchema(['draft', 'open', 'closed'] as const),
  note: optionalSchema(stringSchema({ maxLength: 100 })),
  items: arraySchema(lineItem, { maxLength: 50 }),
  createdAt: utcInstantSchema(),
});

describe('primitives', () => {
  it('string length bounds', () => {
    const s = stringSchema({ minLength: 2, maxLength: 4 });
    expect(isOk(s.parse('ab'))).toBe(true);
    const short = s.parse('a');
    expect(isErr(short)).toBe(true);
    if (!short.ok) expect(issuesOf(short.error)[0]?.reason).toBe('string_too_short');
    const long = s.parse('abcde');
    expect(isErr(long)).toBe(true);
    if (!long.ok) expect(issuesOf(long.error)[0]?.reason).toBe('string_too_long');
  });

  it('int range rejects floats', () => {
    const n = intSchema({ min: 0, max: 10 });
    expect(isOk(n.parse(3))).toBe(true);
    expect(isErr(n.parse(3.5))).toBe(true);
    expect(isErr(n.parse(-1))).toBe(true);
    expect(isErr(n.parse(11))).toBe(true);
  });

  it('enum, ulid, currency, utc instant', () => {
    const e = enumSchema(['a', 'b'] as const);
    expect(isOk(e.parse('a'))).toBe(true);
    expect(isErr(e.parse('c'))).toBe(true);

    const id = generateUlid();
    expect(isOk(ulidSchema().parse(id))).toBe(true);
    expect(isErr(ulidSchema().parse('not-a-ulid'))).toBe(true);

    expect(isOk(currencyCodeSchema().parse('RUB'))).toBe(true);
    expect(isErr(currencyCodeSchema().parse('rub'))).toBe(true);

    expect(isOk(utcInstantSchema().parse('2026-09-05T12:00:00.000Z'))).toBe(true);
    expect(isErr(utcInstantSchema().parse('not-a-date'))).toBe(true);
  });

  it('moneyTransport', () => {
    const okMoney = moneyTransportSchema().parse({
      amount_minor: '1500',
      currency_code: 'RUB',
    });
    expect(isOk(okMoney)).toBe(true);
    if (okMoney.ok) {
      expect(okMoney.value.amountMinor).toBe(1500n);
      expect(okMoney.value.currencyCode).toBe('RUB');
    }
    const bad = moneyTransportSchema().parse({
      amount_minor: '1.5',
      currency_code: 'RUB',
    });
    expect(isErr(bad)).toBe(true);
  });
});

describe('object / array paths and error collection', () => {
  it('nested path items[2].price and multiple issues at once', () => {
    const id = generateUlid();
    const raw = {
      id,
      currency: 'rub', // bad
      status: 'nope', // bad
      items: [
        {
          sku: 'A',
          qty: 1,
          price: { amount_minor: '100', currency_code: 'RUB' },
        },
        {
          sku: 'B',
          qty: 2,
          price: { amount_minor: '200', currency_code: 'RUB' },
        },
        {
          sku: 'C',
          qty: 0, // bad
          price: { amount_minor: 'x', currency_code: 'RUB' }, // bad
        },
      ],
      createdAt: '2026-09-05T12:00:00.000Z',
    };

    const result = parseUnknown(orderSchema, raw);
    expect(isErr(result)).toBe(true);
    if (!result.ok) {
      expect(result.error).toBeInstanceOf(ValidationError);
      const paths = issuesOf(result.error).map((i) => i.path);
      expect(paths).toContain('currency');
      expect(paths).toContain('status');
      expect(paths).toContain('items[2].qty');
      expect(paths.some((p) => p.startsWith('items[2].price'))).toBe(true);
      expect(issuesOf(result.error).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('rejects unexpected fields', () => {
    const schema = objectSchema({
      name: stringSchema({ minLength: 1 }),
    });
    const result = schema.parse({ name: 'ok', typo: 1 });
    expect(isErr(result)).toBe(true);
    if (!result.ok) {
      const iss = issuesOf(result.error);
      expect(iss.some((i) => i.reason === 'unexpected_field' && i.path === 'typo')).toBe(
        true,
      );
    }
  });

  it('optional fields may be omitted', () => {
    const schema = objectSchema({
      name: stringSchema({ minLength: 1 }),
      note: optionalSchema(stringSchema({ maxLength: 10 })),
    });
    const a = schema.parse({ name: 'x' });
    expect(isOk(a)).toBe(true);
    if (a.ok) expect(a.value).toEqual({ name: 'x' });

    const b = schema.parse({ name: 'x', note: 'hi' });
    expect(isOk(b)).toBe(true);
    if (b.ok) expect(b.value).toEqual({ name: 'x', note: 'hi' });
  });

  it('array size limit', () => {
    const schema = arraySchema(intSchema({ min: 0 }), { maxLength: 2 });
    expect(isOk(schema.parse([1, 2]))).toBe(true);
    const tooBig = schema.parse([1, 2, 3]);
    expect(isErr(tooBig)).toBe(true);
    if (!tooBig.ok) {
      expect(issuesOf(tooBig.error).some((i) => i.reason === 'array_too_long')).toBe(true);
    }
  });
});

describe('safety limits', () => {
  it('rejects too-deep nesting', () => {
    // Build nested arrays five levels deep: [[[[[0]]]]]
    let schema = arraySchema(intSchema({ min: 0 }));
    for (let i = 0; i < 4; i += 1) {
      schema = arraySchema(schema);
    }
    let value: unknown = 0;
    for (let i = 0; i < 5; i += 1) value = [value];

    const limited = schema.parse(value, {
      limits: { maxDepth: 3, maxNodes: 10_000 },
    });
    expect(isErr(limited)).toBe(true);
    if (!limited.ok) {
      expect(issuesOf(limited.error).some((i) => i.reason === 'too_deep')).toBe(true);
    }
  });

  it('rejects __proto__ and constructor keys', () => {
    const schema = objectSchema({
      name: stringSchema({ minLength: 1 }),
    });

    const proto = JSON.parse('{"name":"x","__proto__":{"admin":true}}');
    const r1 = schema.parse(proto);
    expect(isErr(r1)).toBe(true);
    if (!r1.ok) {
      expect(
        issuesOf(r1.error).some((i) => i.reason === 'forbidden_key' && i.path === '__proto__'),
      ).toBe(true);
    }

    const ctor = { name: 'x', constructor: { name: 'Evil' } };
    const r2 = schema.parse(ctor);
    expect(isErr(r2)).toBe(true);
    if (!r2.ok) {
      expect(
        issuesOf(r2.error).some(
          (i) => i.reason === 'forbidden_key' && i.path === 'constructor',
        ),
      ).toBe(true);
    }
  });

  it('happy path order parses to typed shape', () => {
    const id = generateUlid();
    const result = orderSchema.parse({
      id,
      currency: 'RUB',
      status: 'open',
      items: [
        {
          sku: 'ROLL-1',
          qty: 2,
          price: { amount_minor: '49900', currency_code: 'RUB' },
        },
      ],
      createdAt: '2026-09-05T06:00:00.000Z',
    });
    expect(isOk(result)).toBe(true);
    if (result.ok) {
      expect(result.value.id).toBe(id);
      expect(result.value.items[0]?.price.amountMinor).toBe(49900n);
      expect(result.value.createdAt.toISOString()).toBe('2026-09-05T06:00:00.000Z');
    }
  });
});

describe('FND-CORE-12 DEFAULT_PARSE_LIMITS freeze & boundaries', () => {
  function nestValue(depth: number): unknown {
    let value: unknown = 0;
    for (let i = 0; i < depth; i += 1) value = [value];
    return value;
  }

  function nestSchema(depth: number) {
    let schema = arraySchema(intSchema({ min: 0 }));
    for (let i = 1; i < depth; i += 1) {
      schema = arraySchema(schema);
    }
    return schema;
  }

  it('mutation of DEFAULT_PARSE_LIMITS does not change values', () => {
    const beforeDepth = DEFAULT_PARSE_LIMITS.maxDepth;
    const beforeNodes = DEFAULT_PARSE_LIMITS.maxNodes;
    expect(beforeDepth).toBe(32);
    expect(beforeNodes).toBe(10_000);

    try {
      (DEFAULT_PARSE_LIMITS as { maxDepth: number }).maxDepth = 1_000_000;
    } catch {
      // TypeError in strict mode when frozen — expected
    }
    try {
      (DEFAULT_PARSE_LIMITS as { maxNodes: number }).maxNodes = 1;
    } catch {
      // TypeError in strict mode when frozen — expected
    }

    expect(DEFAULT_PARSE_LIMITS.maxDepth).toBe(beforeDepth);
    expect(DEFAULT_PARSE_LIMITS.maxNodes).toBe(beforeNodes);
  });

  it('default maxDepth boundary pair: 32 accepted, 33 rejected', () => {
    const atLimit = nestSchema(32).parse(nestValue(32));
    expect(isOk(atLimit)).toBe(true);

    const over = nestSchema(33).parse(nestValue(33));
    expect(isErr(over)).toBe(true);
    if (!over.ok) {
      const issues = issuesOf(over.error);
      expect(issues.some((i) => i.reason === 'too_deep')).toBe(true);
      const deep = issues.find((i) => i.reason === 'too_deep');
      expect(deep?.reason).toBe('too_deep');
    }
  });

  it('default maxNodes boundary pair: 10_000 nodes accepted, 10_001 rejected', () => {
    // root array + N leaf ints → N+1 nodes; at limit N=9999 → 10_000 nodes
    const atLimit = arraySchema(intSchema({ min: 0 })).parse(Array(9_999).fill(0));
    expect(isOk(atLimit)).toBe(true);

    const over = arraySchema(intSchema({ min: 0 })).parse(Array(10_000).fill(0));
    expect(isErr(over)).toBe(true);
    if (!over.ok) {
      const issues = issuesOf(over.error);
      const hit = issues.find((i) => i.reason === 'too_many_nodes');
      expect(hit?.reason).toBe('too_many_nodes');
      expect(typeof hit?.path).toBe('string');
    }
  });

  it('custom limits work and do not mutate defaults', () => {
    const before = { ...DEFAULT_PARSE_LIMITS };
    const schema = nestSchema(5);
    const customOk = schema.parse(nestValue(5), {
      limits: { maxDepth: 5, maxNodes: 100 },
    });
    expect(isOk(customOk)).toBe(true);

    const customReject = schema.parse(nestValue(5), {
      limits: { maxDepth: 3, maxNodes: 100 },
    });
    expect(isErr(customReject)).toBe(true);
    if (!customReject.ok) {
      expect(issuesOf(customReject.error).some((i) => i.reason === 'too_deep')).toBe(true);
    }

    expect(DEFAULT_PARSE_LIMITS.maxDepth).toBe(before.maxDepth);
    expect(DEFAULT_PARSE_LIMITS.maxNodes).toBe(before.maxNodes);
  });
});


describe('FND-CORE-14 forbidden keys at nested depth', () => {
  const FORBIDDEN = ['__proto__', 'constructor', 'prototype'] as const;

  const leaf = objectSchema({
    name: stringSchema({ minLength: 1 }),
  });

  const depth2 = objectSchema({
    child: leaf,
  });

  const depth3 = objectSchema({
    a: objectSchema({
      b: leaf,
    }),
  });

  const withArray = objectSchema({
    items: arraySchema(leaf, { maxLength: 10 }),
  });

  const withOptional = objectSchema({
    meta: optionalSchema(leaf),
  });

  const withMoney = objectSchema({
    label: stringSchema({ minLength: 1 }),
    price: moneyTransportSchema(),
  });

  const dualLevel = objectSchema({
    child: leaf,
  });

  function ownForbidden(obj: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function forbiddenIssues(error: ValidationError): ValidationIssue[] {
    return issuesOf(error).filter((i) => i.reason === 'forbidden_key');
  }

  /**
   * Contract expectation: nested forbidden keys must be rejected with path
   * pointing at the level where the key was found. If the implementation
   * lets a case through, keep a soft check + FND-CORE-14 comment (do not
   * weaken the contract silently, and do not patch src/).
   */
  function expectForbiddenAt(
    result: ReturnType<typeof leaf.parse>,
    expectedPath: string,
    softLabel: string,
  ): void {
    if (!isErr(result)) {
      // FND-CORE-14: расхождение, см. отчёт
      expect.soft(false, `${softLabel}: expected reject at ${expectedPath}, got ok`).toBe(true);
      return;
    }
    const hit = forbiddenIssues(result.error).find((i) => i.path === expectedPath);
    if (!hit) {
      // FND-CORE-14: расхождение, см. отчёт
      const paths = forbiddenIssues(result.error).map((i) => i.path);
      expect
        .soft(
          false,
          `${softLabel}: expected forbidden_key path ${expectedPath}, got [${paths.join(', ')}]`,
        )
        .toBe(true);
      return;
    }
    expect(hit.reason).toBe('forbidden_key');
    expect(hit.path).toBe(expectedPath);
  }

  for (const key of FORBIDDEN) {
    it(`depth-2 declared field rejects own ${key} with path child.${key}`, () => {
      const input = JSON.parse(`{"child":{"name":"x",${JSON.stringify(key)}:{"admin":true}}}`);
      expect(ownForbidden(input.child as object, key)).toBe(true);
      expectForbiddenAt(depth2.parse(input), `child.${key}`, `depth2/${key}`);
    });

    it(`depth-3 declared field rejects own ${key} with path a.b.${key}`, () => {
      const input = JSON.parse(
        `{"a":{"b":{"name":"x",${JSON.stringify(key)}:{"admin":true}}}}`,
      );
      expect(ownForbidden((input as { a: { b: object } }).a.b, key)).toBe(true);
      expectForbiddenAt(depth3.parse(input), `a.b.${key}`, `depth3/${key}`);
    });

    it(`array item rejects own ${key} with path items[0].${key}`, () => {
      const input = JSON.parse(
        `{"items":[{"name":"x",${JSON.stringify(key)}:{"admin":true}}]}`,
      );
      expect(ownForbidden((input as { items: object[] }).items[0] as object, key)).toBe(true);
      expectForbiddenAt(withArray.parse(input), `items[0].${key}`, `array/${key}`);
    });

    it(`optional field rejects own ${key} with path meta.${key}`, () => {
      const input = JSON.parse(`{"meta":{"name":"x",${JSON.stringify(key)}:{"admin":true}}}`);
      expect(ownForbidden((input as { meta: object }).meta, key)).toBe(true);
      expectForbiddenAt(withOptional.parse(input), `meta.${key}`, `optional/${key}`);
    });

    it(`nested moneyTransport rejects own ${key} with path price.${key}`, () => {
      const input = JSON.parse(
        `{"label":"x","price":{"amount_minor":"100","currency_code":"RUB",${JSON.stringify(key)}:{"admin":true}}}`,
      );
      expect(ownForbidden((input as { price: object }).price, key)).toBe(true);
      expectForbiddenAt(withMoney.parse(input), `price.${key}`, `money/${key}`);
    });
  }

  it('reports forbidden keys on two levels at once (root and nested)', () => {
    const input = JSON.parse(
      '{"__proto__":{"admin":true},"child":{"name":"x","constructor":{"name":"Evil"}}}',
    );
    expect(ownForbidden(input as object, '__proto__')).toBe(true);
    expect(ownForbidden((input as { child: object }).child, 'constructor')).toBe(true);

    const result = dualLevel.parse(input);
    if (!isErr(result)) {
      // FND-CORE-14: расхождение, см. отчёт
      expect.soft(false, 'dual-level: expected reject, got ok').toBe(true);
      return;
    }
    const paths = forbiddenIssues(result.error).map((i) => i.path);
    const hasRoot = paths.includes('__proto__');
    const hasNested = paths.includes('child.constructor');
    if (!hasRoot || !hasNested) {
      // FND-CORE-14: расхождение, см. отчёт
      expect
        .soft(
          false,
          `dual-level: expected both __proto__ and child.constructor, got [${paths.join(', ')}]`,
        )
        .toBe(true);
      return;
    }
    expect(hasRoot).toBe(true);
    expect(hasNested).toBe(true);
  });

  it('reports prototype at depth-2 and __proto__ at depth-3 together via separate parses', () => {
    // Sanity: path is the discovery level, not the root, for each independent case.
    const d2 = JSON.parse('{"child":{"name":"x","prototype":{"x":1}}}');
    expect(ownForbidden((d2 as { child: object }).child, 'prototype')).toBe(true);
    expectForbiddenAt(depth2.parse(d2), 'child.prototype', 'path-check/depth2-prototype');

    const d3 = JSON.parse('{"a":{"b":{"name":"x","__proto__":{"x":1}}}}');
    expect(ownForbidden((d3 as { a: { b: object } }).a.b, '__proto__')).toBe(true);
    expectForbiddenAt(depth3.parse(d3), 'a.b.__proto__', 'path-check/depth3-proto');
  });
});
