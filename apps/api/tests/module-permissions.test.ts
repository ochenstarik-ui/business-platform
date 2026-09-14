import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModulePermissionRegistry,
  type ModulePermissionRegistry,
} from '../src/module-permissions.js';

describe('buildModulePermissionRegistry unit tests (FND-API-3)', () => {
  describe('Surface and Result contract (Requirements 1, 7, 9)', () => {
    it('is exported as a function', () => {
      expect(typeof buildModulePermissionRegistry).toBe('function');
    });

    it('returns an Ok Result with empty permissions for empty array input []', () => {
      const result = buildModulePermissionRegistry([]);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModulePermissionRegistry>({
          permissions: [],
        });
      }
    });

    it('returns an Ok Result for a valid module with permissions', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.employee.read', 'staff.employee.write'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions).toHaveLength(2);
        expect(result.value.permissions[0]).toEqual({
          permission: 'staff.employee.read',
          moduleId: 'ru.krona.staff',
        });
        expect(result.value.permissions[1]).toEqual({
          permission: 'staff.employee.write',
          moduleId: 'ru.krona.staff',
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      expect(() => buildModulePermissionRegistry(undefined)).not.toThrow();
      expect(() => buildModulePermissionRegistry(null)).not.toThrow();
      expect(() => buildModulePermissionRegistry(123)).not.toThrow();
      expect(() => buildModulePermissionRegistry('string')).not.toThrow();
      expect(() => buildModulePermissionRegistry({})).not.toThrow();
      expect(() => buildModulePermissionRegistry(Symbol('test'))).not.toThrow();
      expect(() => buildModulePermissionRegistry(() => {})).not.toThrow();
      expect(() => buildModulePermissionRegistry([null, undefined, 42, ''])).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => buildModulePermissionRegistry(cyclic)).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields', () => {
      const secret = 'SUPER_SECRET_RAW_TOKEN_XYZ';
      const result = buildModulePermissionRegistry([
        {
          moduleId: secret,
          permissions: ['staff.read'],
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

    it('does not reflect raw invalid permission string in error details or message', () => {
      const secretPerm = 'TOP_SECRET_PASSWORD_ADMIN';
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: [secretPerm],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secretPerm);
        expect(result.error.message).not.toContain(secretPerm);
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
        const result = buildModulePermissionRegistry(input);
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

    it('returns ok({ permissions: [] }) for empty array []', () => {
      const result = buildModulePermissionRegistry([]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions).toEqual([]);
      }
    });
  });

  describe('Requirement 2: Element structure and moduleId validation', () => {
    const validModuleIds = [
      'ru.krona.staff',
      'ru.krona.billing',
      'ru.krona.crm.leads',
      'ru.krona.help.desk',
      'ru.krona.core.v1.auth',
      'ru.krona.mod123',
    ];

    it.each(validModuleIds)('accepts valid reverse-DNS moduleId: %s', (moduleId) => {
      const shortPart = moduleId.split('.').pop()!;
      const result = buildModulePermissionRegistry([
        { moduleId, permissions: [`${shortPart}.read`] },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions).toHaveLength(1);
        expect(result.value.permissions[0]?.moduleId).toBe(moduleId);
      }
    });

    const invalidElementOrModuleIdCases = [
      { desc: 'null element', item: null },
      { desc: 'undefined element', item: undefined },
      { desc: 'primitive string element', item: 'ru.krona.staff' },
      { desc: 'primitive number element', item: 123 },
      { desc: 'array element', item: [] },
      { desc: 'boolean element', item: true },
      { desc: 'missing moduleId property', item: { permissions: [] } },
      { desc: 'null moduleId', item: { moduleId: null, permissions: [] } },
      { desc: 'undefined moduleId', item: { moduleId: undefined, permissions: [] } },
      { desc: 'number moduleId', item: { moduleId: 123, permissions: [] } },
      { desc: 'boolean moduleId', item: { moduleId: true, permissions: [] } },
      { desc: 'empty string moduleId', item: { moduleId: '', permissions: [] } },
      { desc: 'whitespace-only moduleId', item: { moduleId: '   ', permissions: [] } },
      { desc: 'fewer than 3 segments (1 segment)', item: { moduleId: 'staff', permissions: [] } },
      { desc: 'fewer than 3 segments (2 segments)', item: { moduleId: 'ru.krona', permissions: [] } },
      { desc: 'wrong root namespace (com)', item: { moduleId: 'com.krona.staff', permissions: [] } },
      { desc: 'wrong root namespace (org)', item: { moduleId: 'org.krona.staff', permissions: [] } },
      { desc: 'wrong vendor segment (ru.other)', item: { moduleId: 'ru.other.staff', permissions: [] } },
      { desc: 'uppercase letters in segment', item: { moduleId: 'ru.krona.Staff', permissions: [] } },
      { desc: 'uppercase root', item: { moduleId: 'RU.KRONA.staff', permissions: [] } },
      { desc: 'mixed case root', item: { moduleId: 'ru.Krona.staff', permissions: [] } },
      { desc: 'empty segment at end', item: { moduleId: 'ru.krona.', permissions: [] } },
      { desc: 'empty segment in middle', item: { moduleId: 'ru..krona.staff', permissions: [] } },
      { desc: 'empty segment between krona and module', item: { moduleId: 'ru.krona..staff', permissions: [] } },
      { desc: 'leading dot', item: { moduleId: '.ru.krona.staff', permissions: [] } },
      { desc: 'hyphen in segment', item: { moduleId: 'ru.krona.staff-hr', permissions: [] } },
      { desc: 'underscore in segment', item: { moduleId: 'ru.krona.staff_hr', permissions: [] } },
      { desc: 'slash in segment', item: { moduleId: 'ru.krona.staff/hr', permissions: [] } },
      { desc: 'space in segment', item: { moduleId: 'ru.krona.staff hr', permissions: [] } },
    ];

    it.each(invalidElementOrModuleIdCases)(
      'returns err(field: "moduleId", reason: "invalid_id") for $desc',
      ({ item }) => {
        const result = buildModulePermissionRegistry([item]);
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

    const invalidPermissionsTypeCases = [
      { desc: 'missing permissions field', item: { moduleId: 'ru.krona.staff' } },
      { desc: 'null permissions field', item: { moduleId: 'ru.krona.staff', permissions: null } },
      { desc: 'undefined permissions field', item: { moduleId: 'ru.krona.staff', permissions: undefined } },
      { desc: 'string permissions field', item: { moduleId: 'ru.krona.staff', permissions: 'staff.read' } },
      { desc: 'number permissions field', item: { moduleId: 'ru.krona.staff', permissions: 123 } },
      { desc: 'boolean permissions field', item: { moduleId: 'ru.krona.staff', permissions: true } },
      { desc: 'object permissions field', item: { moduleId: 'ru.krona.staff', permissions: {} } },
    ];

    it.each(invalidPermissionsTypeCases)(
      'returns err(field: "permissions", reason: "invalid_type") for $desc',
      ({ item }) => {
        const result = buildModulePermissionRegistry([item]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'permissions',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('allows empty permissions array [] for a module (module without permissions)', () => {
      const result = buildModulePermissionRegistry([
        { moduleId: 'ru.krona.staff', permissions: [] },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions).toEqual([]);
      }
    });
  });

  describe('Requirement 3: Permission string format', () => {
    const invalidPermissions = [
      { desc: 'non-string number element in permissions', perm: 123 },
      { desc: 'non-string null element in permissions', perm: null },
      { desc: 'non-string object element in permissions', perm: {} },
      { desc: 'non-string boolean element in permissions', perm: true },
      { desc: 'empty string permission', perm: '' },
      { desc: 'whitespace-only permission', perm: '   ' },
      { desc: 'single segment permission (needs >=2 segments)', perm: 'staff' },
      { desc: 'leading dot', perm: '.staff.read' },
      { desc: 'trailing dot', perm: 'staff.read.' },
      { desc: 'consecutive dots', perm: 'staff..read' },
      { desc: 'uppercase letters in first segment', perm: 'Staff.read' },
      { desc: 'uppercase letters in second segment', perm: 'staff.Read' },
      { desc: 'all uppercase permission', perm: 'STAFF.READ' },
      { desc: 'hyphen in segment', perm: 'staff.employee-read' },
      { desc: 'space in segment', perm: 'staff.employee read' },
      { desc: 'slash in segment', perm: 'staff.employee/read' },
      { desc: 'special characters', perm: 'staff.employee@read' },
      { desc: 'leading underscore in first segment', perm: '_staff.read' },
      { desc: 'trailing underscore in first segment', perm: 'staff_.read' },
      { desc: 'underscore inside first segment', perm: 'sta_ff.read' },
    ];

    it.each(invalidPermissions)(
      'returns err(field: "permissions", reason: "invalid_permission") for $desc',
      ({ perm }) => {
        const result = buildModulePermissionRegistry([
          { moduleId: 'ru.krona.staff', permissions: [perm as unknown as string] },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'permissions',
            reason: 'invalid_permission',
          });
        }
      },
    );

    const validPermissions = [
      'staff.read',
      'staff.employee.read',
      'staff.employee_details.write_all',
      'staff.v1.sub_item.view',
      'staff.123.read_456',
      'staff._private.action',
    ];

    it.each(validPermissions)('accepts valid permission format: %s', (perm) => {
      const result = buildModulePermissionRegistry([
        { moduleId: 'ru.krona.staff', permissions: [perm] },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions[0]?.permission).toBe(perm);
      }
    });
  });

  describe('Requirement 4: Namespace invariant', () => {
    it('rejects permission when first segment does not match short module id: ru.krona.staff declaring core.admin.all', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['core.admin.all'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'permissions',
          reason: 'permission_out_of_namespace',
        });
      }
    });

    it('rejects permission when first segment does not match short module id: ru.krona.staff declaring billing.invoice.write', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['billing.invoice.write'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'permissions',
          reason: 'permission_out_of_namespace',
        });
      }
    });

    it('correctly extracts short module id from deeply nested reverse-DNS: ru.krona.help.desk -> desk', () => {
      const validResult = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.help.desk',
          permissions: ['desk.tickets.read'],
        },
      ]);
      expect(isOk(validResult)).toBe(true);
      if (validResult.ok) {
        expect(validResult.value.permissions[0]?.permission).toBe('desk.tickets.read');
      }

      const invalidResult = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.help.desk',
          permissions: ['help.tickets.read'],
        },
      ]);
      expect(isErr(invalidResult)).toBe(true);
      if (!invalidResult.ok) {
        expect(invalidResult.error.details).toMatchObject({
          field: 'permissions',
          reason: 'permission_out_of_namespace',
        });
      }
    });

    it('rejects full reverse-DNS as permission prefix: ru.krona.staff declaring ru.krona.staff.read', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['ru.krona.staff.read'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'permissions',
          reason: 'permission_out_of_namespace',
        });
      }
    });
  });

  describe('Requirement 5: Duplicate permission detection', () => {
    it('rejects duplicate permission within the same module', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read', 'staff.write', 'staff.read'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details?.reason).toBe('duplicate_permission');
      }
    });

    it('rejects colliding short names across different modules with duplicate_short_name (FND-API-11)', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.audit.view'],
        },
        {
          moduleId: 'ru.krona.other.staff',
          permissions: ['staff.audit.view'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });
  });

  describe('Requirement 6: Duplicate moduleId detection', () => {
    it('rejects duplicate moduleId in input list', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.write'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'duplicate_module_id',
        });
      }
    });
  });

  describe('Requirement 7: Sorting, determinism, freezing, and immutability', () => {
    it('sorts permissions ascending by permission name using </>, independent of locale', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.write', 'staff.admin', 'staff.read'],
        },
        {
          moduleId: 'ru.krona.billing',
          permissions: ['billing.pay', 'billing.audit', 'billing.charge'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const perms = result.value.permissions.map((p) => p.permission);
        expect(perms).toEqual([
          'billing.audit',
          'billing.charge',
          'billing.pay',
          'staff.admin',
          'staff.read',
          'staff.write',
        ]);
        expect(result.value.permissions[0]).toEqual({
          permission: 'billing.audit',
          moduleId: 'ru.krona.billing',
        });
      }
    });

    it('sorting is deterministic across repeated runs', () => {
      const input = [
        {
          moduleId: 'ru.krona.zebra',
          permissions: ['zebra.run', 'zebra.eat'],
        },
        {
          moduleId: 'ru.krona.alpha',
          permissions: ['alpha.write', 'alpha.read'],
        },
      ];

      const res1 = buildModulePermissionRegistry(input);
      const res2 = buildModulePermissionRegistry(input);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (res1.ok && res2.ok) {
        expect(res1.value.permissions).toEqual(res2.value.permissions);
        expect(res1.value.permissions.map((p) => p.permission)).toEqual([
          'alpha.read',
          'alpha.write',
          'zebra.eat',
          'zebra.run',
        ]);
      }
    });

    it('freezes the returned object, the permissions array, and each element', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.permissions)).toBe(true);
        expect(Object.isFrozen(result.value.permissions[0])).toBe(true);
      }
    });

    it('does not mutate the input array or its objects', () => {
      const originalPerms = ['staff.write', 'staff.read'];
      const moduleItem = {
        moduleId: 'ru.krona.staff',
        permissions: originalPerms,
      };
      const input = [moduleItem];

      const result = buildModulePermissionRegistry(input);
      expect(isOk(result)).toBe(true);
      expect(input).toHaveLength(1);
      expect(input[0]).toBe(moduleItem);
      expect(originalPerms).toEqual(['staff.write', 'staff.read']);
    });
  });

  describe('Requirement 8: Prototype pollution safety and extra fields', () => {
    it('rejects objects that inherit moduleId from prototype without own property', () => {
      const proto = {
        moduleId: 'ru.krona.staff',
        permissions: ['staff.read'],
      };
      const inherited = Object.create(proto);
      const result = buildModulePermissionRegistry([inherited]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects objects that inherit permissions from prototype without own property', () => {
      const proto = {
        permissions: ['staff.read'],
      };
      const inherited = Object.create(proto);
      inherited.moduleId = 'ru.krona.staff';

      const result = buildModulePermissionRegistry([inherited]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'permissions',
          reason: 'invalid_type',
        });
      }
    });

    it('discards extra fields from module declarations and outputs clean RegisteredPermission objects', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
          extraField: 'should_be_ignored',
          nested: { a: 1 },
          dangerousPayload: '<script>alert(1)</script>',
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const item = result.value.permissions[0] as unknown as Record<string, unknown>;
        expect(item).toEqual({
          permission: 'staff.read',
          moduleId: 'ru.krona.staff',
        });
        expect(Object.keys(item).sort()).toEqual(['moduleId', 'permission']);
        expect('extraField' in item).toBe(false);
        expect('nested' in item).toBe(false);
      }
    });
  });

  describe('Requirement 9: Return first error in order of inspection', () => {
    it('returns invalid_id when first module has invalid id, even if subsequent module has other errors', () => {
      const result = buildModulePermissionRegistry([
        { moduleId: 'invalid-id', permissions: [] },
        { moduleId: 'ru.krona.staff', permissions: ['core.wrong.namespace'] },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('returns invalid_permission for bad permission in first module, before duplicate module id in second', () => {
      const result = buildModulePermissionRegistry([
        { moduleId: 'ru.krona.staff', permissions: ['staff.INVALID'] },
        { moduleId: 'ru.krona.staff', permissions: ['staff.valid'] },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'permissions',
          reason: 'invalid_permission',
        });
      }
    });
  });

  describe('FND-API-11: Permission namespace short name collisions (duplicate_short_name)', () => {
    it('rejects modules with different moduleId and identical shortName when permissions collide (duplicate_short_name instead of duplicate_permission)', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read', 'staff.export'],
        },
        {
          moduleId: 'ru.krona.acme.staff',
          permissions: ['staff.read', 'staff.export'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('rejects modules with different moduleId and identical shortName when permissions do not collide', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
        {
          moduleId: 'ru.krona.other.staff',
          permissions: ['staff.write'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('rejects modules with different moduleId and identical shortName when permissions are empty', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: [],
        },
        {
          moduleId: 'ru.krona.other.staff',
          permissions: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('rejects modules with identical shortName regardless of registration order (reverse order)', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.other.staff',
          permissions: ['staff.write'],
        },
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('rejects deeply nested moduleId with identical shortName', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.billing',
          permissions: ['billing.pay'],
        },
        {
          moduleId: 'ru.krona.deep.nested.sub.billing',
          permissions: ['billing.charge'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('does not reflect raw input identifiers or short names in error details or message', () => {
      const sensitiveModuleId = 'ru.krona.secretvendor.staff';
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
        {
          moduleId: sensitiveModuleId,
          permissions: ['staff.view'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
        const detailsStr = JSON.stringify(result.error.details);
        expect(detailsStr).not.toContain(sensitiveModuleId);
        expect(detailsStr).not.toContain('secretvendor');
        expect(detailsStr).not.toContain('staff');
        expect(result.error.message).not.toContain(sensitiveModuleId);
        expect(result.error.message).not.toContain('secretvendor');
        expect(result.error.message).not.toContain('staff');
      }
    });

    it('performs shortName collision check before parsing module permissions', () => {
      // Second module has duplicate shortName AND invalid permission format
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
        {
          moduleId: 'ru.krona.other.staff',
          permissions: ['INVALID_PERMISSION_FORMAT'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('allows modules with different short names to register successfully without regression', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read', 'staff.write'],
        },
        {
          moduleId: 'ru.krona.billing',
          permissions: ['billing.charge', 'billing.invoice'],
        },
        {
          moduleId: 'ru.krona.help.desk',
          permissions: ['desk.tickets.read'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissions).toHaveLength(5);
        const permNames = result.value.permissions.map((p) => p.permission);
        expect(permNames).toEqual([
          'billing.charge',
          'billing.invoice',
          'desk.tickets.read',
          'staff.read',
          'staff.write',
        ]);
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.permissions)).toBe(true);
      }
    });

    it('still rejects exact duplicate moduleId with duplicate_module_id before duplicate_short_name', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read'],
        },
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.write'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'duplicate_module_id',
        });
      }
    });

    it('still rejects permissions out of module namespace with permission_out_of_namespace', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['other.read'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'permissions',
          reason: 'permission_out_of_namespace',
        });
      }
    });

    it('still rejects exact duplicate permission within the same module with duplicate_permission', () => {
      const result = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.read', 'staff.read'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          reason: 'duplicate_permission',
        });
      }
    });
  });
});
