import { describe, expect, it } from 'vitest';
import {
  planTenantDomainChange,
  normalizeTenantDomain,
  ValidationError,
  isOk,
  isErr,
  type TenantDomainRecord,
  type TenantPlan,
} from '../src/index';

describe('packages/core tenant domain change (FND-CORE-33)', () => {
  const basePrimaryRecord: TenantDomainRecord = Object.freeze({
    domain: 'id6446755',
    kind: 'primary' as const,
  });

  const baseCurrent: readonly TenantDomainRecord[] = Object.freeze([basePrimaryRecord]);

  describe('exports and function surface', () => {
    it('exports planTenantDomainChange as a function', () => {
      expect(typeof planTenantDomainChange).toBe('function');
    });

    it('planTenantDomainChange accepts a single argument', () => {
      expect(planTenantDomainChange.length).toBe(1);
    });
  });

  describe('Rule 1: current parameter validation ({ field: "current", reason: "invalid_value" })', () => {
    const invalidCurrentInputs: Array<{ name: string; value: unknown }> = [
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'number 0', value: 0 },
      { name: 'number 42', value: 42 },
      { name: 'NaN', value: Number.NaN },
      { name: 'boolean true', value: true },
      { name: 'boolean false', value: false },
      { name: 'string', value: 'id6446755' },
      { name: 'empty string', value: '' },
      { name: 'plain empty object', value: {} },
      { name: 'object with primary record shape', value: { domain: 'id6446755', kind: 'primary' } },
      { name: 'empty array []', value: [] },
    ];

    it.each(invalidCurrentInputs)('rejects non-array or empty current: $name', ({ value }) => {
      const res = planTenantDomainChange({
        current: value as readonly TenantDomainRecord[],
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });

    it('rejects current array without any primary record (0 primary, only custom)', () => {
      const onlyCustom: readonly TenantDomainRecord[] = [
        { domain: 'my-shop-alias', kind: 'custom' },
      ];
      const res = planTenantDomainChange({
        current: onlyCustom,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });

    it('rejects current array with multiple custom records and 0 primary records', () => {
      const multipleCustom: readonly TenantDomainRecord[] = [
        { domain: 'custom-one', kind: 'custom' },
        { domain: 'custom-two', kind: 'custom' },
      ];
      const res = planTenantDomainChange({
        current: multipleCustom,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });

    it('rejects current array with more than one primary record (exactly 2 primary)', () => {
      const twoPrimary: readonly TenantDomainRecord[] = [
        { domain: 'primary-one', kind: 'primary' },
        { domain: 'primary-two', kind: 'primary' },
      ];
      const res = planTenantDomainChange({
        current: twoPrimary,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });

    it('rejects current array with 3 primary records and mixed custom records', () => {
      const threePrimary: readonly TenantDomainRecord[] = [
        { domain: 'p1', kind: 'primary' },
        { domain: 'c1', kind: 'custom' },
        { domain: 'p2', kind: 'primary' },
        { domain: 'p3', kind: 'primary' },
      ];
      const res = planTenantDomainChange({
        current: threePrimary,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });

    it('rejects current array with non-record elements or unknown kinds', () => {
      const badElements = [
        [null],
        [undefined],
        ['not-an-object'],
        [123],
        [{ domain: 'id123' }],
        [{ kind: 'primary' }],
        [{ domain: 'id123', kind: 'other' }],
      ];
      for (const bad of badElements) {
        const res = planTenantDomainChange({
          current: bad as unknown as readonly TenantDomainRecord[],
          requested: 'sushi-i-gedza',
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
        }
      }
    });

    it('precedence: current validation happens before plan and requested validation', () => {
      const res1 = planTenantDomainChange({
        current: [] as unknown as readonly TenantDomainRecord[],
        requested: '!!',
        plan: 'invalid_plan' as unknown as TenantPlan,
      });
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }

      const res2 = planTenantDomainChange({
        current: null as unknown as readonly TenantDomainRecord[],
        requested: 'krona',
        plan: 'free',
      });
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }

      const res3 = planTenantDomainChange({
        current: [
          { domain: 'p1', kind: 'primary' },
          { domain: 'p2', kind: 'primary' },
        ],
        requested: 'sushi-i-gedza',
        plan: 'free',
      });
      expect(isErr(res3)).toBe(true);
      if (!res3.ok) {
        expect(res3.error.details).toEqual({ field: 'current', reason: 'invalid_value' });
      }
    });
  });

  describe('Rule 2: plan validation ({ field: "plan", reason: "invalid_value" })', () => {
    const invalidPlans: Array<{ name: string; value: unknown }> = [
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'empty string', value: '' },
      { name: 'number 0', value: 0 },
      { name: 'number 1', value: 1 },
      { name: 'boolean true', value: true },
      { name: 'boolean false', value: false },
      { name: 'uppercase MAX', value: 'MAX' },
      { name: 'capitalized Max', value: 'Max' },
      { name: 'uppercase FREE', value: 'FREE' },
      { name: 'capitalized Free', value: 'Free' },
      { name: 'unknown plan "pro"', value: 'pro' },
      { name: 'unknown plan "premium"', value: 'premium' },
      { name: 'unknown plan "enterprise"', value: 'enterprise' },
      { name: 'unknown plan "standard"', value: 'standard' },
      { name: 'object', value: { plan: 'max' } },
      { name: 'array', value: ['max'] },
    ];

    it.each(invalidPlans)('rejects invalid plan value: $name', ({ value }) => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'sushi-i-gedza',
        plan: value,
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
      }
    });

    it('precedence: plan invalid_value check happens before checking requested domain', () => {
      const res1 = planTenantDomainChange({
        current: baseCurrent,
        requested: '!!',
        plan: 'unknown_plan',
      });
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
      }

      const res2 = planTenantDomainChange({
        current: baseCurrent,
        requested: 'krona',
        plan: null,
      });
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
      }

      const res3 = planTenantDomainChange({
        current: baseCurrent,
        requested: 'id6446755',
        plan: 'pro',
      });
      expect(isErr(res3)).toBe(true);
      if (!res3.ok) {
        expect(res3.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
      }
    });
  });

  describe('Rule 3: free plan rejection ({ field: "plan", reason: "not_allowed" })', () => {
    it('rejects change on free plan with valid requested domain', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'sushi-i-gedza',
        plan: 'free',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
      }
    });

    it('core rule: plan check runs BEFORE requested check; "!!" on free plan gives plan not_allowed', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: '!!',
        plan: 'free',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
      }
    });

    it('rejects on free plan with too short domain ("ab" or "кр")', () => {
      for (const short of ['ab', 'кр', 'x']) {
        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: short,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
        }
      }
    });

    it('rejects on free plan with reserved domain ("krona", "admin", "root")', () => {
      for (const reserved of ['krona', 'admin', 'root', 'api']) {
        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: reserved,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
        }
      }
    });

    it('rejects on free plan with non-string requested (null, undefined, 123, {})', () => {
      for (const nonStr of [null, undefined, 123, {}]) {
        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: nonStr,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
        }
      }
    });

    it('rejects on free plan even if requested domain is already bound in current', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'id6446755',
        plan: 'free',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
      }
    });
  });

  describe('Rule 4: requested normalization & validation via normalizeTenantDomain', () => {
    it('returns exact ValidationError from normalizeTenantDomain for non-string types', () => {
      const nonStrings = [null, undefined, 123, true, false, {}, []];
      for (const val of nonStrings) {
        const expected = normalizeTenantDomain(val);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: val,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact ValidationError for too_short domains (< 3 chars)', () => {
      const tooShortList = ['a', 'ab', '12', 'z', '  ab  ', ''];
      for (const item of tooShortList) {
        const expected = normalizeTenantDomain(item);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: item,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact error for Cyrillic and international characters per normalizeTenantDomain', () => {
      const cyrillicCases = ['кр', 'суши', 'суши-и-гедза', 'магазин'];
      for (const cyr of cyrillicCases) {
        const expected = normalizeTenantDomain(cyr);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: cyr,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact ValidationError for invalid characters (punctuation, symbols, spaces, underscores)', () => {
      const invalidChars = [
        '!!',
        'sushi_gedza',
        'sushi.gedza',
        'sushi gedza',
        'sushi@gedza',
        'sushi/gedza',
        'sushi#gedza',
      ];
      for (const item of invalidChars) {
        const expected = normalizeTenantDomain(item);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: item,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact ValidationError for too_long domains (> 63 characters)', () => {
      const longDomain = 'a'.repeat(64);
      const expected = normalizeTenantDomain(longDomain);
      expect(isErr(expected)).toBe(true);

      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: longDomain,
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok && !expected.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual(expected.error.details);
      }
    });

    it('returns exact ValidationError for invalid hyphen usage (leading, trailing, consecutive)', () => {
      const hyphenCases = ['-leading', 'trailing-', 'double--hyphen', 'xn--krona', '---'];
      for (const item of hyphenCases) {
        const expected = normalizeTenantDomain(item);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: item,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact ValidationError for reserved domains (krona, admin, api, etc.)', () => {
      const reservedList = ['krona', 'admin', 'api', 'app', 'auth', 'login', 'root', 'system', 'www'];
      for (const item of reservedList) {
        const expected = normalizeTenantDomain(item);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: item,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('returns exact ValidationError for reserved domains case-insensitively with spaces', () => {
      const cases = ['KRONA', '  Admin  ', 'Api', 'LOGIN'];
      for (const item of cases) {
        const expected = normalizeTenantDomain(item);
        expect(isErr(expected)).toBe(true);

        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: item,
          plan: 'max',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok && !expected.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    });

    it('precedence: requested normalization failure happens before already_bound check', () => {
      const res = planTenantDomainChange({
        current: [{ domain: '!!', kind: 'primary' }],
        requested: '!!',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
      }
    });
  });

  describe('Rule 5: already_bound rejection ({ field: "requested", reason: "already_bound" })', () => {
    it('rejects requested domain matching current primary domain exactly', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'id6446755',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }
    });

    it('rejects requested domain matching current primary domain after normalization (case / whitespace)', () => {
      const variations = [
        'ID6446755',
        'Id6446755',
        '  id6446755  ',
        '\t id6446755 \n',
        '  ID6446755  ',
      ];
      for (const v of variations) {
        const res = planTenantDomainChange({
          current: baseCurrent,
          requested: v,
          plan: 'max',
        });
        expect(isErr(res), `Expected "${v}" to fail with already_bound`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
        }
      }
    });

    it('rejects requested domain matching an existing custom domain in current', () => {
      const multiCurrent: readonly TenantDomainRecord[] = [
        { domain: 'main-org', kind: 'primary' },
        { domain: 'alias-one', kind: 'custom' },
        { domain: 'alias-two', kind: 'custom' },
      ];

      const res1 = planTenantDomainChange({
        current: multiCurrent,
        requested: 'alias-one',
        plan: 'max',
      });
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error).toBeInstanceOf(ValidationError);
        expect(res1.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }

      const res2 = planTenantDomainChange({
        current: multiCurrent,
        requested: 'alias-two',
        plan: 'max',
      });
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error).toBeInstanceOf(ValidationError);
        expect(res2.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }
    });

    it('rejects requested domain matching existing custom domain with case/trim normalization', () => {
      const multiCurrent: readonly TenantDomainRecord[] = [
        { domain: 'main-org', kind: 'primary' },
        { domain: 'my-custom-shop', kind: 'custom' },
      ];

      const res = planTenantDomainChange({
        current: multiCurrent,
        requested: '  My-Custom-Shop  ',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }
    });
  });

  describe('Rule 6: success scenarios and retained domains preservation', () => {
    it('successfully plans domain change from initial primary domain', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('sushi-i-gedza');
        expect(res.value.retained).toEqual(['id6446755']);
      }
    });

    it('normalizes requested domain in primary result: "Sushi-I-Gedza" -> "sushi-i-gedza"', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'Sushi-I-Gedza',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('sushi-i-gedza');
        expect(res.value.retained).toEqual(['id6446755']);
      }
    });

    it('normalizes requested domain with leading/trailing whitespace: "  my-brand  " -> "my-brand"', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: '  my-brand  ',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('my-brand');
        expect(res.value.retained).toEqual(['id6446755']);
      }
    });

    it('core invariant: previous primary address is ALWAYS included in retained', () => {
      const current: readonly TenantDomainRecord[] = [
        { domain: 'auto-registered-domain', kind: 'primary' },
      ];
      const res = planTenantDomainChange({
        current,
        requested: 'custom-brand-name',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.retained).toContain('auto-registered-domain');
        expect(res.value.retained).toEqual(['auto-registered-domain']);
      }
    });

    it('retains ALL addresses from current in the exact same order', () => {
      const current: readonly TenantDomainRecord[] = [
        { domain: 'initial-id-1234', kind: 'primary' },
        { domain: 'first-historic-alias', kind: 'custom' },
        { domain: 'second-historic-alias', kind: 'custom' },
        { domain: 'third-historic-alias', kind: 'custom' },
      ];

      const res = planTenantDomainChange({
        current,
        requested: 'fourth-historic-brand',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('fourth-historic-brand');
        expect(res.value.retained).toEqual([
          'initial-id-1234',
          'first-historic-alias',
          'second-historic-alias',
          'third-historic-alias',
        ]);
        expect(res.value.retained.length).toBe(4);
      }
    });

    it('preserves exact order even when primary record is in the middle or end of current', () => {
      const currentMiddlePrimary: readonly TenantDomainRecord[] = [
        { domain: 'first-custom', kind: 'custom' },
        { domain: 'middle-primary', kind: 'primary' },
        { domain: 'last-custom', kind: 'custom' },
      ];

      const res = planTenantDomainChange({
        current: currentMiddlePrimary,
        requested: 'new-active-primary',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('new-active-primary');
        expect(res.value.retained).toEqual([
          'first-custom',
          'middle-primary',
          'last-custom',
        ]);
      }
    });

    it('preserves exact order when primary record is at the end of current', () => {
      const currentEndPrimary: readonly TenantDomainRecord[] = [
        { domain: 'custom-alpha', kind: 'custom' },
        { domain: 'custom-beta', kind: 'custom' },
        { domain: 'end-primary', kind: 'primary' },
      ];

      const res = planTenantDomainChange({
        current: currentEndPrimary,
        requested: 'next-brand',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('next-brand');
        expect(res.value.retained).toEqual([
          'custom-alpha',
          'custom-beta',
          'end-primary',
        ]);
      }
    });

    it('result object and retained array are frozen (immutable)', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'sushi-i-gedza',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(Object.isFrozen(res.value.retained)).toBe(true);

        expect(() => {
          // @ts-expect-error verifying runtime immutability
          res.value.primary = 'mutated';
        }).toThrow();

        expect(() => {
          // @ts-expect-error verifying runtime immutability
          (res.value.retained as string[]).push('mutated');
        }).toThrow();
      }
    });

    it('input current array and its objects are not mutated', () => {
      const record1: TenantDomainRecord = { domain: 'p1-id', kind: 'primary' };
      const record2: TenantDomainRecord = { domain: 'c1-alias', kind: 'custom' };
      const current: TenantDomainRecord[] = [record1, record2];

      const copyCurrent = JSON.parse(JSON.stringify(current));

      const res = planTenantDomainChange({
        current,
        requested: 'brand-new-org',
        plan: 'max',
      });

      expect(isOk(res)).toBe(true);
      expect(current).toEqual(copyCurrent);
      expect(current.length).toBe(2);
      expect(current[0]).toBe(record1);
      expect(current[1]).toBe(record2);
      expect(record1.domain).toBe('p1-id');
      expect(record1.kind).toBe('primary');
      expect(record2.domain).toBe('c1-alias');
      expect(record2.kind).toBe('custom');
    });

    it('works seamlessly when input current is already frozen (Object.freeze)', () => {
      const frozenCurrent = Object.freeze([
        Object.freeze({ domain: 'frozen-primary', kind: 'primary' as const }),
        Object.freeze({ domain: 'frozen-custom', kind: 'custom' as const }),
      ]);

      const res = planTenantDomainChange({
        current: frozenCurrent,
        requested: 'new-valid-org',
        plan: 'max',
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('new-valid-org');
        expect(res.value.retained).toEqual(['frozen-primary', 'frozen-custom']);
      }
    });
  });

  describe('Mutation resilience tests', () => {
    it('mutation catch: fails if retained omits previous primary', () => {
      const res = planTenantDomainChange({
        current: [
          { domain: 'old-primary', kind: 'primary' },
          { domain: 'old-custom', kind: 'custom' },
        ],
        requested: 'brand-new',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.retained).toEqual(['old-primary', 'old-custom']);
        expect(res.value.retained[0]).toBe('old-primary');
      }
    });

    it('mutation catch: fails if retained sorts domains lexicographically instead of preserving input order', () => {
      const res = planTenantDomainChange({
        current: [
          { domain: 'z-primary', kind: 'primary' },
          { domain: 'a-custom', kind: 'custom' },
          { domain: 'm-custom', kind: 'custom' },
        ],
        requested: 'brand-new',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.retained).toEqual(['z-primary', 'a-custom', 'm-custom']);
      }
    });

    it('mutation catch: fails if primary is not lowercased', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'UPPERCASE-DOMAIN',
        plan: 'max',
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.primary).toBe('uppercase-domain');
        expect(res.value.primary).not.toBe('UPPERCASE-DOMAIN');
      }
    });

    it('mutation catch: fails if plan check is relaxed to allow case-insensitive "MAX"', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'brand-new',
        plan: 'MAX',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
      }
    });

    it('mutation catch: fails if already_bound does not normalize requested before comparison', () => {
      const res = planTenantDomainChange({
        current: [{ domain: 'mixed-case-store', kind: 'primary' }],
        requested: 'MIXED-CASE-STORE',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }
    });

    it('mutation catch: fails if already_bound only checks primary and forgets custom', () => {
      const res = planTenantDomainChange({
        current: [
          { domain: 'p-store', kind: 'primary' },
          { domain: 'c-store', kind: 'custom' },
        ],
        requested: 'c-store',
        plan: 'max',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'requested', reason: 'already_bound' });
      }
    });

    it('mutation catch: fails if free plan is allowed with valid domain', () => {
      const res = planTenantDomainChange({
        current: baseCurrent,
        requested: 'brand-new',
        plan: 'free',
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'plan', reason: 'not_allowed' });
      }
    });
  });
});
