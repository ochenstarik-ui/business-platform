import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  resolveModuleRequest,
  type ModuleRequestInput,
  type ModuleDecision,
} from '../src/module-request.js';
import { type ModuleMountTable } from '../src/module-mount.js';
import { type ModulePermissionRegistry } from '../src/module-permissions.js';

describe('resolveModuleRequest unit tests (FND-API-4)', () => {
  const staffModule = Object.freeze({
    id: 'ru.krona.staff',
    apiPrefix: '/api/v1/staff',
    state: 'enabled',
  });

  const billingModule = Object.freeze({
    id: 'ru.krona.billing',
    apiPrefix: '/api/v1/billing',
    state: 'enabled',
  });

  const reportsDisabledModule = Object.freeze({
    id: 'ru.krona.reports',
    apiPrefix: '/api/v1/reports',
    state: 'disabled',
  });

  const validTable: ModuleMountTable = Object.freeze({
    modules: Object.freeze([staffModule, billingModule, reportsDisabledModule]),
  });

  const validRegistry: ModulePermissionRegistry = Object.freeze({
    permissions: Object.freeze([
      Object.freeze({
        permission: 'billing.invoices.read',
        moduleId: 'ru.krona.billing',
      }),
      Object.freeze({
        permission: 'billing.invoices.write',
        moduleId: 'ru.krona.billing',
      }),
      Object.freeze({
        permission: 'reports.export.view',
        moduleId: 'ru.krona.reports',
      }),
      Object.freeze({
        permission: 'staff.employee.read',
        moduleId: 'ru.krona.staff',
      }),
      Object.freeze({
        permission: 'staff.employee.write',
        moduleId: 'ru.krona.staff',
      }),
    ]),
  });

  const createValidInput = (
    overrides?: Partial<ModuleRequestInput>,
  ): ModuleRequestInput => ({
    pathname: '/api/v1/staff/profile',
    table: validTable,
    registry: validRegistry,
    grantedPermissions: ['staff.employee.read'],
    requiredPermissions: ['staff.employee.read'],
    ...overrides,
  });

  describe('Surface and Result contract (Requirements 1, 7)', () => {
    it('is exported as a function', () => {
      expect(typeof resolveModuleRequest).toBe('function');
    });

    it('returns an Ok Result for a valid dispatch request', () => {
      const input = createValidInput();
      const result = resolveModuleRequest(input);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.staff',
          rest: '/profile',
        });
      }
    });

    it('returns frozen decision objects (Object.isFrozen)', () => {
      const input = createValidInput();
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('never throws exceptions on arbitrary, null, primitive, or cyclic inputs', () => {
      expect(() => resolveModuleRequest(undefined)).not.toThrow();
      expect(() => resolveModuleRequest(null)).not.toThrow();
      expect(() => resolveModuleRequest(123)).not.toThrow();
      expect(() => resolveModuleRequest('string')).not.toThrow();
      expect(() => resolveModuleRequest(true)).not.toThrow();
      expect(() => resolveModuleRequest(Symbol('test'))).not.toThrow();
      expect(() => resolveModuleRequest(() => {})).not.toThrow();
      expect(() => resolveModuleRequest([])).not.toThrow();
      expect(() => resolveModuleRequest({})).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => resolveModuleRequest(cyclic)).not.toThrow();
    });

    it('returns ValidationError without reflecting raw inputs in error details', () => {
      const maliciousPayload = '<script>alert("xss")</script>';
      const badInput = {
        pathname: [maliciousPayload] as unknown as string,
        table: validTable,
        registry: validRegistry,
        grantedPermissions: [maliciousPayload],
      };

      const result = resolveModuleRequest(badInput);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(maliciousPayload);
      }
    });
  });

  describe('Requirement 1: Input structure validation', () => {
    const nonObjectInputs = [
      null,
      undefined,
      123,
      -1,
      0,
      true,
      false,
      'not an object',
      '',
      [],
      [createValidInput()],
      () => createValidInput(),
      Symbol('input'),
    ];

    it.each(nonObjectInputs)(
      'returns err(field: "input", reason: "invalid_type") for non-object input: %s',
      (invalidInput) => {
        const result = resolveModuleRequest(invalidInput);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      },
    );

    describe('table validation', () => {
      const invalidTables = [
        undefined,
        null,
        123,
        'table',
        true,
        {},
        { modules: null },
        { modules: 'not-array' },
        { modules: 123 },
        { modules: {} },
      ];

      it.each(invalidTables)(
        'returns err(field: "table", reason: "invalid_type") for table: %s',
        (invalidTable) => {
          const input = {
            pathname: '/api/v1/staff/profile',
            table: invalidTable,
            registry: validRegistry,
            grantedPermissions: [],
          };
          const result = resolveModuleRequest(input);
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toMatchObject({
              field: 'table',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('registry validation', () => {
      const invalidRegistries = [
        undefined,
        null,
        123,
        'registry',
        true,
        {},
        { permissions: null },
        { permissions: 'not-array' },
        { permissions: 123 },
        { permissions: {} },
      ];

      it.each(invalidRegistries)(
        'returns err(field: "registry", reason: "invalid_type") for registry: %s',
        (invalidReg) => {
          const input = {
            pathname: '/api/v1/staff/profile',
            table: validTable,
            registry: invalidReg,
            grantedPermissions: [],
          };
          const result = resolveModuleRequest(input);
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toMatchObject({
              field: 'registry',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('grantedPermissions validation', () => {
      const invalidGrantedPermissions = [
        undefined,
        null,
        123,
        'staff.employee.read',
        true,
        {},
        [123],
        [null],
        [undefined],
        ['staff.employee.read', 456],
        [{}],
      ];

      it.each(invalidGrantedPermissions)(
        'returns err(field: "grantedPermissions", reason: "invalid_type") for: %s',
        (invalidGranted) => {
          const input = {
            pathname: '/api/v1/staff/profile',
            table: validTable,
            registry: validRegistry,
            grantedPermissions: invalidGranted,
          };
          const result = resolveModuleRequest(input);
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toMatchObject({
              field: 'grantedPermissions',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('old requiredPermission field rejection (FND-API-24)', () => {
      it('rejects input containing old field requiredPermission with invalid_type error', () => {
        const input = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: ['staff.employee.read'],
          requiredPermission: 'staff.employee.read',
        };
        const result = resolveModuleRequest(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'requiredPermission',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects input containing both requiredPermissions and requiredPermission', () => {
        const input = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: ['staff.employee.read'],
          requiredPermissions: ['staff.employee.read'],
          requiredPermission: 'staff.employee.read',
        };
        const result = resolveModuleRequest(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'requiredPermission',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects input containing requiredPermissions undefined alongside requiredPermission without bypass', () => {
        const input = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: [],
          requiredPermissions: undefined,
          requiredPermission: 'staff.employee.read',
        };
        const result = resolveModuleRequest(input);
        expect(isErr(result)).toBe(true);
      });
    });

    describe('requiredPermissions validation (FND-API-24)', () => {
      const invalidRequiredPermissions = [
        'staff.employee.read', // string must be rejected
        '',                    // empty string must be rejected
        123,
        true,
        false,
        {},
        [123],
        [null],
        [undefined],
        ['staff.employee.read', 456],
        [{}],
        () => 'staff.employee.read',
        Symbol('perm'),
      ];

      it.each(invalidRequiredPermissions)(
        'returns err(field: "requiredPermissions", reason: "invalid_type") for non-string-array / string: %s',
        (invalidRequired) => {
          const input = {
            pathname: '/api/v1/staff/profile',
            table: validTable,
            registry: validRegistry,
            grantedPermissions: ['staff.employee.read'],
            requiredPermissions: invalidRequired,
          };
          const result = resolveModuleRequest(input);
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'requiredPermissions',
              reason: 'invalid_type',
            });
          }
        },
      );

      it('rejects input where requiredPermissions property is explicitly undefined', () => {
        const input = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: ['staff.employee.read'],
          requiredPermissions: undefined,
        };
        const result = resolveModuleRequest(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'requiredPermissions',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('Prototype pollution safety and own property checks', () => {
      it('rejects input that inherits table from prototype without own property', () => {
        const proto = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: [],
        };
        const inherited = Object.create(proto);
        inherited.pathname = '/api/v1/staff/profile';
        inherited.registry = validRegistry;
        inherited.grantedPermissions = [];

        const result = resolveModuleRequest(inherited);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'table',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects input that inherits registry from prototype without own property', () => {
        const proto = { registry: validRegistry };
        const inherited = Object.create(proto);
        inherited.pathname = '/api/v1/staff/profile';
        inherited.table = validTable;
        inherited.grantedPermissions = [];

        const result = resolveModuleRequest(inherited);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'registry',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects input that inherits grantedPermissions from prototype without own property', () => {
        const proto = { grantedPermissions: [] };
        const inherited = Object.create(proto);
        inherited.pathname = '/api/v1/staff/profile';
        inherited.table = validTable;
        inherited.registry = validRegistry;

        const result = resolveModuleRequest(inherited);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'grantedPermissions',
            reason: 'invalid_type',
          });
        }
      });
    });
  });

  describe('Requirement 2: Route resolution and matcher error propagation', () => {
    it('returns matcher error as-is when pathname is empty string', () => {
      const input = createValidInput({ pathname: '' });
      const result = resolveModuleRequest(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'path',
          reason: 'invalid_path',
        });
      }
    });

    it('returns matcher error as-is when pathname is non-string', () => {
      const input = {
        pathname: 123 as unknown as string,
        table: validTable,
        registry: validRegistry,
        grantedPermissions: [],
      };
      const result = resolveModuleRequest(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'path',
          reason: 'invalid_path',
        });
      }
    });

    it('returns matcher error as-is when table contains duplicate prefixes', () => {
      const duplicateTable: ModuleMountTable = {
        modules: [
          { id: 'ru.krona.one', apiPrefix: '/api/v1/dup', enabled: true },
          { id: 'ru.krona.two', apiPrefix: '/api/v1/dup', enabled: true },
        ],
      };
      const input = {
        pathname: '/api/v1/dup/resource',
        table: duplicateTable,
        registry: validRegistry,
        grantedPermissions: [],
      };
      const result = resolveModuleRequest(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_prefix',
        });
      }
    });
  });

  describe('Requirement 3: Matcher outcomes: not_found and unavailable', () => {
    it('returns ok({ kind: "not_found" }) when route matcher returns kind: "none"', () => {
      const input = createValidInput({
        pathname: '/api/v1/unregistered/route',
      });
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'not_found',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns ok({ kind: "not_found" }) for root "/" when no module mounts at root', () => {
      const input = createValidInput({
        pathname: '/',
      });
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'not_found',
        });
      }
    });

    it('returns ok({ kind: "not_found" }) when table has empty modules array', () => {
      const input = createValidInput({
        pathname: '/api/v1/staff/profile',
        table: { modules: [] },
      });
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'not_found',
        });
      }
    });

    it('returns ok({ kind: "unavailable", moduleId }) when matching module is disabled (lifecycle 503)', () => {
      const input = createValidInput({
        pathname: '/api/v1/reports/summary',
      });
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns ok({ kind: "unavailable", moduleId }) for exact prefix match of disabled module', () => {
      const input = createValidInput({
        pathname: '/api/v1/reports',
      });
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
      }
    });
  });

  describe('Requirement 4: Elimination of implicit bypass when requiredPermissions is omitted (FND-API-29)', () => {
    it('does not dispatch when requiredPermissions is omitted even if caller possesses module declared permissions', () => {
      const input = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
      };
      const result = resolveModuleRequest(input as unknown as ModuleRequestInput);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden when requiredPermissions is omitted and caller lacks module declared permissions', () => {
      const input = {
        pathname: '/api/v1/billing/invoices/99',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: [],
      };
      const result = resolveModuleRequest(input as unknown as ModuleRequestInput);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('does not dispatch for exact prefix match when requiredPermissions is omitted', () => {
      const input = {
        pathname: '/api/v1/staff',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
      };
      const result = resolveModuleRequest(input as unknown as ModuleRequestInput);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns ValidationError with exact field and reason when requiredPermissions is explicitly undefined', () => {
      const input = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
        requiredPermissions: undefined,
      };
      const result = resolveModuleRequest(input as unknown as ModuleRequestInput);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'requiredPermissions',
          reason: 'invalid_type',
        });
      }
    });

    it('returns forbidden when requiredPermissions is empty array []', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
        requiredPermissions: [],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden when requiredPermissions is null', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
        requiredPermissions: null,
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('handles exact prefix match with empty rest when requiredPermissions is provided', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff',
        table: validTable,
        registry: validRegistry,
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
        requiredPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.kind).toBe('dispatch');
        if (result.value.kind === 'dispatch') {
          expect(result.value.moduleId).toBe('ru.krona.staff');
          expect(['', '/']).toContain(result.value.rest);
        }
      }
    });
  });


  describe('Requirement 5: Fail closed permission checking when requiredPermissions is specified', () => {
    it('returns dispatch when requiredPermissions is in registry, belongs to matched module, and actor has it', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: ['staff.employee.read', 'billing.invoices.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.staff',
          rest: '/employees',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns forbidden when requiredPermissions contains unknown permission (not present in registry)', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.unknown.permission'],
        grantedPermissions: ['staff.unknown.permission', 'staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns forbidden when requiredPermissions belongs to another module (stolen permission defense)', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        // billing.invoices.read is registered for ru.krona.billing, NOT ru.krona.staff!
        requiredPermissions: ['billing.invoices.read'],
        grantedPermissions: ['billing.invoices.read', 'staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden when requiredPermissions is in registry for module, but actor lacks it', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.write'],
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden when grantedPermissions is completely empty', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: [],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden when registry permissions array is empty', () => {
      const emptyRegistry: ModulePermissionRegistry = { permissions: [] };
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: emptyRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('returns forbidden for empty array requiredPermissions', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/employees',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: [],
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });

    it('handles multiple modules and verifies permission ownership against target module', () => {
      const billingInput: ModuleRequestInput = {
        pathname: '/api/v1/billing/invoices',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['billing.invoices.write'],
        grantedPermissions: ['staff.employee.read', 'billing.invoices.write'],
      };
      const billingRes = resolveModuleRequest(billingInput);
      expect(isOk(billingRes)).toBe(true);
      if (billingRes.ok) {
        expect(billingRes.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.billing',
          rest: '/invoices',
        });
      }

      // Attempting to use staff permission on billing route fails closed
      const crossInput: ModuleRequestInput = {
        pathname: '/api/v1/billing/invoices',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: ['staff.employee.read', 'billing.invoices.write'],
      };
      const crossRes = resolveModuleRequest(crossInput);
      expect(isOk(crossRes)).toBe(true);
      if (crossRes.ok) {
        expect(crossRes.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
      }
    });
  });

  describe('Requirement 6: Precedence and Order of checks (404 -> 503 -> forbidden)', () => {
    it('checks route match first: returns not_found (404) before evaluating permissions', () => {
      // Route does not exist, requiredPermissions is for billing and actor has no permissions
      const input: ModuleRequestInput = {
        pathname: '/api/v1/nonexistent/subpath',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['billing.invoices.read'],
        grantedPermissions: [],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        // Must be not_found, NOT forbidden!
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'not_found',
        });
      }
    });

    it('checks lifecycle second: returns unavailable (503) for disabled module even when actor has permission', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/reports/pdf',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['reports.export.view'],
        grantedPermissions: ['reports.export.view'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
      }
    });

    it('checks lifecycle second: returns unavailable (503) for disabled module even when actor lacks permission', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/reports/pdf',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['reports.export.view'],
        grantedPermissions: [], // No permissions!
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        // Lifecycle wins over permission check!
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
      }
    });

    it('checks lifecycle second: returns unavailable (503) for disabled module even with stolen/foreign permission', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/reports/pdf',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'], // foreign permission!
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
      }
    });

    it('checks lifecycle second: returns unavailable (503) for disabled module even with unknown permission', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/reports/pdf',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['completely.unknown.permission'],
        grantedPermissions: ['completely.unknown.permission'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
        });
      }
    });
  });

  describe('Requirement 7: Immutability, freezing, and extra fields', () => {
    it('does not mutate input object or its properties', () => {
      const originalGranted = ['staff.employee.read'];
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: originalGranted,
      };

      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      expect(input.grantedPermissions).toBe(originalGranted);
      expect(originalGranted).toEqual(['staff.employee.read']);
    });

    it('discards extra fields from input object without error', () => {
      const extraInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read'],
        grantedPermissions: ['staff.employee.read'],
        extraField: 'unexpected_extra_value',
        payload: { evil: true },
      };

      const result = resolveModuleRequest(extraInput);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.staff',
          rest: '/profile',
        });
      }
    });

    it('freezes every returned decision kind (dispatch, unavailable, forbidden, not_found)', () => {
      // dispatch
      const resDispatch = resolveModuleRequest(createValidInput());
      expect(isOk(resDispatch)).toBe(true);
      if (resDispatch.ok) expect(Object.isFrozen(resDispatch.value)).toBe(true);

      // unavailable
      const resUnavailable = resolveModuleRequest(
        createValidInput({ pathname: '/api/v1/reports/data' }),
      );
      expect(isOk(resUnavailable)).toBe(true);
      if (resUnavailable.ok) expect(Object.isFrozen(resUnavailable.value)).toBe(true);

      // forbidden
      const resForbidden = resolveModuleRequest(
        createValidInput({ requiredPermissions: ['forbidden.perm'] }),
      );
      expect(isOk(resForbidden)).toBe(true);
      if (resForbidden.ok) expect(Object.isFrozen(resForbidden.value)).toBe(true);

      // not_found
      const resNotFound = resolveModuleRequest(
        createValidInput({ pathname: '/not/found' }),
      );
      expect(isOk(resNotFound)).toBe(true);
      if (resNotFound.ok) expect(Object.isFrozen(resNotFound.value)).toBe(true);
    });
  });

  describe('Multiple requiredPermissions resolution (FND-API-24)', () => {
    it('dispatches when caller possesses all required permissions in array', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/billing/invoices/123',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['billing.invoices.read', 'billing.invoices.write'],
        grantedPermissions: ['billing.invoices.read', 'billing.invoices.write'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.billing',
          rest: '/invoices/123',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns forbidden when caller lacks one of the required permissions', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/billing/invoices/123',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['billing.invoices.read', 'billing.invoices.write'],
        grantedPermissions: ['billing.invoices.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('returns forbidden when requiredPermissions is empty array [] (closed decision)', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: [],
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('rejects requiredPermissions passed as single string instead of array with invalid_type error', () => {
      const input = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: 'staff.employee.read',
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'requiredPermissions',
          reason: 'invalid_type',
        });
      }
    });

    it('returns forbidden when requiredPermissions is null (closed decision: module has no declared permissions)', () => {
      const input: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: null,
        grantedPermissions: ['staff.employee.read'],
      };
      const result = resolveModuleRequest(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });
  });

  describe('eliminate second weaker path and implicit bypass (FND-API-29)', () => {
    it('caller with one permission out of two declared receives refusal via resolveModuleRequest', () => {
      const inputOnlyFirst: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read', 'staff.employee.write'],
        grantedPermissions: ['staff.employee.read'],
      };
      const resOnlyFirst = resolveModuleRequest(inputOnlyFirst);
      expect(isOk(resOnlyFirst)).toBe(true);
      if (isOk(resOnlyFirst)) {
        expect(resOnlyFirst.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(resOnlyFirst.value)).toBe(true);
      }

      const inputOnlySecond: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read', 'staff.employee.write'],
        grantedPermissions: ['staff.employee.write'],
      };
      const resOnlySecond = resolveModuleRequest(inputOnlySecond);
      expect(isOk(resOnlySecond)).toBe(true);
      if (isOk(resOnlySecond)) {
        expect(resOnlySecond.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(resOnlySecond.value)).toBe(true);
      }

      const inputBoth: ModuleRequestInput = {
        pathname: '/api/v1/staff/profile',
        table: validTable,
        registry: validRegistry,
        requiredPermissions: ['staff.employee.read', 'staff.employee.write'],
        grantedPermissions: ['staff.employee.read', 'staff.employee.write'],
      };
      const resBoth = resolveModuleRequest(inputBoth);
      expect(isOk(resBoth)).toBe(true);
      if (isOk(resBoth)) {
        expect(resBoth.value).toEqual<ModuleDecision>({
          kind: 'dispatch',
          moduleId: 'ru.krona.staff',
          rest: '/profile',
        });
        expect(Object.isFrozen(resBoth.value)).toBe(true);
      }
    });

    it('module without declared permissions is not served via resolveModuleRequest', () => {
      const noPermTable: ModuleMountTable = Object.freeze({
        modules: Object.freeze([
          Object.freeze({
            id: 'ru.krona.open',
            apiPrefix: '/api/v1/open',
            state: 'enabled',
          }),
        ]),
      });
      const noPermRegistry: ModulePermissionRegistry = Object.freeze({
        permissions: Object.freeze([]),
      });

      // 1. null requiredPermissions
      const resNull = resolveModuleRequest({
        pathname: '/api/v1/open/items',
        table: noPermTable,
        registry: noPermRegistry,
        requiredPermissions: null,
        grantedPermissions: ['open.read', 'admin'],
      });
      expect(isOk(resNull)).toBe(true);
      if (isOk(resNull)) {
        expect(resNull.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(resNull.value)).toBe(true);
      }

      // 2. empty array requiredPermissions
      const resEmpty = resolveModuleRequest({
        pathname: '/api/v1/open/items',
        table: noPermTable,
        registry: noPermRegistry,
        requiredPermissions: [],
        grantedPermissions: ['open.read', 'admin'],
      });
      expect(isOk(resEmpty)).toBe(true);
      if (isOk(resEmpty)) {
        expect(resEmpty.value).toEqual<ModuleDecision>({
          kind: 'forbidden',
        });
        expect(Object.isFrozen(resEmpty.value)).toBe(true);
      }
    });
  });
});

