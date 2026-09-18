import { describe, it, expect } from 'vitest';
import {
  buildModuleInstallSummary,
  isOk,
  isErr,
  ValidationError,
  type BuildModuleInstallSummaryInput,
  type DeclaredEntityFields,
  type ModuleInstallSummary,
  type Result,
} from '../src/index';

function assertSuccess(
  res: Result<ModuleInstallSummary, ValidationError>,
): ModuleInstallSummary {
  expect(isOk(res)).toBe(true);
  if (!res.ok) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(res.error.details ?? res.error)}`);
  }
  return res.value;
}

function assertError(
  res: Result<ModuleInstallSummary, ValidationError>,
  expectedField?: string,
): ValidationError {
  expect(isErr(res)).toBe(true);
  if (res.ok) {
    throw new Error(`Expected Err, got Ok: ${JSON.stringify(res.value)}`);
  }
  expect(res.error).toBeInstanceOf(ValidationError);
  if (expectedField !== undefined) {
    expect(res.error.details?.field).toBe(expectedField);
  }
  return res.error;
}

describe('FND-CORE-70: buildModuleInstallSummary', () => {
  describe('1. Surface and immutability guarantees (Rule 5)', () => {
    it('exports buildModuleInstallSummary as a function', () => {
      expect(typeof buildModuleInstallSummary).toBe('function');
    });

    it('freezes the returned summary object and nested fields array and plans', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact'],
        existingEntities: [],
        declaredFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'email', fieldType: 'text', isRequired: true }],
          },
        ],
        existingFields: [],
      };

      const res = buildModuleInstallSummary(input);
      const summary = assertSuccess(res);

      expect(Object.isFrozen(summary)).toBe(true);
      expect(Object.isFrozen(summary.entities)).toBe(true);
      expect(Object.isFrozen(summary.fields)).toBe(true);

      for (const fieldPlan of summary.fields) {
        expect(Object.isFrozen(fieldPlan)).toBe(true);
        expect(Object.isFrozen(fieldPlan.create)).toBe(true);
        expect(Object.isFrozen(fieldPlan.keep)).toBe(true);
        expect(Object.isFrozen(fieldPlan.conflicts)).toBe(true);
      }

      expect(() => {
        // @ts-expect-error mutating frozen object
        (summary as { installable: boolean }).installable = false;
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array
        (summary.fields as unknown[]).push({});
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array in child plan
        (summary.fields[0].create as string[]).push('phone');
      }).toThrow();
    });
  });

  describe('2. Input validation and error delegation (Rules 1, 2)', () => {
    it('rejects null, undefined, primitive, and array inputs with ValidationError', () => {
      // @ts-expect-error invalid input
      assertError(buildModuleInstallSummary(null), 'input');
      // @ts-expect-error invalid input
      assertError(buildModuleInstallSummary(undefined), 'input');
      // @ts-expect-error invalid input
      assertError(buildModuleInstallSummary('invalid'), 'input');
      // @ts-expect-error invalid input
      assertError(buildModuleInstallSummary(42), 'input');
      // @ts-expect-error invalid input
      assertError(buildModuleInstallSummary([]), 'input');
    });

    it('delegates moduleId validation to buildModuleEntityPlan', () => {
      // @ts-expect-error invalid moduleId
      const errNull = assertError(
        buildModuleInstallSummary({
          moduleId: null,
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        }),
      );
      expect(errNull.details?.field).toBe('moduleId');

      const errEmpty = assertError(
        buildModuleInstallSummary({
          moduleId: '',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        }),
      );
      expect(errEmpty.details?.field).toBe('moduleId');

      const errSpaces = assertError(
        buildModuleInstallSummary({
          moduleId: 'staff module',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        }),
      );
      expect(errSpaces.details?.field).toBe('moduleId');
    });

    it('delegates declaredEntities validation to buildModuleEntityPlan', () => {
      // @ts-expect-error invalid declaredEntities
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: [123],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        }),
      );
      expect(err.details?.field).toBe('declared');
    });

    it('delegates existingEntities validation to buildModuleEntityPlan', () => {
      // @ts-expect-error invalid existingEntities
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [{ qualified: 123 }],
          declaredFields: [],
          existingFields: [],
        }),
      );
      expect(err.details?.field).toBe('existing');
    });

    it('rejects non-array declaredFields with ValidationError(field = declaredFields)', () => {
      // @ts-expect-error non-array declaredFields
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: 'invalid',
          existingFields: [],
        }),
        'declaredFields',
      );
      expect(err.details?.field).toBe('declaredFields');
    });

    it('rejects non-array existingFields with ValidationError(field = existingFields)', () => {
      // @ts-expect-error non-array existingFields
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [],
          existingFields: 'invalid',
        }),
        'existingFields',
      );
      expect(err.details?.field).toBe('existingFields');
    });

    it('delegates field-level validation errors from buildModuleFieldPlan with exact field and reason', () => {
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [
            {
              entityType: 'crm.Contact',
              // @ts-expect-error invalid field definition
              fields: [{ key: '', fieldType: 'text', isRequired: true }],
            },
          ],
          existingFields: [],
        }),
      );
      expect(err.details?.field).toBe('key');
      expect(err.details?.reason).toBe('empty');
    });

    it('delegates fieldType validation error from buildModuleFieldPlan', () => {
      const err = assertError(
        buildModuleInstallSummary({
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [
            {
              entityType: 'crm.Contact',
              // @ts-expect-error invalid fieldType
              fields: [{ key: 'status', fieldType: 'unsupported_type', isRequired: true }],
            },
          ],
          existingFields: [],
        }),
      );
      expect(err.details?.field).toBe('fieldType');
    });
  });

  describe('3. Fields for undeclared entities (Rule 3)', () => {
    it('fails with ValidationError(field = declaredFields) when declaredFields contains entity not in declaredEntities', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact'],
        existingEntities: [],
        declaredFields: [
          {
            entityType: 'billing.Invoice',
            fields: [{ key: 'number', fieldType: 'text', isRequired: true }],
          },
        ],
        existingFields: [],
      };

      const err = assertError(buildModuleInstallSummary(input), 'declaredFields');
      expect(err.details?.field).toBe('declaredFields');
    });

    it('fails when one declared field set matches but another is undeclared', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact', 'crm.Deal'],
        existingEntities: [],
        declaredFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'email', fieldType: 'text', isRequired: true }],
          },
          {
            entityType: 'crm.Account',
            fields: [{ key: 'name', fieldType: 'text', isRequired: true }],
          },
        ],
        existingFields: [],
      };

      const err = assertError(buildModuleInstallSummary(input), 'declaredFields');
      expect(err.details?.field).toBe('declaredFields');
    });
  });

  describe('4. Declared entity without fields entry (Rule 4)', () => {
    it('succeeds when a declared entity has no entry in declaredFields and treats it as empty fields', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'staff',
        declaredEntities: ['staff.Department'],
        existingEntities: [],
        declaredFields: [],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.moduleId).toBe('staff');
      expect(summary.installable).toBe(true);
      expect(summary.fields).toHaveLength(1);
      expect(summary.fields[0].entityType).toBe('staff.Department');
      expect(summary.fields[0].create).toEqual([]);
      expect(summary.fields[0].keep).toEqual([]);
      expect(summary.fields[0].conflicts).toEqual([]);
      expect(summary.fields[0].installable).toBe(true);
    });

    it('handles multiple declared entities where some have fields and some do not', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'staff',
        declaredEntities: ['staff.Department', 'staff.Employee'],
        existingEntities: [],
        declaredFields: [
          {
            entityType: 'staff.Employee',
            fields: [{ key: 'badge_id', fieldType: 'text', isRequired: true }],
          },
        ],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.installable).toBe(true);
      expect(summary.fields).toHaveLength(2);

      const deptPlan = summary.fields.find((f) => f.entityType === 'staff.Department');
      expect(deptPlan).toBeDefined();
      expect(deptPlan?.create).toEqual([]);
      expect(deptPlan?.installable).toBe(true);

      const empPlan = summary.fields.find((f) => f.entityType === 'staff.Employee');
      expect(empPlan).toBeDefined();
      expect(empPlan?.create).toEqual(['badge_id']);
      expect(empPlan?.installable).toBe(true);
    });
  });

  describe('5. Entity and Field calculation composition and field routing', () => {
    it('correctly maps existing fields to corresponding declared entities', () => {
      const existingFields: DeclaredEntityFields[] = [
        {
          entityType: 'crm.Contact',
          fields: [{ key: 'legacy_id', fieldType: 'integer', isRequired: false }],
        },
        {
          entityType: 'other.Ignored',
          fields: [{ key: 'foo', fieldType: 'text', isRequired: true }],
        },
      ];

      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact'],
        existingEntities: [{ qualified: 'crm.Contact', ownerModuleId: 'crm' }],
        declaredFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'legacy_id', fieldType: 'integer', isRequired: false }],
          },
        ],
        existingFields,
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.installable).toBe(true);
      expect(summary.entities.keep).toEqual(['crm.Contact']);
      expect(summary.fields).toHaveLength(1);
      expect(summary.fields[0].keep).toEqual(['legacy_id']);
      expect(summary.fields[0].create).toEqual([]);
      expect(summary.fields[0].conflicts).toEqual([]);
    });

    it('returns empty fields array when declaredEntities is empty', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'empty_mod',
        declaredEntities: [],
        existingEntities: [],
        declaredFields: [],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.installable).toBe(true);
      expect(summary.entities.create).toEqual([]);
      expect(summary.entities.keep).toEqual([]);
      expect(summary.fields).toEqual([]);
    });
  });

  describe('6. Ordering of fields: strictly ascending by entityType', () => {
    it('sorts field plans in ascending order by entityType regardless of input declaration order', () => {
      const declaredEntities = ['zebra.Z', 'alpha.A', 'gamma.G', 'beta.B'];
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'zoo',
        declaredEntities,
        existingEntities: [],
        declaredFields: [
          { entityType: 'gamma.G', fields: [{ key: 'g1', fieldType: 'text', isRequired: false }] },
          { entityType: 'zebra.Z', fields: [{ key: 'z1', fieldType: 'text', isRequired: false }] },
          { entityType: 'alpha.A', fields: [{ key: 'a1', fieldType: 'text', isRequired: false }] },
          { entityType: 'beta.B', fields: [{ key: 'b1', fieldType: 'text', isRequired: false }] },
        ],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.fields).toHaveLength(4);

      const actualOrder = summary.fields.map((f) => f.entityType);
      const expectedOrder = ['alpha.A', 'beta.B', 'gamma.G', 'zebra.Z'];
      expect(actualOrder).toEqual(expectedOrder);

      for (let i = 0; i < summary.fields.length - 1; i++) {
        expect(summary.fields[i].entityType < summary.fields[i + 1].entityType).toBe(true);
      }
    });

    it('produces exactly one plan per distinct declared entity when duplicate entity declarations exist', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact', 'crm.Account', 'crm.Contact'],
        existingEntities: [],
        declaredFields: [
          { entityType: 'crm.Account', fields: [{ key: 'name', fieldType: 'text', isRequired: true }] },
          { entityType: 'crm.Contact', fields: [{ key: 'email', fieldType: 'text', isRequired: true }] },
        ],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.entities.conflicts.length).toBeGreaterThan(0);
      expect(summary.installable).toBe(false);

      expect(summary.fields).toHaveLength(2);
      expect(summary.fields[0].entityType).toBe('crm.Account');
      expect(summary.fields[1].entityType).toBe('crm.Contact');
    });
  });

  describe('7. Installability rules and conflict aggregation', () => {
    it('is installable when both entities and all fields have zero conflicts', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'billing',
        declaredEntities: ['billing.Invoice', 'billing.Payment'],
        existingEntities: [],
        declaredFields: [
          { entityType: 'billing.Invoice', fields: [{ key: 'amount', fieldType: 'money', isRequired: true }] },
          { entityType: 'billing.Payment', fields: [{ key: 'ref', fieldType: 'text', isRequired: false }] },
        ],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.entities.installable).toBe(true);
      expect(summary.fields.every((f) => f.installable)).toBe(true);
      expect(summary.installable).toBe(true);
    });

    it('is not installable when entities have conflicts even if fields are conflict-free', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['billing.ForeignEntity'],
        existingEntities: [],
        declaredFields: [
          { entityType: 'billing.ForeignEntity', fields: [{ key: 'code', fieldType: 'text', isRequired: false }] },
        ],
        existingFields: [],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.entities.installable).toBe(false);
      expect(summary.fields[0].installable).toBe(true);
      expect(summary.installable).toBe(false);
    });

    it('is not installable when any field plan has conflicts even if entities are conflict-free', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact'],
        existingEntities: [{ qualified: 'crm.Contact', ownerModuleId: 'crm' }],
        declaredFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'salary', fieldType: 'money', isRequired: true }],
          },
        ],
        existingFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'salary', fieldType: 'text', isRequired: true }],
          },
        ],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.entities.installable).toBe(true);
      expect(summary.fields[0].conflicts).toEqual([
        { key: 'salary', kind: 'type_mismatch' },
      ]);
      expect(summary.fields[0].installable).toBe(false);
      expect(summary.installable).toBe(false);
    });

    it('is not installable when only one of multiple entities has field conflicts', () => {
      const input: BuildModuleInstallSummaryInput = {
        moduleId: 'crm',
        declaredEntities: ['crm.Contact', 'crm.Lead'],
        existingEntities: [{ qualified: 'crm.Lead', ownerModuleId: 'crm' }],
        declaredFields: [
          {
            entityType: 'crm.Contact',
            fields: [{ key: 'phone', fieldType: 'text', isRequired: false }],
          },
          {
            entityType: 'crm.Lead',
            fields: [{ key: 'source', fieldType: 'text', isRequired: true }],
          },
        ],
        existingFields: [
          {
            entityType: 'crm.Lead',
            fields: [{ key: 'source', fieldType: 'text', isRequired: false }],
          },
        ],
      };

      const summary = assertSuccess(buildModuleInstallSummary(input));
      expect(summary.entities.installable).toBe(true);

      const contactPlan = summary.fields.find((f) => f.entityType === 'crm.Contact')!;
      const leadPlan = summary.fields.find((f) => f.entityType === 'crm.Lead')!;

      expect(contactPlan.installable).toBe(true);
      expect(leadPlan.installable).toBe(false);
      expect(summary.installable).toBe(false);
    });
  });

  describe('8. Mutation test cases (Acceptance criteria 1)', () => {
    describe('Mutation 1: installable истинно, когда у полей есть столкновения', () => {
      it('fails if installable is true when field type_mismatch conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'inventory',
          declaredEntities: ['inventory.Item'],
          existingEntities: [{ qualified: 'inventory.Item', ownerModuleId: 'inventory' }],
          declaredFields: [
            {
              entityType: 'inventory.Item',
              fields: [{ key: 'quantity', fieldType: 'integer', isRequired: true }],
            },
          ],
          existingFields: [
            {
              entityType: 'inventory.Item',
              fields: [{ key: 'quantity', fieldType: 'text', isRequired: true }],
            },
          ],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.fields[0].conflicts.length).toBeGreaterThan(0);
        expect(summary.installable).toBe(false);
      });

      it('fails if installable is true when field required_mismatch conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'inventory',
          declaredEntities: ['inventory.Item'],
          existingEntities: [{ qualified: 'inventory.Item', ownerModuleId: 'inventory' }],
          declaredFields: [
            {
              entityType: 'inventory.Item',
              fields: [{ key: 'sku', fieldType: 'text', isRequired: true }],
            },
          ],
          existingFields: [
            {
              entityType: 'inventory.Item',
              fields: [{ key: 'sku', fieldType: 'text', isRequired: false }],
            },
          ],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.fields[0].conflicts.length).toBeGreaterThan(0);
        expect(summary.installable).toBe(false);
      });

      it('fails if installable is true when duplicate_declaration field conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'inventory',
          declaredEntities: ['inventory.Item'],
          existingEntities: [],
          declaredFields: [
            {
              entityType: 'inventory.Item',
              fields: [
                { key: 'tag', fieldType: 'text', isRequired: false },
                { key: 'tag', fieldType: 'text', isRequired: false },
              ],
            },
          ],
          existingFields: [],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.fields[0].conflicts.length).toBeGreaterThan(0);
        expect(summary.installable).toBe(false);
      });
    });

    describe('Mutation 2: installable истинно, когда есть столкновения у сущностей', () => {
      it('fails if installable is true when entity foreign_prefix conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'crm',
          declaredEntities: ['foreign.Entity'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.entities.conflicts.some((c) => c.kind === 'foreign_prefix')).toBe(true);
        expect(summary.installable).toBe(false);
      });

      it('fails if installable is true when entity owned_by_other_module conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'crm',
          declaredEntities: ['crm.Shared'],
          existingEntities: [{ qualified: 'crm.Shared', ownerModuleId: 'other_mod' }],
          declaredFields: [],
          existingFields: [],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.entities.conflicts.some((c) => c.kind === 'owned_by_other_module')).toBe(true);
        expect(summary.installable).toBe(false);
      });

      it('fails if installable is true when entity duplicate_declaration conflict exists', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'crm',
          declaredEntities: ['crm.Deal', 'crm.Deal'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        expect(summary.entities.conflicts.some((c) => c.kind === 'duplicate_declaration')).toBe(true);
        expect(summary.installable).toBe(false);
      });
    });

    describe('Mutation 3: порядок планов полей не по возрастанию', () => {
      it('fails if fields array is not strictly sorted by ascending entityType', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'multi',
          declaredEntities: ['multi.Zulu', 'multi.Bravo', 'multi.Alfa', 'multi.Charlie'],
          existingEntities: [],
          declaredFields: [],
          existingFields: [],
        };

        const summary = assertSuccess(buildModuleInstallSummary(input));
        const entityTypes = summary.fields.map((f) => f.entityType);

        expect(entityTypes).toEqual(['multi.Alfa', 'multi.Bravo', 'multi.Charlie', 'multi.Zulu']);
        for (let i = 0; i < entityTypes.length - 1; i++) {
          expect(entityTypes[i] < entityTypes[i + 1]).toBe(true);
        }
      });
    });

    describe('Mutation 4: поля для необъявленной сущности принимаются', () => {
      it('fails if fields for undeclared entity are accepted instead of returning error', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'crm',
          declaredEntities: ['crm.Contact'],
          existingEntities: [],
          declaredFields: [
            {
              entityType: 'crm.UnknownEntity',
              fields: [{ key: 'title', fieldType: 'text', isRequired: false }],
            },
          ],
          existingFields: [],
        };

        const res = buildModuleInstallSummary(input);
        expect(isErr(res)).toBe(true);
        if (res.ok) {
          throw new Error('Mutation survived: fields for undeclared entity were accepted');
        }
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details?.field).toBe('declaredFields');
      });
    });

    describe('Mutation 5: отсутствие набора полей считается ошибкой', () => {
      it('fails if absence of fields entry for declared entity returns an error', () => {
        const input: BuildModuleInstallSummaryInput = {
          moduleId: 'crm',
          declaredEntities: ['crm.Contact', 'crm.Account'],
          existingEntities: [],
          declaredFields: [
            {
              entityType: 'crm.Contact',
              fields: [{ key: 'name', fieldType: 'text', isRequired: true }],
            },
          ],
          existingFields: [],
        };

        const res = buildModuleInstallSummary(input);
        expect(isOk(res)).toBe(true);
        if (!res.ok) {
          throw new Error('Mutation survived: missing fields entry was treated as error');
        }
        const summary = res.value;
        const accountPlan = summary.fields.find((f) => f.entityType === 'crm.Account');
        expect(accountPlan).toBeDefined();
        expect(accountPlan?.create).toEqual([]);
        expect(accountPlan?.keep).toEqual([]);
        expect(accountPlan?.conflicts).toEqual([]);
        expect(accountPlan?.installable).toBe(true);
      });
    });
  });
});
