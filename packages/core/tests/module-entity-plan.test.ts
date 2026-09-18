import { describe, it, expect } from 'vitest';
import {
  buildModuleEntityPlan,
  isOk,
  isErr,
  ValidationError,
  type BuildModuleEntityPlanInput,
  type ExistingEntityType,
  type ModuleEntityPlan,
  type Result,
} from '../src/index';

function assertSuccess(
  res: Result<ModuleEntityPlan, ValidationError>,
): ModuleEntityPlan {
  expect(isOk(res)).toBe(true);
  if (!res.ok) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(res.error.details ?? res.error)}`);
  }
  return res.value;
}

function assertError(
  res: Result<ModuleEntityPlan, ValidationError>,
  expectedDetails: { field: string; reason: string },
): void {
  expect(isErr(res)).toBe(true);
  if (res.ok) {
    throw new Error(`Expected Err, got Ok: ${JSON.stringify(res.value)}`);
  }
  expect(res.error).toBeInstanceOf(ValidationError);
  expect(res.error.details).toEqual(expectedDetails);
}

describe('FND-CORE-68: buildModuleEntityPlan', () => {
  describe('1. Surface and immutability guarantees', () => {
    it('exports buildModuleEntityPlan as a function', () => {
      expect(typeof buildModuleEntityPlan).toBe('function');
    });

    it('freezes the plan result and all nested arrays and conflict objects', () => {
      const input: BuildModuleEntityPlanInput = {
        moduleId: 'staff',
        declared: ['staff.Shift', 'staff.Shift', 'crm.Contact'],
        existing: [{ qualified: 'staff.Leave', ownerModuleId: 'staff' }],
      };

      const res = buildModuleEntityPlan(input);
      const plan = assertSuccess(res);

      expect(Object.isFrozen(plan)).toBe(true);
      expect(Object.isFrozen(plan.create)).toBe(true);
      expect(Object.isFrozen(plan.keep)).toBe(true);
      expect(Object.isFrozen(plan.conflicts)).toBe(true);
      for (const conflict of plan.conflicts) {
        expect(Object.isFrozen(conflict)).toBe(true);
      }

      expect(() => {
        // @ts-expect-error mutating frozen array
        (plan.create as string[]).push('staff.Extra');
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array
        (plan.keep as string[]).push('staff.Extra');
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array
        (plan.conflicts as unknown[]).push({ qualified: 'x.Y', kind: 'foreign_prefix' });
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen object
        (plan as { installable: boolean }).installable = true;
      }).toThrow();
    });
  });

  describe('2. Input validation and error detail safety (Rule 6)', () => {
    it('rejects non-object, null, or undefined input', () => {
      // @ts-expect-error testing invalid input
      assertError(buildModuleEntityPlan(null), { field: 'input', reason: 'invalid_type' });
      // @ts-expect-error testing invalid input
      assertError(buildModuleEntityPlan(undefined), { field: 'input', reason: 'invalid_type' });
      // @ts-expect-error testing invalid input
      assertError(buildModuleEntityPlan('staff'), { field: 'input', reason: 'invalid_type' });
      // @ts-expect-error testing invalid input
      assertError(buildModuleEntityPlan(123), { field: 'input', reason: 'invalid_type' });
      // @ts-expect-error testing invalid input
      assertError(buildModuleEntityPlan([]), { field: 'input', reason: 'invalid_type' });
    });

    it('rejects invalid moduleId (non-string, empty, whitespace-only, invalid format)', () => {
      // @ts-expect-error testing invalid moduleId
      assertError(buildModuleEntityPlan({ moduleId: null, declared: [], existing: [] }), {
        field: 'moduleId',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid moduleId
      assertError(buildModuleEntityPlan({ moduleId: 42, declared: [], existing: [] }), {
        field: 'moduleId',
        reason: 'invalid_type',
      });
      assertError(buildModuleEntityPlan({ moduleId: '', declared: [], existing: [] }), {
        field: 'moduleId',
        reason: 'empty',
      });
      assertError(buildModuleEntityPlan({ moduleId: '   ', declared: [], existing: [] }), {
        field: 'moduleId',
        reason: 'empty',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff module', declared: [], existing: [] }), {
        field: 'moduleId',
        reason: 'invalid_format',
      });
    });

    it('rejects invalid declared (non-array, non-string elements, empty strings)', () => {
      // @ts-expect-error testing invalid declared
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: 'staff.Shift', existing: [] }), {
        field: 'declared',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid declared
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: null, existing: [] }), {
        field: 'declared',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid declared
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [123], existing: [] }), {
        field: 'declared',
        reason: 'invalid_type',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [''], existing: [] }), {
        field: 'declared',
        reason: 'empty',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['   '], existing: [] }), {
        field: 'declared',
        reason: 'empty',
      });
    });

    it('rejects declared entity names with missing dots or multiple dots', () => {
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staffShift'], existing: [] }), {
        field: 'declared',
        reason: 'missing_dot',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.Shift.Extra'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['.Shift'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
    });

    it('rejects declared entity names with lowercase letters immediately after dot', () => {
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.shift'], existing: [] }), {
        field: 'declared',
        reason: 'lowercase_after_dot',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.employeeRecord'], existing: [] }), {
        field: 'declared',
        reason: 'lowercase_after_dot',
      });
    });

    it('rejects declared entity names with invalid characters after dot', () => {
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.Shift_Record'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.Shift-Record'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.123Shift'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: ['staff.Shift!'], existing: [] }), {
        field: 'declared',
        reason: 'invalid_format',
      });
    });

    it('does not leak declared entity names or values into ValidationError details (Rule 6)', () => {
      const res = buildModuleEntityPlan({
        moduleId: 'staff',
        declared: ['staff.invalid_Entity_secret_name'],
        existing: [],
      });
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details).toEqual({
          field: 'declared',
          reason: 'lowercase_after_dot',
        });
        expect(JSON.stringify(res.error.details)).not.toContain('secret_name');
      }
    });

    it('rejects invalid existing array or invalid records within existing', () => {
      // @ts-expect-error testing invalid existing
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: null }), {
        field: 'existing',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid existing
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: 'invalid' }), {
        field: 'existing',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid existing
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: [null] }), {
        field: 'existing',
        reason: 'invalid_type',
      });
      // @ts-expect-error testing invalid existing
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: [{ qualified: 'staff.Shift' }] }), {
        field: 'existing',
        reason: 'invalid_type',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: [{ qualified: '', ownerModuleId: 'staff' }] }), {
        field: 'existing',
        reason: 'empty',
      });
      assertError(buildModuleEntityPlan({ moduleId: 'staff', declared: [], existing: [{ qualified: 'staff.Shift', ownerModuleId: '' }] }), {
        field: 'existing',
        reason: 'empty',
      });
    });
  });

  describe('3. Clean installations and upgrades (Rules 1, 5, happy paths)', () => {
    it('returns an empty installable plan when declared and existing are empty', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'inventory',
          declared: [],
          existing: [],
        }),
      );

      expect(plan).toEqual<ModuleEntityPlan>({
        moduleId: 'inventory',
        create: [],
        keep: [],
        conflicts: [],
        installable: true,
      });
    });

    it('puts new declared entities into create when not existing', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Employee'],
          existing: [],
        }),
      );

      expect(plan).toEqual<ModuleEntityPlan>({
        moduleId: 'staff',
        create: ['staff.Employee', 'staff.Shift'],
        keep: [],
        conflicts: [],
        installable: true,
      });
    });

    it('puts declared entities into keep when already existing and owned by same module (reinstall)', () => {
      const existing: readonly ExistingEntityType[] = [
        { qualified: 'staff.Shift', ownerModuleId: 'staff' },
        { qualified: 'staff.Employee', ownerModuleId: 'staff' },
      ];

      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Employee'],
          existing,
        }),
      );

      expect(plan).toEqual<ModuleEntityPlan>({
        moduleId: 'staff',
        create: [],
        keep: ['staff.Employee', 'staff.Shift'],
        conflicts: [],
        installable: true,
      });
    });

    it('handles mixed scenario: creates new entities and keeps existing entities owned by same module', () => {
      const existing: readonly ExistingEntityType[] = [
        { qualified: 'staff.Shift', ownerModuleId: 'staff' },
        { qualified: 'billing.Invoice', ownerModuleId: 'billing' }, // unrelated existing entity
      ];

      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Break', 'staff.Shift'],
          existing,
        }),
      );

      expect(plan).toEqual<ModuleEntityPlan>({
        moduleId: 'staff',
        create: ['staff.Break'],
        keep: ['staff.Shift'],
        conflicts: [],
        installable: true,
      });
    });

    it('ignores unrelated existing entities not declared in module manifest', () => {
      const existing: readonly ExistingEntityType[] = [
        { qualified: 'staff.OldEntity', ownerModuleId: 'staff' },
        { qualified: 'crm.Customer', ownerModuleId: 'crm' },
      ];

      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.NewEntity'],
          existing,
        }),
      );

      expect(plan.create).toEqual(['staff.NewEntity']);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });
  });

  describe('4. Conflict detection and classification (Rules 2, 3, 4)', () => {
    it('detects foreign_prefix conflict when prefix does not match moduleId (Rule 2)', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['crm.Contact'],
          existing: [],
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'crm.Contact', kind: 'foreign_prefix' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('detects duplicate_declaration conflict and keeps only one copy in create (Rule 3)', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Shift'],
          existing: [],
        }),
      );

      expect(plan.create).toEqual(['staff.Shift']);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'staff.Shift', kind: 'duplicate_declaration' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('handles triplicate declaration by listing entity once in create and once in duplicate conflicts', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Shift', 'staff.Shift'],
          existing: [],
        }),
      );

      expect(plan.create).toEqual(['staff.Shift']);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'staff.Shift', kind: 'duplicate_declaration' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('detects duplicate declaration for an existing entity owned by the same module', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Shift'],
          existing: [{ qualified: 'staff.Shift', ownerModuleId: 'staff' }],
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual(['staff.Shift']);
      expect(plan.conflicts).toEqual([
        { qualified: 'staff.Shift', kind: 'duplicate_declaration' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('detects owned_by_other_module conflict when existing entity has different owner (Rule 4)', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift'],
          existing: [{ qualified: 'staff.Shift', ownerModuleId: 'crm' }],
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'staff.Shift', kind: 'owned_by_other_module' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('handles duplicate declaration combined with owned_by_other_module conflict', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Shift', 'staff.Shift'],
          existing: [{ qualified: 'staff.Shift', ownerModuleId: 'other' }],
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'staff.Shift', kind: 'duplicate_declaration' },
        { qualified: 'staff.Shift', kind: 'owned_by_other_module' },
      ]);
      expect(plan.installable).toBe(false);
    });

    it('handles duplicate declaration of a foreign prefix entity without creating it', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['billing.Invoice', 'billing.Invoice'],
          existing: [],
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([
        { qualified: 'billing.Invoice', kind: 'duplicate_declaration' },
        { qualified: 'billing.Invoice', kind: 'foreign_prefix' },
      ]);
      expect(plan.installable).toBe(false);
    });
  });

  describe('5. Sorting and lexicographical ordering guarantees', () => {
    it('sorts create array strictly in ascending codepoint order', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Zulu', 'staff.Alpha', 'staff.Bravo', 'staff.Charlie', 'staff.Apple'],
          existing: [],
        }),
      );

      expect(plan.create).toEqual([
        'staff.Alpha',
        'staff.Apple',
        'staff.Bravo',
        'staff.Charlie',
        'staff.Zulu',
      ]);
    });

    it('sorts keep array strictly in ascending codepoint order', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['staff.Zulu', 'staff.Alpha', 'staff.Bravo'],
          existing: [
            { qualified: 'staff.Zulu', ownerModuleId: 'staff' },
            { qualified: 'staff.Alpha', ownerModuleId: 'staff' },
            { qualified: 'staff.Bravo', ownerModuleId: 'staff' },
          ],
        }),
      );

      expect(plan.keep).toEqual(['staff.Alpha', 'staff.Bravo', 'staff.Zulu']);
    });

    it('sorts conflicts array strictly by qualified in ascending codepoint order', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: ['crm.Contact', 'analytics.Report', 'billing.Invoice'],
          existing: [],
        }),
      );

      expect(plan.conflicts.map((c) => c.qualified)).toEqual([
        'analytics.Report',
        'billing.Invoice',
        'crm.Contact',
      ]);
    });

    it('orders multiple conflicts of different kinds correctly across entities', () => {
      const plan = assertSuccess(
        buildModuleEntityPlan({
          moduleId: 'staff',
          declared: [
            'staff.Zulu',
            'staff.Zulu',
            'staff.Alpha',
            'billing.Invoice',
          ],
          existing: [{ qualified: 'staff.Alpha', ownerModuleId: 'crm' }],
        }),
      );

      expect(plan.conflicts).toEqual([
        { qualified: 'billing.Invoice', kind: 'foreign_prefix' },
        { qualified: 'staff.Alpha', kind: 'owned_by_other_module' },
        { qualified: 'staff.Zulu', kind: 'duplicate_declaration' },
      ]);
      expect(plan.create).toEqual(['staff.Zulu']);
      expect(plan.installable).toBe(false);
    });
  });

  describe('6. Acceptance criteria: explicit mutation defenses', () => {
    describe('Mutation 1: чужая приставка в имени считается годной (foreign prefix considered valid)', () => {
      it('fails if foreign prefix is placed into create or keep, or not marked as conflict', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['finance.Invoice'],
            existing: [],
          }),
        );

        // Guard against mutation: foreign prefix MUST be in conflicts with kind foreign_prefix
        expect(plan.conflicts).toContainEqual({
          qualified: 'finance.Invoice',
          kind: 'foreign_prefix',
        });
        // Guard against mutation: foreign prefix MUST NOT be in create
        expect(plan.create).not.toContain('finance.Invoice');
        expect(plan.create).toHaveLength(0);
        // Guard against mutation: foreign prefix MUST NOT be in keep
        expect(plan.keep).not.toContain('finance.Invoice');
        expect(plan.keep).toHaveLength(0);
        // Guard against mutation: installable MUST be false
        expect(plan.installable).toBe(false);
      });
    });

    describe('Mutation 2: повторное объявление попадает в create дважды (duplicate enters create twice)', () => {
      it('fails if duplicate declaration appears in create more than once', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift', 'staff.Shift'],
            existing: [],
          }),
        );

        // Guard against mutation: must appear exactly once in create
        expect(plan.create).toEqual(['staff.Shift']);
        expect(plan.create.filter((name) => name === 'staff.Shift')).toHaveLength(1);
        expect(plan.create).toHaveLength(1);

        // Guard against mutation: duplicate must be recorded as conflict
        expect(plan.conflicts).toContainEqual({
          qualified: 'staff.Shift',
          kind: 'duplicate_declaration',
        });
        expect(plan.installable).toBe(false);
      });

      it('fails if triplicate declaration appears in create more than once', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift', 'staff.Shift', 'staff.Shift'],
            existing: [],
          }),
        );

        expect(plan.create).toEqual(['staff.Shift']);
        expect(plan.create.filter((name) => name === 'staff.Shift')).toHaveLength(1);
      });
    });

    describe('Mutation 3: сущность чужого владельца уходит в keep (foreign owner entity enters keep)', () => {
      it('fails if existing entity owned by another module enters keep instead of conflicts', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift'],
            existing: [{ qualified: 'staff.Shift', ownerModuleId: 'billing' }],
          }),
        );

        // Guard against mutation: MUST NOT enter keep
        expect(plan.keep).not.toContain('staff.Shift');
        expect(plan.keep).toHaveLength(0);
        // Guard against mutation: MUST NOT enter create
        expect(plan.create).not.toContain('staff.Shift');
        expect(plan.create).toHaveLength(0);
        // Guard against mutation: MUST be in conflicts with kind owned_by_other_module
        expect(plan.conflicts).toContainEqual({
          qualified: 'staff.Shift',
          kind: 'owned_by_other_module',
        });
        expect(plan.installable).toBe(false);
      });
    });

    describe('Mutation 4: installable истинно при непустых столкновениях (installable true with conflicts)', () => {
      it('fails if installable is true when foreign_prefix conflict exists', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['other.Entity'],
            existing: [],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is true when duplicate_declaration conflict exists', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift', 'staff.Shift'],
            existing: [],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is true when owned_by_other_module conflict exists', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift'],
            existing: [{ qualified: 'staff.Shift', ownerModuleId: 'other' }],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is false when conflicts is empty', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Shift'],
            existing: [{ qualified: 'staff.Shift', ownerModuleId: 'staff' }],
          }),
        );
        expect(plan.conflicts).toHaveLength(0);
        expect(plan.installable).toBe(true);
      });
    });

    describe('Mutation 5: порядок списков не по возрастанию (order of lists not ascending)', () => {
      it('fails if create is not sorted in ascending order (e.g. reverse or unsorted)', () => {
        const inputList = ['staff.Zeta', 'staff.Alpha', 'staff.Mu', 'staff.Beta'];
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: inputList,
            existing: [],
          }),
        );

        const expected = [...plan.create].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(plan.create).toEqual(expected);
        expect(plan.create).toEqual(['staff.Alpha', 'staff.Beta', 'staff.Mu', 'staff.Zeta']);

        for (let i = 0; i < plan.create.length - 1; i++) {
          expect(plan.create[i] < plan.create[i + 1]).toBe(true);
        }
      });

      it('fails if keep is not sorted in ascending order', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['staff.Zeta', 'staff.Alpha', 'staff.Mu', 'staff.Beta'],
            existing: [
              { qualified: 'staff.Zeta', ownerModuleId: 'staff' },
              { qualified: 'staff.Alpha', ownerModuleId: 'staff' },
              { qualified: 'staff.Mu', ownerModuleId: 'staff' },
              { qualified: 'staff.Beta', ownerModuleId: 'staff' },
            ],
          }),
        );

        const expected = [...plan.keep].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(plan.keep).toEqual(expected);
        expect(plan.keep).toEqual(['staff.Alpha', 'staff.Beta', 'staff.Mu', 'staff.Zeta']);

        for (let i = 0; i < plan.keep.length - 1; i++) {
          expect(plan.keep[i] < plan.keep[i + 1]).toBe(true);
        }
      });

      it('fails if conflicts is not sorted by qualified in ascending order', () => {
        const plan = assertSuccess(
          buildModuleEntityPlan({
            moduleId: 'staff',
            declared: ['zeta.Entity', 'alpha.Entity', 'mu.Entity', 'beta.Entity'],
            existing: [],
          }),
        );

        const qualifieds = plan.conflicts.map((c) => c.qualified);
        const expected = [...qualifieds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(qualifieds).toEqual(expected);
        expect(qualifieds).toEqual([
          'alpha.Entity',
          'beta.Entity',
          'mu.Entity',
          'zeta.Entity',
        ]);

        for (let i = 0; i < qualifieds.length - 1; i++) {
          expect(qualifieds[i] < qualifieds[i + 1]).toBe(true);
        }
      });
    });
  });
});
