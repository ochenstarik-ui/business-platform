import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleMountTable,
  type ModuleMountTable,
} from '../src/module-mount.js';
import { type MountedModule } from '../src/module-route.js';

describe('buildModuleMountTable unit tests (FND-API-2)', () => {
  describe('Surface and Result contract (Requirement 7)', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleMountTable).toBe('function');
    });

    it('returns an Ok Result for empty array', () => {
      const result = buildModuleMountTable([]);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleMountTable>({
          modules: [],
        });
      }
    });

    it('returns an Ok Result for a valid module list', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules).toHaveLength(1);
        expect(result.value.modules[0]).toEqual<MountedModule>({
          id: 'ru.krona.staff',
          apiPrefix: '/api/v1/staff',
          state: 'installed',
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      expect(() => buildModuleMountTable(undefined)).not.toThrow();
      expect(() => buildModuleMountTable(null)).not.toThrow();
      expect(() => buildModuleMountTable(123)).not.toThrow();
      expect(() => buildModuleMountTable('string')).not.toThrow();
      expect(() => buildModuleMountTable({})).not.toThrow();
      expect(() => buildModuleMountTable(Symbol('test'))).not.toThrow();
      expect(() => buildModuleMountTable(() => {})).not.toThrow();
      expect(() => buildModuleMountTable([null, undefined, 42, ''])).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => buildModuleMountTable(cyclic)).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields', () => {
      const secret = 'SUPER_SECRET_INTERNAL_TOKEN_XYZ';
      const result = buildModuleMountTable([
        { id: secret, apiPrefix: '/api/v1/test' },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secret);
      }
    });
  });

  describe('Requirement 1: Input must be an array', () => {
    const nonArrayInputs = [
      null,
      undefined,
      123,
      -1,
      0,
      true,
      false,
      'not an array',
      '',
      {},
      { modules: [] },
      { length: 0 },
      () => [],
      Symbol('modules'),
      new Date(),
      new Set(),
      new Map(),
    ];

    it.each(nonArrayInputs)(
      'returns err(field: "modules", reason: "invalid_type") for non-array input: %s',
      (input) => {
        const result = buildModuleMountTable(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'modules',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('returns ok({ modules: [] }) for empty array []', () => {
      const result = buildModuleMountTable([]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules).toEqual([]);
      }
    });
  });

  describe('Requirement 2: Element structure and ID validation', () => {
    const validIds = [
      'ru.krona.staff',
      'ru.krona.billing',
      'ru.krona.crm.leads',
      'ru.krona.core.v1.auth',
      'ru.krona.module1.sub2',
      'ru.krona.a.b.c.d.e',
      'ru.krona.m0',
    ];

    it.each(validIds)('accepts valid reverse-DNS ID: %s', (id) => {
      const result = buildModuleMountTable([{ id, apiPrefix: '/api/v1/test' }]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.id).toBe(id);
      }
    });

    const invalidIdElements = [
      { desc: 'null element', item: null },
      { desc: 'undefined element', item: undefined },
      { desc: 'primitive string element', item: 'ru.krona.staff' },
      { desc: 'primitive number element', item: 123 },
      { desc: 'missing id property', item: { apiPrefix: '/api/v1/staff' } },
      { desc: 'null id', item: { id: null, apiPrefix: '/api/v1/staff' } },
      { desc: 'undefined id', item: { id: undefined, apiPrefix: '/api/v1/staff' } },
      { desc: 'number id', item: { id: 123, apiPrefix: '/api/v1/staff' } },
      { desc: 'boolean id', item: { id: true, apiPrefix: '/api/v1/staff' } },
      { desc: 'empty string id', item: { id: '', apiPrefix: '/api/v1/staff' } },
      { desc: 'whitespace-only id', item: { id: '   ', apiPrefix: '/api/v1/staff' } },
      { desc: 'fewer than 3 segments (1 segment)', item: { id: 'krona', apiPrefix: '/api/v1/staff' } },
      { desc: 'fewer than 3 segments (2 segments)', item: { id: 'ru.krona', apiPrefix: '/api/v1/staff' } },
      { desc: 'wrong root namespace (com)', item: { id: 'com.krona.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'wrong root namespace (org)', item: { id: 'org.krona.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'uppercase letters in segment', item: { id: 'ru.krona.Staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'uppercase root', item: { id: 'RU.KRONA.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'mixed case root', item: { id: 'ru.Krona.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'empty segment at end', item: { id: 'ru.krona.', apiPrefix: '/api/v1/staff' } },
      { desc: 'empty segment in middle', item: { id: 'ru..krona.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'empty segment between krona and name', item: { id: 'ru.krona..staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'leading dot', item: { id: '.ru.krona.staff', apiPrefix: '/api/v1/staff' } },
      { desc: 'hyphen in segment', item: { id: 'ru.krona.staff-hr', apiPrefix: '/api/v1/staff' } },
      { desc: 'underscore in segment', item: { id: 'ru.krona.staff_hr', apiPrefix: '/api/v1/staff' } },
      { desc: 'slash in segment', item: { id: 'ru.krona.staff/hr', apiPrefix: '/api/v1/staff' } },
      { desc: 'space in segment', item: { id: 'ru.krona.staff hr', apiPrefix: '/api/v1/staff' } },
    ];

    it.each(invalidIdElements)(
      'returns err(field: "id", reason: "invalid_id") for $desc',
      ({ item }) => {
        const result = buildModuleMountTable([item]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'id',
            reason: 'invalid_id',
          });
        }
      },
    );
  });

  describe('Requirement 2 & 3: apiPrefix validation and normalization', () => {
    it('normalizes apiPrefix by trimming whitespace', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '  /api/v1/staff  ' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.apiPrefix).toBe('/api/v1/staff');
      }
    });

    it('strips trailing slash(es) from apiPrefix during normalization', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff/' },
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/billing///' },
        { id: 'ru.krona.crm', apiPrefix: '   /api/v1/crm/   ' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const prefixes = result.value.modules.map((m) => m.apiPrefix);
        expect(prefixes).toContain('/api/v1/staff');
        expect(prefixes).toContain('/api/v1/billing');
        expect(prefixes).toContain('/api/v1/crm');
      }
    });

    const invalidPrefixElements = [
      { desc: 'missing apiPrefix property', item: { id: 'ru.krona.staff' } },
      { desc: 'null apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: null } },
      { desc: 'undefined apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: undefined } },
      { desc: 'number apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: 123 } },
      { desc: 'boolean apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: true } },
      { desc: 'empty string apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: '' } },
      { desc: 'whitespace-only apiPrefix', item: { id: 'ru.krona.staff', apiPrefix: '    ' } },
      { desc: 'does not start with slash', item: { id: 'ru.krona.staff', apiPrefix: 'api/v1/staff' } },
      { desc: 'relative path ./', item: { id: 'ru.krona.staff', apiPrefix: './api/v1' } },
      { desc: 'only single slash (empty after stripping trailing slash)', item: { id: 'ru.krona.staff', apiPrefix: '/' } },
      { desc: 'multiple slashes only (empty after stripping trailing slash)', item: { id: 'ru.krona.staff', apiPrefix: '///' } },
      { desc: 'whitespace and slashes only', item: { id: 'ru.krona.staff', apiPrefix: '   ///   ' } },
    ];

    it.each(invalidPrefixElements)(
      'returns err(field: "apiPrefix", reason: "invalid_prefix") for $desc',
      ({ item }) => {
        const result = buildModuleMountTable([item]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'apiPrefix',
            reason: 'invalid_prefix',
          });
        }
      },
    );
  });

  describe('Requirement 2: state property handling (FND-API-14)', () => {
    it('defaults state to installed when not provided (never defaults to enabled)', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.state).toBe('installed');
      }
    });

    it('returns err(field: "state", reason: "invalid_state") when state is explicitly undefined', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: undefined },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'state',
          reason: 'invalid_state',
        });
      }
    });

    it('preserves state: enabled', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: 'enabled' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.state).toBe('enabled');
      }
    });

    it('preserves state: disabled', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: 'disabled' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.state).toBe('disabled');
      }
    });

    it('preserves state: failed', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: 'failed' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.state).toBe('failed');
      }
    });

    it('preserves state: installed', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: 'installed' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]?.state).toBe('installed');
      }
    });

    it('returns err(field: "state", reason: "invalid_state") for invalid state values', () => {
      const invalidStates = [
        null,
        123,
        true,
        false,
        '',
        '   ',
        'active',
        'inactive',
        'unknown',
        'ENABLED',
        'Disabled',
        {},
        [],
      ];

      for (const invalid of invalidStates) {
        const result = buildModuleMountTable([
          { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: invalid },
        ]);
        expect(isErr(result), `expected err for state ${String(invalid)}`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'state',
            reason: 'invalid_state',
          });
        }
      }
    });
  });

  describe('Requirement 4: Duplicate detection', () => {
    it('returns err(reason: "duplicate_module_id") when duplicate id is present', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/employees' },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_module_id',
        });
      }
    });

    it('returns err(reason: "duplicate_prefix") when exact same apiPrefix is present', () => {
      const result = buildModuleMountTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/shared' },
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/shared' },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_prefix',
        });
      }
    });

    it('returns err(reason: "duplicate_prefix") when apiPrefixes collide after normalization', () => {
      const collisionCases = [
        [
          { id: 'ru.krona.staff', apiPrefix: '/api/v1/common' },
          { id: 'ru.krona.billing', apiPrefix: '/api/v1/common/' },
        ],
        [
          { id: 'ru.krona.staff', apiPrefix: '  /api/v1/test  ' },
          { id: 'ru.krona.billing', apiPrefix: '/api/v1/test///' },
        ],
      ];

      for (const input of collisionCases) {
        const result = buildModuleMountTable(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            reason: 'duplicate_prefix',
          });
        }
      }
    });
  });

  describe('Requirement 5: Sorting of modules (longest prefix first, then by id)', () => {
    it('sorts modules by descending length of normalized apiPrefix', () => {
      const shortMod = { id: 'ru.krona.org', apiPrefix: '/api/v1/org' };
      const medMod = { id: 'ru.krona.dept', apiPrefix: '/api/v1/org/departments' };
      const longMod = { id: 'ru.krona.hr', apiPrefix: '/api/v1/org/departments/hr' };

      const input = [shortMod, longMod, medMod];
      const result = buildModuleMountTable(input);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const prefixes = result.value.modules.map((m) => m.apiPrefix);
        expect(prefixes).toEqual([
          '/api/v1/org/departments/hr',
          '/api/v1/org/departments',
          '/api/v1/org',
        ]);
        expect(result.value.modules.map((m) => m.id)).toEqual([
          'ru.krona.hr',
          'ru.krona.dept',
          'ru.krona.org',
        ]);
      }
    });

    it('sorts modules by id ascending when apiPrefix lengths are equal', () => {
      const modB = { id: 'ru.krona.billing', apiPrefix: '/api/v1/bil' };
      const modA = { id: 'ru.krona.account', apiPrefix: '/api/v1/acc' };
      const modC = { id: 'ru.krona.checkout', apiPrefix: '/api/v1/chk' };

      const input = [modC, modB, modA];
      const result = buildModuleMountTable(input);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const ids = result.value.modules.map((m) => m.id);
        expect(ids).toEqual([
          'ru.krona.account',
          'ru.krona.billing',
          'ru.krona.checkout',
        ]);
      }
    });

    it('correctly handles mixed prefix lengths and equal prefix lengths', () => {
      const mods = [
        { id: 'ru.krona.z.longest', apiPrefix: '/api/v1/extra/super/long' },
        { id: 'ru.krona.b.mid', apiPrefix: '/api/v1/mid/two' },
        { id: 'ru.krona.a.mid', apiPrefix: '/api/v1/mid/one' },
        { id: 'ru.krona.short', apiPrefix: '/api/v1/sh' },
      ];

      const result = buildModuleMountTable(mods);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const ids = result.value.modules.map((m) => m.id);
        expect(ids).toEqual([
          'ru.krona.z.longest',
          'ru.krona.a.mid',
          'ru.krona.b.mid',
          'ru.krona.short',
        ]);
      }
    });

    it('is stable and independent of input array ordering', () => {
      const m1 = { id: 'ru.krona.a', apiPrefix: '/api/v1/aaa' };
      const m2 = { id: 'ru.krona.b', apiPrefix: '/api/v1/bbb' };
      const m3 = { id: 'ru.krona.c', apiPrefix: '/api/v1/long/path' };

      const perm1 = [m1, m2, m3];
      const perm2 = [m3, m2, m1];
      const perm3 = [m2, m3, m1];

      const res1 = buildModuleMountTable(perm1);
      const res2 = buildModuleMountTable(perm2);
      const res3 = buildModuleMountTable(perm3);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      expect(isOk(res3)).toBe(true);

      if (res1.ok && res2.ok && res3.ok) {
        expect(res1.value.modules).toEqual(res2.value.modules);
        expect(res2.value.modules).toEqual(res3.value.modules);
        expect(res1.value.modules[0]?.id).toBe('ru.krona.c');
        expect(res1.value.modules[1]?.id).toBe('ru.krona.a');
        expect(res1.value.modules[2]?.id).toBe('ru.krona.b');
      }
    });
  });

  describe('Requirement 6: Immutability, prototype safety, and extra field stripping', () => {
    it('does not mutate the input array or module elements', () => {
      const original = [
        { id: 'ru.krona.staff', apiPrefix: '  /api/v1/staff/  ', state: 'disabled' },
      ];
      const frozenInput = Object.freeze([
        Object.freeze({
          id: 'ru.krona.billing',
          apiPrefix: '  /api/v1/billing/  ',
        }),
      ]);

      const res1 = buildModuleMountTable(original);
      expect(isOk(res1)).toBe(true);
      expect(original[0]?.apiPrefix).toBe('  /api/v1/staff/  ');

      const res2 = buildModuleMountTable(frozenInput);
      expect(isOk(res2)).toBe(true);
    });

    it('strips extra properties from elements, retaining only id, apiPrefix, and state', () => {
      const input = [
        {
          id: 'ru.krona.staff',
          apiPrefix: '/api/v1/staff',
          extraField: 'to-be-removed',
          metadata: { role: 'admin' },
          internalToken: 12345,
          state: 'enabled',
        },
      ];

      const result = buildModuleMountTable(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const mod = result.value.modules[0] as unknown as Record<string, unknown>;
        expect(Object.keys(mod).sort()).toEqual(['apiPrefix', 'id', 'state']);
        expect('extraField' in mod).toBe(false);
        expect('metadata' in mod).toBe(false);
        expect('internalToken' in mod).toBe(false);
      }
    });

    it('handles Object.create(null) elements cleanly (prototype-safe)', () => {
      const bareMod = Object.create(null);
      bareMod.id = 'ru.krona.bare';
      bareMod.apiPrefix = '/api/v1/bare';
      bareMod.state = 'enabled';

      const result = buildModuleMountTable([bareMod]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.modules[0]).toEqual({
          id: 'ru.krona.bare',
          apiPrefix: '/api/v1/bare',
          state: 'enabled',
        });
      }
    });

    it('is not affected by prototype properties', () => {
      const pollutedInput = Object.assign(Object.create({ pollutedProp: 'hazard' }), {
        id: 'ru.krona.safe',
        apiPrefix: '/api/v1/safe',
      });

      const result = buildModuleMountTable([pollutedInput]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const mod = result.value.modules[0] as unknown as Record<string, unknown>;
        expect('pollutedProp' in mod).toBe(false);
      }
    });
  });

  describe('Requirement 7: First error returned', () => {
    it('returns the first error when an element has multiple errors (e.g. invalid id checked first)', () => {
      const result = buildModuleMountTable([
        { id: 'INVALID_ID', apiPrefix: 'invalid-prefix' },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'id',
          reason: 'invalid_id',
        });
      }
    });

    it('returns the error of the earlier element when multiple elements are invalid', () => {
      const result = buildModuleMountTable([
        { id: 'INVALID_ID_ONE', apiPrefix: '/api/v1/valid' },
        { id: 'ru.krona.valid', apiPrefix: 'invalid-prefix-two' },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'id',
          reason: 'invalid_id',
        });
      }
    });
  });

  describe('Requirement: MODULE_ID_RE consolidation (FND-API-17)', () => {
    it('does not declare its own MODULE_ID_RE and imports it from module-permissions.js', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const file = path.resolve(__dirname, '../src/module-mount.ts');
      const content = fs.readFileSync(file, 'utf-8');
      expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
      expect(content).not.toMatch(/(?:const|let|var)\s+MODULE_ID_RE\s*=/);
    });
  });
});

