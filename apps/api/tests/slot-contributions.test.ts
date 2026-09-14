import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  resolveSlotContributions,
  type ResolvedSlot,
} from '../src/slot-contributions.js';
import {
  type SlotContribution,
  type UiExtensionIndex,
} from '../src/ui-extensions.js';

describe('resolveSlotContributions unit tests (FND-API-19)', () => {
  const sampleIndex: UiExtensionIndex = Object.freeze({
    slots: Object.freeze([
      Object.freeze({
        slot: 'dashboard.top',
        contributions: Object.freeze([
          Object.freeze({ moduleId: 'ru.krona.billing', component: 'BillingWidget' }),
          Object.freeze({ moduleId: 'ru.krona.crm', component: 'CrmWidget' }),
        ]),
      }),
      Object.freeze({
        slot: 'settings.module',
        contributions: Object.freeze([
          Object.freeze({ moduleId: 'ru.krona.auth', component: 'AuthSettings' }),
          Object.freeze({ moduleId: 'ru.krona.billing', component: 'BillingSettings' }),
          Object.freeze({ moduleId: 'ru.krona.crm', component: 'CrmSettings' }),
        ]),
      }),
    ]),
  });

  describe('Surface and Result contract (Requirements 9, 10)', () => {
    it('is exported as a function', () => {
      expect(typeof resolveSlotContributions).toBe('function');
    });

    it('returns an Ok Result for valid inputs', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.billing']);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slot).toBe('settings.module');
        expect(result.value.contributions).toEqual<SlotContribution[]>([
          { moduleId: 'ru.krona.billing', component: 'BillingSettings' },
        ]);
        expect(result.value.hiddenCount).toBe(2);
      }
    });

    it('never throws on arbitrary, null, undefined, or cyclic inputs', () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;

      expect(() => resolveSlotContributions(undefined as unknown as UiExtensionIndex, 'slot', [])).not.toThrow();
      expect(() => resolveSlotContributions(null as unknown as UiExtensionIndex, 'slot', [])).not.toThrow();
      expect(() => resolveSlotContributions(cyclic as unknown as UiExtensionIndex, 'slot', [])).not.toThrow();
      expect(() => resolveSlotContributions(sampleIndex, cyclic, [])).not.toThrow();
      expect(() => resolveSlotContributions(sampleIndex, 'slot', cyclic as unknown as readonly string[])).not.toThrow();
      expect(() => resolveSlotContributions(123 as unknown as UiExtensionIndex, 456, 789 as unknown as readonly string[])).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields or message', () => {
      const secretSlot = 'SUPER_SECRET_TOKEN_XYZ';
      const result = resolveSlotContributions(sampleIndex, `   ${secretSlot}   `, ['ru.krona.billing']);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secretSlot);
        expect(result.error.message).not.toContain(secretSlot);
        expect(result.error.details).toEqual({
          field: 'slot',
          reason: 'invalid_value',
        });
      }
    });
  });

  describe('Requirement 1: index validation (field: index, reason: invalid_type)', () => {
    const invalidIndices: { desc: string; input: unknown }[] = [
      { desc: 'undefined', input: undefined },
      { desc: 'null', input: null },
      { desc: 'number 0', input: 0 },
      { desc: 'number 123', input: 123 },
      { desc: 'negative number', input: -1 },
      { desc: 'NaN', input: Number.NaN },
      { desc: 'boolean true', input: true },
      { desc: 'boolean false', input: false },
      { desc: 'empty string', input: '' },
      { desc: 'string', input: 'not-an-index' },
      { desc: 'symbol', input: Symbol('index') },
      { desc: 'function', input: () => ({ slots: [] }) },
      { desc: 'empty array', input: [] },
      { desc: 'array with objects', input: [{ slots: [] }] },
      { desc: 'empty object {}', input: {} },
      { desc: 'object with missing slots property', input: { notSlots: [] } },
      { desc: 'object with null slots', input: { slots: null } },
      { desc: 'object with undefined slots', input: { slots: undefined } },
      { desc: 'object with number slots', input: { slots: 42 } },
      { desc: 'object with string slots', input: { slots: 'slots' } },
      { desc: 'object with boolean slots', input: { slots: true } },
      { desc: 'object with object slots', input: { slots: {} } },
    ];

    it.each(invalidIndices)('returns err(field: index, reason: invalid_type) for $desc', ({ input }) => {
      const result = resolveSlotContributions(input as unknown as UiExtensionIndex, 'settings.module', [
        'ru.krona.billing',
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'index',
          reason: 'invalid_type',
        });
      }
    });

    it('accepts valid index with empty slots array', () => {
      const emptyIdx: UiExtensionIndex = { slots: [] };
      const result = resolveSlotContributions(emptyIdx, 'settings.module', ['ru.krona.billing']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(0);
      }
    });
  });

  describe('Requirement 2: slot validation (field: slot, reason: invalid_value)', () => {
    const invalidSlots: { desc: string; input: unknown }[] = [
      { desc: 'undefined', input: undefined },
      { desc: 'null', input: null },
      { desc: 'number 0', input: 0 },
      { desc: 'number 123', input: 123 },
      { desc: 'boolean true', input: true },
      { desc: 'boolean false', input: false },
      { desc: 'symbol', input: Symbol('slot') },
      { desc: 'empty object {}', input: {} },
      { desc: 'array []', input: [] },
      { desc: 'function', input: () => 'slot' },
      { desc: 'empty string', input: '' },
      { desc: 'single space', input: ' ' },
      { desc: 'multiple spaces', input: '   ' },
      { desc: 'tab', input: '\t' },
      { desc: 'newline', input: '\n' },
      { desc: 'carriage return newline', input: '\r\n' },
      { desc: 'leading space', input: ' settings.module' },
      { desc: 'trailing space', input: 'settings.module ' },
      { desc: 'leading and trailing spaces', input: ' settings.module ' },
      { desc: 'leading tab', input: '\tsettings.module' },
      { desc: 'trailing tab', input: 'settings.module\t' },
      { desc: 'leading newline', input: '\nsettings.module' },
      { desc: 'trailing newline', input: 'settings.module\n' },
    ];

    it.each(invalidSlots)('returns err(field: slot, reason: invalid_value) for $desc', ({ input }) => {
      const result = resolveSlotContributions(sampleIndex, input, ['ru.krona.billing']);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'slot',
          reason: 'invalid_value',
        });
      }
    });

    it('accepts valid non-empty slot string without leading or trailing spaces', () => {
      const validSlots = [
        'settings.module',
        'dashboard.top',
        'header.user_menu',
        'a',
        'custom-slot_name.part',
        'slot with internal spaces',
      ];
      for (const slot of validSlots) {
        const result = resolveSlotContributions(sampleIndex, slot, []);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.slot).toBe(slot);
        }
      }
    });
  });

  describe('Requirement 3: allowedModuleIds validation (field: allowedModuleIds, reason: invalid_type)', () => {
    const invalidAllowedInputs: { desc: string; input: unknown }[] = [
      { desc: 'undefined', input: undefined },
      { desc: 'null', input: null },
      { desc: 'number', input: 123 },
      { desc: 'boolean', input: true },
      { desc: 'string', input: 'ru.krona.billing' },
      { desc: 'empty string', input: '' },
      { desc: 'object {}', input: {} },
      { desc: 'symbol', input: Symbol('allowed') },
      { desc: 'function', input: () => [] },
      { desc: 'array with null element', input: [null] },
      { desc: 'array with undefined element', input: [undefined] },
      { desc: 'array with number element', input: [123] },
      { desc: 'array with boolean element', input: [true] },
      { desc: 'array with object element', input: [{}] },
      { desc: 'array with array element', input: [[]] },
      { desc: 'array with mixed string and number', input: ['ru.krona.billing', 42] },
      { desc: 'array with mixed string and null', input: [null, 'ru.krona.billing'] },
      { desc: 'array with mixed string and undefined', input: ['ru.krona.a', undefined, 'ru.krona.b'] },
    ];

    it.each(invalidAllowedInputs)(
      'returns err(field: allowedModuleIds, reason: invalid_type) for $desc',
      ({ input }) => {
        const result = resolveSlotContributions(
          sampleIndex,
          'settings.module',
          input as unknown as readonly string[],
        );
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'allowedModuleIds',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('accepts empty array [] as allowedModuleIds: returns empty contributions, not an error', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', []);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slot).toBe('settings.module');
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(3);
      }
    });
  });

  describe('Requirement 4: Slot absent from index gives empty contributions and hiddenCount: 0', () => {
    it('returns ok with empty contributions and hiddenCount 0 when slot does not exist in non-empty index', () => {
      const result = resolveSlotContributions(sampleIndex, 'unknown.slot', ['ru.krona.billing']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ResolvedSlot>({
          slot: 'unknown.slot',
          contributions: [],
          hiddenCount: 0,
        });
      }
    });

    it('returns ok with empty contributions and hiddenCount 0 when index has no slots at all', () => {
      const emptyIndex: UiExtensionIndex = { slots: [] };
      const result = resolveSlotContributions(emptyIndex, 'settings.module', [
        'ru.krona.billing',
        'ru.krona.crm',
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ResolvedSlot>({
          slot: 'settings.module',
          contributions: [],
          hiddenCount: 0,
        });
      }
    });

    it('returns ok with empty contributions and hiddenCount 0 when slot is absent and allowedModuleIds is empty', () => {
      const result = resolveSlotContributions(sampleIndex, 'nonexistent.slot', []);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ResolvedSlot>({
          slot: 'nonexistent.slot',
          contributions: [],
          hiddenCount: 0,
        });
      }
    });
  });

  describe('Requirement 5: Strict full moduleId matching (no prefix, no short name)', () => {
    const strictIndex: UiExtensionIndex = Object.freeze({
      slots: Object.freeze([
        Object.freeze({
          slot: 'staff.view',
          contributions: Object.freeze([
            Object.freeze({ moduleId: 'ru.krona.staff', component: 'StaffView' }),
          ]),
        }),
      ]),
    });

    it('matches when allowedModuleIds contains exact full moduleId', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['ru.krona.staff']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual<SlotContribution[]>([
          { moduleId: 'ru.krona.staff', component: 'StaffView' },
        ]);
        expect(result.value.hiddenCount).toBe(0);
      }
    });

    it('does NOT match by short name: ru.krona.staff in index vs staff in allowedModuleIds', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['staff']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('does NOT match by prefix: ru.krona.staff in index vs ru.krona in allowedModuleIds', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['ru.krona']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('does NOT match by foreign namespace with same short name: ru.krona.staff in index vs ru.acme.staff in allowedModuleIds', () => {
      // Mandatory test explicitly specified in FND-API-19 specification
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['ru.acme.staff']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('does NOT match by sub-namespace: ru.krona.staff in index vs ru.krona.staff.payroll in allowedModuleIds', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['ru.krona.staff.payroll']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('does NOT match by case differences (strict case-sensitive comparison)', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', ['RU.KRONA.STAFF']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('does NOT match when allowed moduleId has trailing or leading spaces', () => {
      const result = resolveSlotContributions(strictIndex, 'staff.view', [' ru.krona.staff ']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });
  });

  describe('Requirement 6: hiddenCount calculation and information hygiene', () => {
    it('returns hiddenCount = 0 when all contributions are allowed', () => {
      const result = resolveSlotContributions(sampleIndex, 'dashboard.top', [
        'ru.krona.billing',
        'ru.krona.crm',
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toHaveLength(2);
        expect(result.value.hiddenCount).toBe(0);
      }
    });

    it('returns hiddenCount = total when no contributions are allowed', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.unrelated']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual([]);
        expect(result.value.hiddenCount).toBe(3);
      }
    });

    it('correctly partitions contributions into visible and hiddenCount on partial access', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', [
        'ru.krona.auth',
        'ru.krona.crm',
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toHaveLength(2);
        expect(result.value.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.auth',
          'ru.krona.crm',
        ]);
        expect(result.value.hiddenCount).toBe(1);
      }
    });

    it('ensures information hygiene: result contains only slot, contributions, and hiddenCount (no hidden names or ids)', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.auth']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const keys = Object.keys(result.value).sort();
        expect(keys).toEqual(['contributions', 'hiddenCount', 'slot']);

        const jsonStr = JSON.stringify(result.value);
        expect(jsonStr).not.toContain('ru.krona.billing');
        expect(jsonStr).not.toContain('BillingSettings');
        expect(jsonStr).not.toContain('ru.krona.crm');
        expect(jsonStr).not.toContain('CrmSettings');
      }
    });
  });

  describe('Requirement 7: Preserves original contribution order from index', () => {
    it('preserves index contribution order regardless of allowedModuleIds order', () => {
      const multiIndex: UiExtensionIndex = Object.freeze({
        slots: Object.freeze([
          Object.freeze({
            slot: 'ordered.slot',
            contributions: Object.freeze([
              Object.freeze({ moduleId: 'ru.krona.first', component: 'Comp1' }),
              Object.freeze({ moduleId: 'ru.krona.second', component: 'Comp2' }),
              Object.freeze({ moduleId: 'ru.krona.third', component: 'Comp3' }),
              Object.freeze({ moduleId: 'ru.krona.fourth', component: 'Comp4' }),
            ]),
          }),
        ]),
      });

      const resReverse = resolveSlotContributions(multiIndex, 'ordered.slot', [
        'ru.krona.fourth',
        'ru.krona.third',
        'ru.krona.first',
      ]);
      expect(isOk(resReverse)).toBe(true);
      if (resReverse.ok) {
        expect(resReverse.value.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.first',
          'ru.krona.third',
          'ru.krona.fourth',
        ]);
        expect(resReverse.value.hiddenCount).toBe(1);
      }

      const resRandom = resolveSlotContributions(multiIndex, 'ordered.slot', [
        'ru.krona.third',
        'ru.krona.first',
        'ru.krona.fourth',
        'ru.krona.second',
      ]);
      expect(isOk(resRandom)).toBe(true);
      if (resRandom.ok) {
        expect(resRandom.value.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.first',
          'ru.krona.second',
          'ru.krona.third',
          'ru.krona.fourth',
        ]);
        expect(resRandom.value.hiddenCount).toBe(0);
      }
    });
  });

  describe('Requirement 8: Duplicates in allowedModuleIds do not affect result', () => {
    it('produces identical result when allowedModuleIds contains duplicates', () => {
      const resultUnique = resolveSlotContributions(sampleIndex, 'settings.module', [
        'ru.krona.auth',
        'ru.krona.crm',
      ]);
      const resultDuplicates = resolveSlotContributions(sampleIndex, 'settings.module', [
        'ru.krona.auth',
        'ru.krona.crm',
        'ru.krona.auth',
        'ru.krona.auth',
        'ru.krona.crm',
      ]);

      expect(isOk(resultUnique)).toBe(true);
      expect(isOk(resultDuplicates)).toBe(true);
      if (resultUnique.ok && resultDuplicates.ok) {
        expect(resultDuplicates.value).toEqual(resultUnique.value);
        expect(resultDuplicates.value.contributions).toHaveLength(2);
        expect(resultDuplicates.value.hiddenCount).toBe(1);
      }
    });
  });

  describe('Requirement 9: Purity, immutability, freeze, and prototype safety', () => {
    it('deeply freezes the returned ResolvedSlot object and contributions array and items', () => {
      const result = resolveSlotContributions(sampleIndex, 'settings.module', [
        'ru.krona.auth',
        'ru.krona.billing',
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.contributions)).toBe(true);
        for (const contrib of result.value.contributions) {
          expect(Object.isFrozen(contrib)).toBe(true);
        }
      }
    });

    it('freezes the empty contributions array when result is empty', () => {
      const result = resolveSlotContributions(sampleIndex, 'unknown.slot', []);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.contributions)).toBe(true);
      }
    });

    it('does not mutate input index or allowedModuleIds array', () => {
      const originalContribs = [
        { moduleId: 'ru.krona.billing', component: 'BillingWidget' },
        { moduleId: 'ru.krona.crm', component: 'CrmWidget' },
      ];
      const originalSlots = [
        { slot: 'dashboard.top', contributions: originalContribs },
      ];
      const mutableIndex: UiExtensionIndex = { slots: originalSlots };
      const mutableAllowed = ['ru.krona.billing'];

      const result = resolveSlotContributions(mutableIndex, 'dashboard.top', mutableAllowed);
      expect(isOk(result)).toBe(true);

      expect(mutableAllowed).toEqual(['ru.krona.billing']);
      expect(mutableIndex.slots).toHaveLength(1);
      expect(mutableIndex.slots[0]?.contributions).toHaveLength(2);
      expect(originalContribs[0]?.moduleId).toBe('ru.krona.billing');
      expect(originalContribs[1]?.moduleId).toBe('ru.krona.crm');
    });

    it('works correctly when inputs are already frozen', () => {
      const frozenIndex = Object.freeze({
        slots: Object.freeze([
          Object.freeze({
            slot: 'frozen.slot',
            contributions: Object.freeze([
              Object.freeze({ moduleId: 'ru.krona.frozen', component: 'FrozenComp' }),
            ]),
          }),
        ]),
      });
      const frozenAllowed = Object.freeze(['ru.krona.frozen']);

      const result = resolveSlotContributions(frozenIndex, 'frozen.slot', frozenAllowed);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual<SlotContribution[]>([
          { moduleId: 'ru.krona.frozen', component: 'FrozenComp' },
        ]);
        expect(result.value.hiddenCount).toBe(0);
      }
    });

    it('handles Object.create(null) objects cleanly (prototype-safe)', () => {
      const bareIndex = Object.create(null);
      const bareSlot = Object.create(null);
      bareSlot.slot = 'bare.slot';
      const bareContrib = Object.create(null);
      bareContrib.moduleId = 'ru.krona.bare';
      bareContrib.component = 'BareComp';
      bareSlot.contributions = [bareContrib];
      bareIndex.slots = [bareSlot];

      const result = resolveSlotContributions(bareIndex, 'bare.slot', ['ru.krona.bare']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.contributions).toEqual<SlotContribution[]>([
          { moduleId: 'ru.krona.bare', component: 'BareComp' },
        ]);
        expect(result.value.hiddenCount).toBe(0);
      }
    });

    it('is immune to prototype pollution on Object.prototype', () => {
      const proto = Object.prototype as Record<string, unknown>;
      try {
        proto.pollutedField = 'danger';
        proto.slot = 'polluted.slot';

        const result = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.auth']);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect('pollutedField' in result.value).toBe(false);
          expect(result.value.slot).toBe('settings.module');
        }
      } finally {
        delete proto.pollutedField;
        delete proto.slot;
      }
    });

    it('is deterministic and pure across repeated calls', () => {
      const res1 = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.auth']);
      const res2 = resolveSlotContributions(sampleIndex, 'settings.module', ['ru.krona.auth']);
      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (res1.ok && res2.ok) {
        expect(res1.value).toEqual(res2.value);
      }
    });
  });

  describe('Requirement 10: Validation precedence', () => {
    it('validates index before slot: returns err(index) when both index and slot are invalid', () => {
      const result = resolveSlotContributions(null as unknown as UiExtensionIndex, '', []);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'index',
          reason: 'invalid_type',
        });
      }
    });

    it('validates slot before allowedModuleIds: returns err(slot) when slot and allowedModuleIds are invalid', () => {
      const result = resolveSlotContributions(
        sampleIndex,
        '  invalid slot with spaces  ',
        'not-an-array' as unknown as readonly string[],
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'slot',
          reason: 'invalid_value',
        });
      }
    });

    it('validates allowedModuleIds when index and slot are valid', () => {
      const result = resolveSlotContributions(
        sampleIndex,
        'valid.slot',
        null as unknown as readonly string[],
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'allowedModuleIds',
          reason: 'invalid_type',
        });
      }
    });
  });
});
