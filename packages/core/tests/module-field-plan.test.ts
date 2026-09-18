import { describe, it, expect } from 'vitest';
import {
  buildModuleFieldPlan,
  isOk,
  isErr,
  ValidationError,
  type BuildModuleFieldPlanInput,
  type DeclaredField,
  type FieldConflictKind,
  type ModuleFieldPlan,
  type Result,
} from '../src/index';

function assertSuccess(
  res: Result<ModuleFieldPlan, ValidationError>,
): ModuleFieldPlan {
  expect(isOk(res)).toBe(true);
  if (!res.ok) {
    throw new Error(`Expected Ok, got Err: ${JSON.stringify(res.error.details ?? res.error)}`);
  }
  return res.value;
}

function assertError(
  res: Result<ModuleFieldPlan, ValidationError>,
): ValidationError {
  expect(isErr(res)).toBe(true);
  if (res.ok) {
    throw new Error(`Expected Err, got Ok: ${JSON.stringify(res.value)}`);
  }
  expect(res.error).toBeInstanceOf(ValidationError);
  return res.error;
}

describe('FND-CORE-69: buildModuleFieldPlan', () => {
  describe('1. Surface and immutability guarantees (Rule 8)', () => {
    it('exports buildModuleFieldPlan as a function', () => {
      expect(typeof buildModuleFieldPlan).toBe('function');
    });

    it('constrains FieldConflictKind to exactly three literal values', () => {
      const kinds: FieldConflictKind[] = [
        'type_mismatch',
        'required_mismatch',
        'duplicate_declaration',
      ];
      expect(kinds).toHaveLength(3);
    });

    it('freezes the plan result and all nested arrays and conflict objects', () => {
      const input: BuildModuleFieldPlanInput = {
        entityType: 'staff.Employee',
        declared: [
          { key: 'first_name', fieldType: 'text', isRequired: true },
          { key: 'first_name', fieldType: 'text', isRequired: true },
          { key: 'salary', fieldType: 'money', isRequired: false },
        ],
        existing: [
          { key: 'salary', fieldType: 'integer', isRequired: false },
          { key: 'department', fieldType: 'text', isRequired: false },
        ],
      };

      const res = buildModuleFieldPlan(input);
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
        (plan.create as string[]).push('bonus');
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array
        (plan.keep as string[]).push('bonus');
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen array
        (plan.conflicts as unknown[]).push({ key: 'bonus', kind: 'type_mismatch' });
      }).toThrow();

      expect(() => {
        // @ts-expect-error mutating frozen object
        (plan as { installable: boolean }).installable = true;
      }).toThrow();
    });
  });

  describe('2. Input validation and error safety (Rules 1, 2)', () => {
    it('rejects non-object, null, or undefined input with ValidationError', () => {
      // @ts-expect-error testing invalid input
      assertError(buildModuleFieldPlan(null));
      // @ts-expect-error testing invalid input
      assertError(buildModuleFieldPlan(undefined));
      // @ts-expect-error testing invalid input
      assertError(buildModuleFieldPlan('staff.Employee'));
      // @ts-expect-error testing invalid input
      assertError(buildModuleFieldPlan(123));
      // @ts-expect-error testing invalid input
      assertError(buildModuleFieldPlan([]));
    });

    it('rejects invalid entityType (non-string, empty, whitespace, missing dot, lowercase entity)', () => {
      // @ts-expect-error testing invalid entityType
      assertError(buildModuleFieldPlan({ entityType: null, declared: [], existing: [] }));
      // @ts-expect-error testing invalid entityType
      assertError(buildModuleFieldPlan({ entityType: 42, declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: '', declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: '   ', declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: 'staffEmployee', declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: 'staff.employee', declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: '.Employee', declared: [], existing: [] }));
      assertError(buildModuleFieldPlan({ entityType: 'staff.', declared: [], existing: [] }));
    });

    it('rejects non-array declared or existing', () => {
      // @ts-expect-error testing invalid declared
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: null, existing: [] }));
      // @ts-expect-error testing invalid declared
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: 'not-array', existing: [] }));
      // @ts-expect-error testing invalid existing
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: [], existing: null }));
      // @ts-expect-error testing invalid existing
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: [], existing: 123 }));
    });

    it('rejects non-object elements inside declared or existing', () => {
      // @ts-expect-error testing invalid declared element
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: [null], existing: [] }));
      // @ts-expect-error testing invalid declared element
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: ['key'], existing: [] }));
      // @ts-expect-error testing invalid existing element
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: [], existing: [undefined] }));
      // @ts-expect-error testing invalid existing element
      assertError(buildModuleFieldPlan({ entityType: 'staff.Employee', declared: [], existing: [123] }));
    });

    it('rejects invalid field key formats in declared and existing (Rule 2)', () => {
      const invalidKeys = [
        '',
        '   ',
        'Title',
        'titleCase',
        'first-name',
        'first.name',
        'first name',
        '1field',
        '_field',
        'field$',
        'field@name',
        'field!',
      ];

      for (const key of invalidKeys) {
        assertError(
          buildModuleFieldPlan({
            entityType: 'staff.Employee',
            declared: [{ key, fieldType: 'text', isRequired: true }],
            existing: [],
          }),
        );

        assertError(
          buildModuleFieldPlan({
            entityType: 'staff.Employee',
            declared: [],
            existing: [{ key, fieldType: 'text', isRequired: true }],
          }),
        );
      }
    });

    it('accepts valid field keys conforming to ^[a-z][a-z0-9_]*$ (Rule 2)', () => {
      const validKeys = [
        'a',
        'title',
        'first_name',
        'salary_rub',
        'field1',
        'step_2_data',
        'very_long_valid_field_name_123',
      ];

      for (const key of validKeys) {
        const res = buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared: [{ key, fieldType: 'text', isRequired: true }],
          existing: [],
        });
        const plan = assertSuccess(res);
        expect(plan.create).toEqual([key]);
      }
    });

    it('rejects invalid or unsupported field types (Rule 1)', () => {
      const invalidTypes = [
        '',
        '   ',
        'string',
        'number',
        'int',
        'float',
        'double',
        'decimal',
        'timestamp',
        'array',
        'object',
        'uuid',
        'binary',
        'custom',
        'TEXT',
        'JSON',
      ];

      for (const fieldType of invalidTypes) {
        assertError(
          buildModuleFieldPlan({
            entityType: 'staff.Employee',
            declared: [{ key: 'field', fieldType, isRequired: true }],
            existing: [],
          }),
        );

        assertError(
          buildModuleFieldPlan({
            entityType: 'staff.Employee',
            declared: [],
            existing: [{ key: 'field', fieldType, isRequired: true }],
          }),
        );
      }
    });

    it('accepts all 7 valid field types (Rule 1)', () => {
      const validTypes = ['text', 'integer', 'boolean', 'date', 'datetime', 'money', 'json'] as const;

      for (const fieldType of validTypes) {
        const res = buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared: [{ key: `field_${fieldType}`, fieldType, isRequired: true }],
          existing: [],
        });
        const plan = assertSuccess(res);
        expect(plan.create).toContain(`field_${fieldType}`);
      }
    });

    it('rejects non-boolean isRequired in declared and existing', () => {
      // @ts-expect-error testing invalid isRequired
      assertError(buildModuleFieldPlan({
        entityType: 'staff.Employee',
        declared: [{ key: 'f1', fieldType: 'text', isRequired: 'true' }],
        existing: [],
      }));

      // @ts-expect-error testing invalid isRequired
      assertError(buildModuleFieldPlan({
        entityType: 'staff.Employee',
        declared: [{ key: 'f1', fieldType: 'text', isRequired: 1 }],
        existing: [],
      }));

      // @ts-expect-error testing invalid isRequired
      assertError(buildModuleFieldPlan({
        entityType: 'staff.Employee',
        declared: [],
        existing: [{ key: 'f1', fieldType: 'text', isRequired: null }],
      }));
    });
  });

  describe('3. Clean installations and upgrades (Rules 6, 7)', () => {
    it('returns an empty installable plan when declared and existing are empty', () => {
      const res = buildModuleFieldPlan({
        entityType: 'staff.Employee',
        declared: [],
        existing: [],
      });
      const plan = assertSuccess(res);

      expect(plan.entityType).toBe('staff.Employee');
      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });

    it('places all new declared fields into create when not existing (Rule 7)', () => {
      const declared: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
        { key: 'age', fieldType: 'integer', isRequired: false },
        { key: 'is_active', fieldType: 'boolean', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared,
          existing: [],
        }),
      );

      expect(plan.create).toEqual(['age', 'first_name', 'is_active']);
      expect(plan.keep).toEqual([]);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });

    it('places identical declared fields into keep when already existing (Rule 6)', () => {
      const fields: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
        { key: 'salary', fieldType: 'money', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared: fields,
          existing: fields,
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual(['first_name', 'salary']);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });

    it('handles mixed scenario: new fields in create and identical fields in keep', () => {
      const declared: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
        { key: 'last_name', fieldType: 'text', isRequired: true },
        { key: 'metadata', fieldType: 'json', isRequired: false },
      ];

      const existing: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared,
          existing,
        }),
      );

      expect(plan.create).toEqual(['last_name', 'metadata']);
      expect(plan.keep).toEqual(['first_name']);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });

    it('ignores existing fields that are not declared by the module', () => {
      const declared: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
      ];

      const existing: DeclaredField[] = [
        { key: 'first_name', fieldType: 'text', isRequired: true },
        { key: 'legacy_field', fieldType: 'text', isRequired: false },
        { key: 'other_custom', fieldType: 'integer', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'staff.Employee',
          declared,
          existing,
        }),
      );

      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual(['first_name']);
      expect(plan.conflicts).toEqual([]);
      expect(plan.installable).toBe(true);
    });
  });

  describe('4. Conflict detection and classification (Rules 3, 4, 5)', () => {
    it('detects type_mismatch when existing field has different fieldType (Rule 4)', () => {
      const declared: DeclaredField[] = [
        { key: 'balance', fieldType: 'money', isRequired: true },
      ];
      const existing: DeclaredField[] = [
        { key: 'balance', fieldType: 'integer', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'billing.Account',
          declared,
          existing,
        }),
      );

      expect(plan.conflicts).toEqual([
        { key: 'balance', kind: 'type_mismatch' },
      ]);
      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.installable).toBe(false);
    });

    it('detects required_mismatch when existing field has different isRequired (Rule 5)', () => {
      const declared: DeclaredField[] = [
        { key: 'email', fieldType: 'text', isRequired: true },
      ];
      const existing: DeclaredField[] = [
        { key: 'email', fieldType: 'text', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'crm.Contact',
          declared,
          existing,
        }),
      );

      expect(plan.conflicts).toEqual([
        { key: 'email', kind: 'required_mismatch' },
      ]);
      expect(plan.create).toEqual([]);
      expect(plan.keep).toEqual([]);
      expect(plan.installable).toBe(false);
    });

    it('detects duplicate_declaration when a key is declared twice and adds it once to create (Rule 3)', () => {
      const declared: DeclaredField[] = [
        { key: 'notes', fieldType: 'text', isRequired: false },
        { key: 'notes', fieldType: 'text', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'crm.Note',
          declared,
          existing: [],
        }),
      );

      expect(plan.conflicts).toEqual([
        { key: 'notes', kind: 'duplicate_declaration' },
      ]);
      expect(plan.create).toEqual(['notes']);
      expect(plan.keep).toEqual([]);
      expect(plan.installable).toBe(false);
    });

    it('handles triplicate declaration by listing key once in create and once in duplicate conflicts', () => {
      const declared: DeclaredField[] = [
        { key: 'tags', fieldType: 'json', isRequired: false },
        { key: 'tags', fieldType: 'json', isRequired: false },
        { key: 'tags', fieldType: 'json', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'crm.Tag',
          declared,
          existing: [],
        }),
      );

      expect(plan.conflicts).toEqual([
        { key: 'tags', kind: 'duplicate_declaration' },
      ]);
      expect(plan.create).toEqual(['tags']);
      expect(plan.create.filter((k) => k === 'tags')).toHaveLength(1);
      expect(plan.installable).toBe(false);
    });

    it('detects duplicate declaration when key also matches existing field', () => {
      const declared: DeclaredField[] = [
        { key: 'title', fieldType: 'text', isRequired: true },
        { key: 'title', fieldType: 'text', isRequired: true },
      ];
      const existing: DeclaredField[] = [
        { key: 'title', fieldType: 'text', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'doc.Article',
          declared,
          existing,
        }),
      );

      expect(plan.conflicts).toContainEqual({
        key: 'title',
        kind: 'duplicate_declaration',
      });
      expect(plan.installable).toBe(false);
    });

    it('handles multiple conflicts of different kinds across different fields', () => {
      const declared: DeclaredField[] = [
        { key: 'dup_field', fieldType: 'text', isRequired: false },
        { key: 'dup_field', fieldType: 'text', isRequired: false },
        { key: 'type_diff', fieldType: 'money', isRequired: true },
        { key: 'req_diff', fieldType: 'text', isRequired: true },
        { key: 'clean_new', fieldType: 'integer', isRequired: false },
        { key: 'clean_keep', fieldType: 'boolean', isRequired: true },
      ];

      const existing: DeclaredField[] = [
        { key: 'type_diff', fieldType: 'text', isRequired: true },
        { key: 'req_diff', fieldType: 'text', isRequired: false },
        { key: 'clean_keep', fieldType: 'boolean', isRequired: true },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'store.Product',
          declared,
          existing,
        }),
      );

      expect(plan.create).toEqual(['clean_new', 'dup_field']);
      expect(plan.keep).toEqual(['clean_keep']);
      expect(plan.conflicts).toEqual([
        { key: 'dup_field', kind: 'duplicate_declaration' },
        { key: 'req_diff', kind: 'required_mismatch' },
        { key: 'type_diff', kind: 'type_mismatch' },
      ]);
      expect(plan.installable).toBe(false);
    });
  });

  describe('5. Sorting and lexicographical ordering guarantees', () => {
    it('sorts create array strictly in ascending codepoint order', () => {
      const declared: DeclaredField[] = [
        { key: 'zeta', fieldType: 'text', isRequired: false },
        { key: 'alpha', fieldType: 'text', isRequired: false },
        { key: 'mu', fieldType: 'text', isRequired: false },
        { key: 'beta', fieldType: 'text', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'test.Entity',
          declared,
          existing: [],
        }),
      );

      expect(plan.create).toEqual(['alpha', 'beta', 'mu', 'zeta']);
    });

    it('sorts keep array strictly in ascending codepoint order', () => {
      const fields: DeclaredField[] = [
        { key: 'zeta', fieldType: 'text', isRequired: false },
        { key: 'alpha', fieldType: 'text', isRequired: false },
        { key: 'mu', fieldType: 'text', isRequired: false },
        { key: 'beta', fieldType: 'text', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'test.Entity',
          declared: fields,
          existing: fields,
        }),
      );

      expect(plan.keep).toEqual(['alpha', 'beta', 'mu', 'zeta']);
    });

    it('sorts conflicts array strictly by key in ascending codepoint order', () => {
      const declared: DeclaredField[] = [
        { key: 'zeta', fieldType: 'text', isRequired: false },
        { key: 'zeta', fieldType: 'text', isRequired: false },
        { key: 'alpha', fieldType: 'integer', isRequired: false },
        { key: 'mu', fieldType: 'text', isRequired: true },
        { key: 'beta', fieldType: 'boolean', isRequired: false },
        { key: 'beta', fieldType: 'boolean', isRequired: false },
      ];

      const existing: DeclaredField[] = [
        { key: 'alpha', fieldType: 'text', isRequired: false },
        { key: 'mu', fieldType: 'text', isRequired: false },
      ];

      const plan = assertSuccess(
        buildModuleFieldPlan({
          entityType: 'test.Entity',
          declared,
          existing,
        }),
      );

      const conflictKeys = plan.conflicts.map((c) => c.key);
      expect(conflictKeys).toEqual(['alpha', 'beta', 'mu', 'zeta']);
    });
  });

  describe('6. Acceptance criteria: explicit mutation defenses', () => {
    describe('Mutation 1: другой вид значения уходит в keep (type mismatch goes to keep)', () => {
      it('fails if field with mismatched type is placed into keep instead of conflicts', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [{ key: 'balance', fieldType: 'money', isRequired: true }],
            existing: [{ key: 'balance', fieldType: 'integer', isRequired: true }],
          }),
        );

        // Guard against mutation: MUST NOT enter keep
        expect(plan.keep).not.toContain('balance');
        expect(plan.keep).toHaveLength(0);

        // Guard against mutation: MUST NOT enter create
        expect(plan.create).not.toContain('balance');
        expect(plan.create).toHaveLength(0);

        // Guard against mutation: MUST be in conflicts with type_mismatch
        expect(plan.conflicts).toContainEqual({
          key: 'balance',
          kind: 'type_mismatch',
        });
        expect(plan.installable).toBe(false);
      });
    });

    describe('Mutation 2: другая обязательность уходит в keep (required mismatch goes to keep)', () => {
      it('fails if field with mismatched isRequired is placed into keep instead of conflicts', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [{ key: 'desc', fieldType: 'text', isRequired: true }],
            existing: [{ key: 'desc', fieldType: 'text', isRequired: false }],
          }),
        );

        // Guard against mutation: MUST NOT enter keep
        expect(plan.keep).not.toContain('desc');
        expect(plan.keep).toHaveLength(0);

        // Guard against mutation: MUST NOT enter create
        expect(plan.create).not.toContain('desc');
        expect(plan.create).toHaveLength(0);

        // Guard against mutation: MUST be in conflicts with required_mismatch
        expect(plan.conflicts).toContainEqual({
          key: 'desc',
          kind: 'required_mismatch',
        });
        expect(plan.installable).toBe(false);
      });
    });

    describe('Mutation 3: повтор ключа не считается столкновением (duplicate declaration not conflict)', () => {
      it('fails if duplicate declaration is not marked as conflict', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [
              { key: 'code', fieldType: 'text', isRequired: false },
              { key: 'code', fieldType: 'text', isRequired: false },
            ],
            existing: [],
          }),
        );

        // Guard against mutation: MUST be recorded in conflicts
        expect(plan.conflicts).toContainEqual({
          key: 'code',
          kind: 'duplicate_declaration',
        });

        // Guard against mutation: MUST appear in create exactly once
        expect(plan.create).toEqual(['code']);
        expect(plan.create.filter((k) => k === 'code')).toHaveLength(1);

        // Guard against mutation: installable MUST be false
        expect(plan.installable).toBe(false);
      });
    });

    describe('Mutation 4: installable истинно при непустых столкновениях (installable true with conflicts)', () => {
      it('fails if installable is true when type_mismatch conflict exists', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [{ key: 'amount', fieldType: 'money', isRequired: true }],
            existing: [{ key: 'amount', fieldType: 'text', isRequired: true }],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is true when required_mismatch conflict exists', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [{ key: 'note', fieldType: 'text', isRequired: true }],
            existing: [{ key: 'note', fieldType: 'text', isRequired: false }],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is true when duplicate_declaration conflict exists', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [
              { key: 'tag', fieldType: 'text', isRequired: false },
              { key: 'tag', fieldType: 'text', isRequired: false },
            ],
            existing: [],
          }),
        );
        expect(plan.conflicts.length).toBeGreaterThan(0);
        expect(plan.installable).toBe(false);
      });

      it('fails if installable is false when conflicts is empty', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'fin.Account',
            declared: [{ key: 'valid_field', fieldType: 'text', isRequired: true }],
            existing: [],
          }),
        );
        expect(plan.conflicts).toHaveLength(0);
        expect(plan.installable).toBe(true);
      });
    });

    describe('Mutation 5: порядок списков не по возрастанию (order of lists not ascending)', () => {
      it('fails if create is not sorted in ascending codepoint order', () => {
        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'mod.Entity',
            declared: [
              { key: 'zeta', fieldType: 'text', isRequired: false },
              { key: 'alpha', fieldType: 'text', isRequired: false },
              { key: 'mu', fieldType: 'text', isRequired: false },
              { key: 'beta', fieldType: 'text', isRequired: false },
            ],
            existing: [],
          }),
        );

        const expected = [...plan.create].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(plan.create).toEqual(expected);
        expect(plan.create).toEqual(['alpha', 'beta', 'mu', 'zeta']);

        for (let i = 0; i < plan.create.length - 1; i++) {
          expect(plan.create[i] < plan.create[i + 1]).toBe(true);
        }
      });

      it('fails if keep is not sorted in ascending codepoint order', () => {
        const fields: DeclaredField[] = [
          { key: 'zeta', fieldType: 'text', isRequired: false },
          { key: 'alpha', fieldType: 'text', isRequired: false },
          { key: 'mu', fieldType: 'text', isRequired: false },
          { key: 'beta', fieldType: 'text', isRequired: false },
        ];

        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'mod.Entity',
            declared: fields,
            existing: fields,
          }),
        );

        const expected = [...plan.keep].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(plan.keep).toEqual(expected);
        expect(plan.keep).toEqual(['alpha', 'beta', 'mu', 'zeta']);

        for (let i = 0; i < plan.keep.length - 1; i++) {
          expect(plan.keep[i] < plan.keep[i + 1]).toBe(true);
        }
      });

      it('fails if conflicts is not sorted by key in ascending codepoint order', () => {
        const declared: DeclaredField[] = [
          { key: 'zeta', fieldType: 'text', isRequired: false },
          { key: 'zeta', fieldType: 'text', isRequired: false },
          { key: 'alpha', fieldType: 'text', isRequired: false },
          { key: 'alpha', fieldType: 'text', isRequired: false },
          { key: 'mu', fieldType: 'text', isRequired: false },
          { key: 'mu', fieldType: 'text', isRequired: false },
          { key: 'beta', fieldType: 'text', isRequired: false },
          { key: 'beta', fieldType: 'text', isRequired: false },
        ];

        const plan = assertSuccess(
          buildModuleFieldPlan({
            entityType: 'mod.Entity',
            declared,
            existing: [],
          }),
        );

        const keys = plan.conflicts.map((c) => c.key);
        const expected = [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
        expect(keys).toEqual(expected);
        expect(keys).toEqual(['alpha', 'beta', 'mu', 'zeta']);

        for (let i = 0; i < keys.length - 1; i++) {
          expect(keys[i] < keys[i + 1]).toBe(true);
        }
      });
    });

    describe('Mutation 6: восьмой вид значения принимается (8th field type accepted)', () => {
      it('fails if an 8th field type (e.g. string, number, timestamp, etc.) is accepted without error', () => {
        const eighthTypes = [
          'string',
          'number',
          'timestamp',
          'float',
          'decimal',
          'array',
          'object',
          'uuid',
        ];

        for (const badType of eighthTypes) {
          const resDeclared = buildModuleFieldPlan({
            entityType: 'mod.Entity',
            declared: [{ key: 'f', fieldType: badType, isRequired: true }],
            existing: [],
          });
          expect(isErr(resDeclared)).toBe(true);
          if (resDeclared.ok) {
            throw new Error(`Expected failure for 8th type "${badType}", but got success`);
          }
          expect(resDeclared.error).toBeInstanceOf(ValidationError);

          const resExisting = buildModuleFieldPlan({
            entityType: 'mod.Entity',
            declared: [],
            existing: [{ key: 'f', fieldType: badType, isRequired: true }],
          });
          expect(isErr(resExisting)).toBe(true);
          if (resExisting.ok) {
            throw new Error(`Expected failure for 8th type "${badType}", but got success`);
          }
          expect(resExisting.error).toBeInstanceOf(ValidationError);
        }
      });
    });
  });
});
