import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildUiExtensionIndex,
  type SlotContribution,
  type UiExtensionDeclaration,
  type UiExtensionIndex,
} from '../src/ui-extensions.js';

describe('buildUiExtensionIndex unit tests (FND-API-9)', () => {
  describe('Surface and Result contract (Requirements 1, 8)', () => {
    it('is exported as a function', () => {
      expect(typeof buildUiExtensionIndex).toBe('function');
    });

    it('returns an Ok Result for empty array []', () => {
      const result = buildUiExtensionIndex([]);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<UiExtensionIndex>({
          slots: [],
        });
      }
    });

    it('returns an Ok Result for a valid module extension declaration', () => {
      const declarations: UiExtensionDeclaration[] = [
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [
            { slot: 'settings.module', component: 'SettingsGeneral' },
          ],
        },
      ];

      const result = buildUiExtensionIndex(declarations);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toHaveLength(1);
        expect(result.value.slots[0]).toEqual({
          slot: 'settings.module',
          contributions: [
            {
              moduleId: 'ru.krona.settings',
              component: 'SettingsGeneral',
            },
          ],
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      expect(() => buildUiExtensionIndex(undefined)).not.toThrow();
      expect(() => buildUiExtensionIndex(null)).not.toThrow();
      expect(() => buildUiExtensionIndex(123)).not.toThrow();
      expect(() => buildUiExtensionIndex('string')).not.toThrow();
      expect(() => buildUiExtensionIndex({})).not.toThrow();
      expect(() => buildUiExtensionIndex(Symbol('test'))).not.toThrow();
      expect(() => buildUiExtensionIndex(() => {})).not.toThrow();
      expect(() => buildUiExtensionIndex([null, undefined, 42, ''])).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => buildUiExtensionIndex(cyclic)).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields or message', () => {
      const secret = 'SUPER_SECRET_TOKEN_XYZ';
      const result = buildUiExtensionIndex([
        {
          moduleId: secret,
          uiExtensions: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secret);
        expect(result.error.message).not.toContain(secret);
      }
    });

    it('does not reflect raw invalid slot in error details or message', () => {
      const secretSlot = 'TOP_SECRET_SLOT_NAME';
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [{ slot: secretSlot, component: 'ValidComponent' }],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secretSlot);
        expect(result.error.message).not.toContain(secretSlot);
      }
    });

    it('does not reflect raw invalid component in error details or message', () => {
      const secretComponent = 'TOP SECRET COMPONENT WITH SPACES';
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [{ slot: 'settings.module', component: secretComponent }],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secretComponent);
        expect(result.error.message).not.toContain(secretComponent);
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
        const result = buildUiExtensionIndex(input);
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

    it('returns ok({ slots: [] }) for empty array []', () => {
      const result = buildUiExtensionIndex([]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toEqual([]);
      }
    });
  });

  describe('Requirement 2: moduleId validation and absence/emptiness of uiExtensions', () => {
    const validIds = [
      'ru.krona.settings',
      'ru.krona.billing',
      'ru.krona.crm.leads',
      'ru.krona.core.v1.auth',
      'ru.krona.module1.sub2',
      'ru.krona.a.b.c.d.e',
      'ru.krona.m0',
    ];

    it.each(validIds)('accepts valid reverse-DNS moduleId: %s', (id) => {
      const result = buildUiExtensionIndex([
        {
          moduleId: id,
          uiExtensions: [{ slot: 'settings.module', component: 'Comp' }],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots[0]?.contributions[0]?.moduleId).toBe(id);
      }
    });

    const invalidIdElements = [
      { desc: 'null element', item: null },
      { desc: 'undefined element', item: undefined },
      { desc: 'primitive string element', item: 'ru.krona.staff' },
      { desc: 'primitive number element', item: 123 },
      { desc: 'missing moduleId property', item: { uiExtensions: [] } },
      { desc: 'null moduleId', item: { moduleId: null, uiExtensions: [] } },
      { desc: 'undefined moduleId', item: { moduleId: undefined, uiExtensions: [] } },
      { desc: 'number moduleId', item: { moduleId: 123, uiExtensions: [] } },
      { desc: 'boolean moduleId', item: { moduleId: true, uiExtensions: [] } },
      { desc: 'empty string moduleId', item: { moduleId: '', uiExtensions: [] } },
      { desc: 'whitespace-only moduleId', item: { moduleId: '   ', uiExtensions: [] } },
      { desc: 'fewer than 3 segments (1 segment)', item: { moduleId: 'krona', uiExtensions: [] } },
      { desc: 'fewer than 3 segments (2 segments)', item: { moduleId: 'ru.krona', uiExtensions: [] } },
      { desc: 'wrong root namespace (com)', item: { moduleId: 'com.krona.staff', uiExtensions: [] } },
      { desc: 'wrong root namespace (org)', item: { moduleId: 'org.krona.staff', uiExtensions: [] } },
      { desc: 'wrong root namespace (ru.other)', item: { moduleId: 'ru.other.staff', uiExtensions: [] } },
      { desc: 'uppercase letters in segment', item: { moduleId: 'ru.krona.Staff', uiExtensions: [] } },
      { desc: 'uppercase root', item: { moduleId: 'RU.KRONA.staff', uiExtensions: [] } },
      { desc: 'mixed case root', item: { moduleId: 'ru.Krona.staff', uiExtensions: [] } },
      { desc: 'trailing dot', item: { moduleId: 'ru.krona.', uiExtensions: [] } },
      { desc: 'leading dot', item: { moduleId: '.ru.krona.staff', uiExtensions: [] } },
      { desc: 'double dot in middle', item: { moduleId: 'ru..krona.staff', uiExtensions: [] } },
      { desc: 'double dot between krona and name', item: { moduleId: 'ru.krona..staff', uiExtensions: [] } },
      { desc: 'hyphen in segment', item: { moduleId: 'ru.krona.staff-hr', uiExtensions: [] } },
      { desc: 'underscore in segment', item: { moduleId: 'ru.krona.staff_hr', uiExtensions: [] } },
      { desc: 'slash in segment', item: { moduleId: 'ru.krona.staff/hr', uiExtensions: [] } },
      { desc: 'space in segment', item: { moduleId: 'ru.krona.staff hr', uiExtensions: [] } },
    ];

    it.each(invalidIdElements)(
      'returns err(field: "moduleId", reason: "invalid_id") for $desc',
      ({ item }) => {
        const result = buildUiExtensionIndex([item]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      },
    );

    it('returns err(reason: "duplicate_module_id") on duplicate moduleId', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.billing',
          uiExtensions: [{ slot: 'settings.module', component: 'BillingOne' }],
        },
        {
          moduleId: 'ru.krona.billing',
          uiExtensions: [{ slot: 'settings.module', component: 'BillingTwo' }],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_module_id',
        });
      }
    });

    it('accepts modules with missing uiExtensions property', () => {
      const result = buildUiExtensionIndex([
        { moduleId: 'ru.krona.passive' },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toEqual([]);
      }
    });

    it('accepts modules with undefined uiExtensions property', () => {
      const result = buildUiExtensionIndex([
        { moduleId: 'ru.krona.passive', uiExtensions: undefined },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toEqual([]);
      }
    });

    it('accepts modules with empty uiExtensions array', () => {
      const result = buildUiExtensionIndex([
        { moduleId: 'ru.krona.passive', uiExtensions: [] },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toEqual([]);
      }
    });
  });

  describe('Requirement 3: slot format validation', () => {
    const validSlots = [
      'settings.module',
      'dashboard.top',
      'header.user_menu',
      'a.b',
      'a.b_c.d',
      'panel.item1.sub2',
      'app.shell.bottom_bar',
      'crm.lead_card.actions',
    ];

    it.each(validSlots)('accepts valid slot: %s', (slot) => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [{ slot, component: 'SettingsWidget' }],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots[0]?.slot).toBe(slot);
      }
    });

    const invalidSlots = [
      { desc: 'single segment (no dot)', slot: 'settings' },
      { desc: 'single segment 2', slot: 'module' },
      { desc: 'empty string', slot: '' },
      { desc: 'whitespace only', slot: '   ' },
      { desc: 'null slot', slot: null },
      { desc: 'undefined slot', slot: undefined },
      { desc: 'number slot', slot: 123 },
      { desc: 'boolean slot', slot: true },
      { desc: 'object slot', slot: {} },
      { desc: 'leading dot', slot: '.settings.module' },
      { desc: 'trailing dot', slot: 'settings.module.' },
      { desc: 'double dot in middle', slot: 'settings..module' },
      { desc: 'uppercase in first segment', slot: 'Settings.module' },
      { desc: 'uppercase in second segment', slot: 'settings.Module' },
      { desc: 'hyphen in slot', slot: 'settings.my-module' },
      { desc: 'space in slot', slot: 'settings. my_module' },
      { desc: 'slash in slot', slot: 'settings/module' },
      { desc: 'colon in slot', slot: 'settings:module' },
      { desc: 'underscore in first segment', slot: 'set_tings.module' },
    ];

    it.each(invalidSlots)(
      'returns err(field: "slot", reason: "invalid_slot") for $desc',
      ({ slot }) => {
        const result = buildUiExtensionIndex([
          {
            moduleId: 'ru.krona.settings',
            uiExtensions: [{ slot: slot as unknown as string, component: 'ValidComp' }],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'slot',
            reason: 'invalid_slot',
          });
        }
      },
    );
  });

  describe('Requirement 4: component format validation', () => {
    const validComponents = [
      'SettingsView',
      'MyComponent',
      'widget_1',
      'module.Component',
      'Button',
      'a',
      '123',
      'Widget-Card_Final',
    ];

    it.each(validComponents)('accepts valid component: %s', (component) => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [{ slot: 'settings.module', component }],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots[0]?.contributions[0]?.component).toBe(component);
      }
    });

    const invalidComponents = [
      { desc: 'empty string', component: '' },
      { desc: 'single space', component: ' ' },
      { desc: 'space in middle', component: 'Settings View' },
      { desc: 'leading space', component: ' SettingsView' },
      { desc: 'trailing space', component: 'SettingsView ' },
      { desc: 'tab character', component: 'Settings\tView' },
      { desc: 'newline character', component: 'Settings\nView' },
      { desc: 'null component', component: null },
      { desc: 'undefined component', component: undefined },
      { desc: 'number component', component: 123 },
      { desc: 'boolean component', component: true },
      { desc: 'object component', component: {} },
    ];

    it.each(invalidComponents)(
      'returns err(field: "component", reason: "invalid_component") for $desc',
      ({ component }) => {
        const result = buildUiExtensionIndex([
          {
            moduleId: 'ru.krona.settings',
            uiExtensions: [
              {
                slot: 'settings.module',
                component: component as unknown as string,
              },
            ],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'component',
            reason: 'invalid_component',
          });
        }
      },
    );
  });

  describe('Requirement 5: Duplicate slot within same module vs multiple modules per slot', () => {
    it('returns err(reason: "duplicate_slot_contribution") when a single module declares the same slot twice', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [
            { slot: 'settings.module', component: 'ComponentA' },
            { slot: 'settings.module', component: 'ComponentB' },
          ],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_slot_contribution',
        });
      }
    });

    it('allows different modules to contribute to the exact same slot', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.billing',
          uiExtensions: [{ slot: 'settings.module', component: 'BillingSettings' }],
        },
        {
          moduleId: 'ru.krona.crm',
          uiExtensions: [{ slot: 'settings.module', component: 'CrmSettings' }],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toHaveLength(1);
        expect(result.value.slots[0]?.slot).toBe('settings.module');
        expect(result.value.slots[0]?.contributions).toHaveLength(2);
        expect(result.value.slots[0]?.contributions).toEqual<SlotContribution[]>([
          { moduleId: 'ru.krona.billing', component: 'BillingSettings' },
          { moduleId: 'ru.krona.crm', component: 'CrmSettings' },
        ]);
      }
    });

    it('allows multiple modules to contribute across multiple shared and unique slots', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.mod1',
          uiExtensions: [
            { slot: 'dashboard.top', component: 'Top1' },
            { slot: 'dashboard.bottom', component: 'Bottom1' },
          ],
        },
        {
          moduleId: 'ru.krona.mod2',
          uiExtensions: [
            { slot: 'dashboard.top', component: 'Top2' },
            { slot: 'sidebar.main', component: 'Side2' },
          ],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toHaveLength(3);
        const slotNames = result.value.slots.map((s) => s.slot);
        expect(slotNames).toEqual(['dashboard.bottom', 'dashboard.top', 'sidebar.main']);

        const topSlot = result.value.slots.find((s) => s.slot === 'dashboard.top');
        expect(topSlot?.contributions).toHaveLength(2);
        expect(topSlot?.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.mod1',
          'ru.krona.mod2',
        ]);
      }
    });
  });

  describe('Requirement 6: Sorting order and reproducibility', () => {
    it('sorts slots ascending by slot name using </>, independent of input declaration order', () => {
      const input = [
        {
          moduleId: 'ru.krona.zeta',
          uiExtensions: [
            { slot: 'zebra.panel', component: 'ZebraComp' },
            { slot: 'alpha.panel', component: 'AlphaComp' },
            { slot: 'middle.panel', component: 'MiddleComp' },
          ],
        },
      ];

      const result = buildUiExtensionIndex(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const slotNames = result.value.slots.map((s) => s.slot);
        expect(slotNames).toEqual(['alpha.panel', 'middle.panel', 'zebra.panel']);
      }
    });

    it('sorts contributions within a slot ascending by moduleId using </>', () => {
      const input = [
        {
          moduleId: 'ru.krona.zebra',
          uiExtensions: [{ slot: 'shared.slot', component: 'ZebraComp' }],
        },
        {
          moduleId: 'ru.krona.alpha',
          uiExtensions: [{ slot: 'shared.slot', component: 'AlphaComp' }],
        },
        {
          moduleId: 'ru.krona.middle',
          uiExtensions: [{ slot: 'shared.slot', component: 'MiddleComp' }],
        },
      ];

      const result = buildUiExtensionIndex(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots).toHaveLength(1);
        const moduleIds = result.value.slots[0]?.contributions.map((c) => c.moduleId);
        expect(moduleIds).toEqual([
          'ru.krona.alpha',
          'ru.krona.middle',
          'ru.krona.zebra',
        ]);
        const components = result.value.slots[0]?.contributions.map((c) => c.component);
        expect(components).toEqual(['AlphaComp', 'MiddleComp', 'ZebraComp']);
      }
    });

    it('is completely reproducible and independent of module order in input array', () => {
      const modA = {
        moduleId: 'ru.krona.auth',
        uiExtensions: [
          { slot: 'header.right', component: 'AuthBadge' },
          { slot: 'settings.module', component: 'AuthSettings' },
        ],
      };
      const modB = {
        moduleId: 'ru.krona.billing',
        uiExtensions: [
          { slot: 'header.right', component: 'BillingBalance' },
          { slot: 'dashboard.main', component: 'BillingWidget' },
        ],
      };
      const modC = {
        moduleId: 'ru.krona.crm',
        uiExtensions: [
          { slot: 'dashboard.main', component: 'CrmFeed' },
          { slot: 'settings.module', component: 'CrmSettings' },
        ],
      };

      const perm1 = [modA, modB, modC];
      const perm2 = [modC, modA, modB];
      const perm3 = [modB, modC, modA];

      const res1 = buildUiExtensionIndex(perm1);
      const res2 = buildUiExtensionIndex(perm2);
      const res3 = buildUiExtensionIndex(perm3);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      expect(isOk(res3)).toBe(true);

      if (res1.ok && res2.ok && res3.ok) {
        expect(res1.value).toEqual(res2.value);
        expect(res2.value).toEqual(res3.value);

        const slotNames = res1.value.slots.map((s) => s.slot);
        expect(slotNames).toEqual(['dashboard.main', 'header.right', 'settings.module']);

        const dashboardSlot = res1.value.slots[0];
        expect(dashboardSlot?.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.billing',
          'ru.krona.crm',
        ]);

        const headerSlot = res1.value.slots[1];
        expect(headerSlot?.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.auth',
          'ru.krona.billing',
        ]);

        const settingsSlot = res1.value.slots[2];
        expect(settingsSlot?.contributions.map((c) => c.moduleId)).toEqual([
          'ru.krona.auth',
          'ru.krona.crm',
        ]);
      }
    });

    it('compares strings by standard code point order (< / >), not host locale', () => {
      const mod1 = {
        moduleId: 'ru.krona.a',
        uiExtensions: [
          { slot: 'slot.b', component: 'CompB' },
          { slot: 'slot.a', component: 'CompA' },
          { slot: 'slot.1', component: 'Comp1' },
          { slot: 'slot.0', component: 'Comp0' },
        ],
      };

      const result = buildUiExtensionIndex([mod1]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const slotNames = result.value.slots.map((s) => s.slot);
        expect(slotNames).toEqual(['slot.0', 'slot.1', 'slot.a', 'slot.b']);
      }
    });
  });

  describe('Requirement 7: Immutability, prototype safety, and property stripping', () => {
    it('freezes the returned object, slots array, slot entries, contributions array, and contribution items', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [
            { slot: 'settings.module', component: 'SettingsComponent' },
          ],
        },
      ]);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.slots)).toBe(true);
        expect(Object.isFrozen(result.value.slots[0])).toBe(true);
        expect(Object.isFrozen(result.value.slots[0]?.contributions)).toBe(true);
        expect(Object.isFrozen(result.value.slots[0]?.contributions[0])).toBe(true);
      }
    });

    it('freezes the empty slots array when no contributions exist', () => {
      const result = buildUiExtensionIndex([]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.slots)).toBe(true);
      }
    });

    it('does not mutate input array or input objects', () => {
      const extensionItem = { slot: 'settings.module', component: 'SettingsComp' };
      const moduleItem = {
        moduleId: 'ru.krona.settings',
        uiExtensions: [extensionItem],
      };
      const inputArray = [moduleItem];

      const frozenInput = Object.freeze([
        Object.freeze({
          moduleId: 'ru.krona.billing',
          uiExtensions: Object.freeze([
            Object.freeze({ slot: 'billing.balance', component: 'BalanceWidget' }),
          ]),
        }),
      ]);

      const res1 = buildUiExtensionIndex(inputArray);
      expect(isOk(res1)).toBe(true);
      expect(inputArray).toHaveLength(1);
      expect(moduleItem.uiExtensions).toHaveLength(1);
      expect(extensionItem.slot).toBe('settings.module');

      const res2 = buildUiExtensionIndex(frozenInput);
      expect(isOk(res2)).toBe(true);
    });

    it('strips extraneous properties from output, returning only slot, contributions, moduleId, component', () => {
      const input = [
        {
          moduleId: 'ru.krona.settings',
          extraModuleProp: 'discard-me',
          uiExtensions: [
            {
              slot: 'settings.module',
              component: 'SettingsComp',
              extraSlotProp: 'discard-me-too',
              nestedPayload: { secret: 123 },
            },
          ],
        },
      ];

      const result = buildUiExtensionIndex(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const rootKeys = Object.keys(result.value);
        expect(rootKeys).toEqual(['slots']);

        const slotEntry = result.value.slots[0] as unknown as Record<string, unknown>;
        expect(Object.keys(slotEntry).sort()).toEqual(['contributions', 'slot']);

        const contribution = result.value.slots[0]?.contributions[0] as unknown as Record<string, unknown>;
        expect(Object.keys(contribution).sort()).toEqual(['component', 'moduleId']);
        expect('extraSlotProp' in contribution).toBe(false);
        expect('nestedPayload' in contribution).toBe(false);
      }
    });

    it('handles Object.create(null) objects cleanly (prototype-safe)', () => {
      const ext = Object.create(null);
      ext.slot = 'settings.module';
      ext.component = 'BareComponent';

      const mod = Object.create(null);
      mod.moduleId = 'ru.krona.bare';
      mod.uiExtensions = [ext];

      const result = buildUiExtensionIndex([mod]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.slots[0]?.slot).toBe('settings.module');
        expect(result.value.slots[0]?.contributions[0]).toEqual({
          moduleId: 'ru.krona.bare',
          component: 'BareComponent',
        });
      }
    });

    it('is not affected by prototype pollution on Object.prototype', () => {
      const pollutedMod = Object.assign(Object.create({ pollutedProp: 'hazard' }), {
        moduleId: 'ru.krona.safe',
        uiExtensions: [
          Object.assign(Object.create({ pollutedChild: 'bad' }), {
            slot: 'settings.module',
            component: 'SafeComp',
          }),
        ],
      });

      const result = buildUiExtensionIndex([pollutedMod]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const contribution = result.value.slots[0]?.contributions[0] as unknown as Record<string, unknown>;
        expect('pollutedProp' in contribution).toBe(false);
        expect('pollutedChild' in contribution).toBe(false);
      }
    });
  });

  describe('Requirement 8: Returns the first error encountered', () => {
    it('returns invalid_type before inspecting elements when input is not an array', () => {
      const result = buildUiExtensionIndex('not-an-array');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'modules',
          reason: 'invalid_type',
        });
      }
    });

    it('returns earlier element error when later elements also have errors', () => {
      const result = buildUiExtensionIndex([
        { moduleId: 'INVALID_ID_FIRST', uiExtensions: [] },
        { moduleId: 'ru.krona.valid', uiExtensions: [{ slot: 'invalid-slot', component: 'Comp' }] },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('returns invalid_slot before checking component when slot is invalid', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [
            {
              slot: 'invalid-slot-syntax',
              component: 'invalid component with spaces',
            },
          ],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'slot',
          reason: 'invalid_slot',
        });
      }
    });

    it('returns earlier extension error when multiple extensions have errors', () => {
      const result = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.settings',
          uiExtensions: [
            { slot: 'invalid.slot.one..bad', component: 'Comp1' },
            { slot: 'settings.module', component: 'Comp with spaces' },
          ],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'slot',
          reason: 'invalid_slot',
        });
      }
    });
  });

  describe('Requirement: MODULE_ID_RE consolidation (FND-API-17)', () => {
    it('does not declare its own MODULE_ID_RE and imports it from module-permissions.js', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const file = path.resolve(__dirname, '../src/ui-extensions.ts');
      const content = fs.readFileSync(file, 'utf-8');
      expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
      expect(content).not.toMatch(/(?:const|let|var)\s+MODULE_ID_RE\s*=/);
    });
  });
});

