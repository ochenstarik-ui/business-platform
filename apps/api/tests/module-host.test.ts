import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { createModuleHost, type ModuleHost } from '../src/module-host.js';

function createManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const id = (overrides.id as string) ?? 'ru.krona.users';
  const lastDot = id.lastIndexOf('.');
  const shortName = lastDot >= 0 ? id.slice(lastDot + 1) : id;
  return {
    id,
    name: `${shortName} Module`,
    dependencies: [],
    permissions: [`${shortName}.read`],
    entities: ['Item'],
    apiPrefix: `/api/v1/${shortName}`,
    ...overrides,
  };
}

describe('createModuleHost (FND-API-6)', () => {
  describe('Requirement 1: manifests array validation', () => {
    it('returns ValidationError(field: manifests, reason: invalid_type) for non-arrays', () => {
      const nonArrays = [
        null,
        undefined,
        42,
        0,
        -1,
        NaN,
        Infinity,
        '',
        'manifests',
        true,
        false,
        {},
        { length: 0 },
        Symbol('test'),
        100n,
        () => {},
      ];

      for (const value of nonArrays) {
        const result = createModuleHost(value);
        expect(isErr(result), `expected err for ${String(value)}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('manifests');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns valid host with empty moduleIds for empty array []', () => {
      const result = createModuleHost([]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const host = result.value;
        expect(host.moduleIds).toEqual([]);
        expect(Object.isFrozen(host.moduleIds)).toBe(true);
        expect(Object.isFrozen(host)).toBe(true);

        const handleResult = host.handle('/api/v1/test', undefined, []);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('handle on empty host returns not_found even when permissions are provided', () => {
      const result = createModuleHost([]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const handleResult = result.value.handle('/users/1', 'users.read', ['users.read']);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });
  });

  describe('Requirement 2: manifest validation via validateBlockManifest', () => {
    it('returns ValidationError as is when an element is not a valid manifest object', () => {
      const badElements = [null, undefined, 123, 'string', true];

      for (const el of badElements) {
        const result = createModuleHost([el]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('manifest');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });

    it('returns ValidationError as is when manifest has invalid id', () => {
      const badIdManifest = createManifest({ id: 'invalid_id_not_reverse_dns' });
      const result = createModuleHost([badIdManifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('id');
        expect(result.error.details.reason).toBe('invalid_id');
      }
    });

    it('returns ValidationError as is when manifest has missing name', () => {
      const manifest = createManifest();
      delete manifest.name;
      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('name');
        expect(result.error.details.reason).toBe('required');
      }
    });

    it('returns ValidationError as is when manifest has missing dependencies', () => {
      const manifest = createManifest();
      delete manifest.dependencies;
      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('dependencies');
        expect(result.error.details.reason).toBe('required');
      }
    });

    it('returns ValidationError as is when manifest has missing permissions', () => {
      const manifest = createManifest();
      delete manifest.permissions;
      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('permissions');
        expect(result.error.details.reason).toBe('required');
      }
    });

    it('returns the first manifest error encountered', () => {
      const valid = createManifest({ id: 'ru.krona.first', apiPrefix: '/api/v1/first' });
      const invalid = createManifest({ id: 'BAD_ID', apiPrefix: '/api/v1/second' });
      const result = createModuleHost([valid, invalid]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('id');
        expect(result.error.details.reason).toBe('invalid_id');
      }
    });
  });

  describe('Requirement 3: load order resolution via resolveModuleLoadOrder', () => {
    it('sets moduleIds according to resolved dependency order', () => {
      const core = createManifest({
        id: 'ru.krona.core',
        dependencies: [],
        apiPrefix: '/api/v1/core',
      });
      const auth = createManifest({
        id: 'ru.krona.auth',
        dependencies: ['ru.krona.core'],
        apiPrefix: '/api/v1/auth',
      });
      const billing = createManifest({
        id: 'ru.krona.billing',
        dependencies: ['ru.krona.auth'],
        apiPrefix: '/api/v1/billing',
      });

      // Pass in reverse order
      const result = createModuleHost([billing, core, auth]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.moduleIds).toEqual([
          'ru.krona.core',
          'ru.krona.auth',
          'ru.krona.billing',
        ]);
        expect(Object.isFrozen(result.value.moduleIds)).toBe(true);
      }
    });

    it('returns dependency_cycle error as is on cyclic dependencies', () => {
      const modA = createManifest({
        id: 'ru.krona.alpha',
        dependencies: ['ru.krona.beta'],
        apiPrefix: '/api/v1/alpha',
      });
      const modB = createManifest({
        id: 'ru.krona.beta',
        dependencies: ['ru.krona.alpha'],
        apiPrefix: '/api/v1/beta',
      });

      const result = createModuleHost([modA, modB]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.reason).toBe('dependency_cycle');
      }
    });

    it('returns missing_dependency error as is when a dependency is absent', () => {
      const modA = createManifest({
        id: 'ru.krona.alpha',
        dependencies: ['ru.krona.nonexistent'],
        apiPrefix: '/api/v1/alpha',
      });

      const result = createModuleHost([modA]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.reason).toBe('missing_dependency');
      }
    });
  });

  describe('Requirement 4: mount table via buildModuleMountTable', () => {
    it('returns invalid_prefix error as is if manifest lacks apiPrefix', () => {
      const manifest = createManifest();
      delete manifest.apiPrefix;

      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('apiPrefix');
        expect(result.error.details.reason).toBe('invalid_prefix');
      }
    });

    it('returns invalid_prefix error as is if apiPrefix is invalid', () => {
      const manifest = createManifest({ apiPrefix: 'no-leading-slash' });

      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('apiPrefix');
        expect(result.error.details.reason).toBe('invalid_prefix');
      }
    });

    it('returns duplicate_prefix error as is if two modules share the same apiPrefix', () => {
      const mod1 = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/common',
      });
      const mod2 = createManifest({
        id: 'ru.krona.second',
        apiPrefix: '/api/v1/common',
      });

      const result = createModuleHost([mod1, mod2]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.reason).toBe('duplicate_prefix');
      }
    });

    it('defaults enabled to true when not provided', () => {
      const manifest = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/first',
      });
      delete manifest.enabled;

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const handleResult = result.value.handle('/api/v1/first/items', undefined, []);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value.kind).toBe('proceed');
        }
      }
    });

    it('respects enabled: false when specified', () => {
      const manifest = createManifest({
        id: 'ru.krona.disabled',
        apiPrefix: '/api/v1/disabled',
        enabled: false,
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const handleResult = result.value.handle('/api/v1/disabled/items', undefined, []);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 503,
            body: { status: 'module_unavailable' },
          });
        }
      }
    });
  });

  describe('Requirement 5: permission registry via buildModulePermissionRegistry', () => {
    it('returns error as is when a manifest contains invalid permission format', () => {
      const manifest = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/first',
        permissions: ['INVALID_FORMAT'],
      });

      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('permissions');
        expect(result.error.details.reason).toBe('invalid_permission');
      }
    });

    it('returns permission_out_of_namespace error as is when permission does not match moduleId prefix', () => {
      const manifest = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/first',
        permissions: ['other.read'],
      });

      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('permissions');
        expect(result.error.details.reason).toBe('permission_out_of_namespace');
      }
    });

    it('returns duplicate_permission error as is when duplicate permission is declared', () => {
      const manifest = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/first',
        permissions: ['first.read', 'first.read'],
      });

      const result = createModuleHost([manifest]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.reason).toBe('duplicate_permission');
      }
    });
  });

  describe('Requirement 6: one-time construction, immutability and isolation', () => {
    it('works when input array is frozen prior to calling createModuleHost', () => {
      const manifest = Object.freeze(createManifest());
      const manifests = Object.freeze([manifest]);

      const result = createModuleHost(manifests);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.moduleIds).toEqual(['ru.krona.users']);
      }
    });

    it('does not mutate the input manifests array', () => {
      const manifest1 = createManifest({ id: 'ru.krona.first', apiPrefix: '/api/v1/first' });
      const manifest2 = createManifest({ id: 'ru.krona.second', apiPrefix: '/api/v1/second' });
      const originalInput = [manifest1, manifest2];
      const copy = [...originalInput];

      const result = createModuleHost(originalInput);
      expect(isOk(result)).toBe(true);
      expect(originalInput).toEqual(copy);
    });

    it('mutating the input array after host creation does not affect handle or moduleIds', () => {
      const manifest = createManifest({ id: 'ru.krona.first', apiPrefix: '/api/v1/first' });
      const manifests = [manifest];

      const result = createModuleHost(manifests);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const host = result.value;

        // Push new element to input array
        manifests.push(createManifest({ id: 'ru.krona.second', apiPrefix: '/api/v1/second' }));

        expect(host.moduleIds).toEqual(['ru.krona.first']);

        // handle('/api/v1/second/test') should still be not_found
        const handleSecond = host.handle('/api/v1/second/test', undefined, []);
        expect(isOk(handleSecond)).toBe(true);
        if (isOk(handleSecond)) {
          expect(handleSecond.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('repeated calls to handle produce consistent results without rebuilding table or registry', () => {
      const manifest = createManifest({
        id: 'ru.krona.billing',
        apiPrefix: '/api/v1/billing',
        permissions: ['billing.invoices.read'],
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const host = result.value;

        for (let i = 0; i < 5; i++) {
          const outcome = host.handle('/api/v1/billing/invoices', 'billing.invoices.read', [
            'billing.invoices.read',
          ]);
          expect(isOk(outcome)).toBe(true);
          if (isOk(outcome)) {
            expect(outcome.value).toEqual({
              kind: 'proceed',
              moduleId: 'ru.krona.billing',
              rest: '/invoices',
            });
          }
        }
      }
    });
  });

  describe('Requirement 7: handle routing and outcomes', () => {
    const usersManifest = createManifest({
      id: 'ru.krona.users',
      apiPrefix: '/api/v1/users',
      permissions: ['users.read', 'users.write'],
    });

    const ordersManifest = createManifest({
      id: 'ru.krona.orders',
      apiPrefix: '/api/v1/orders',
      permissions: ['orders.manage'],
    });

    const disabledManifest = createManifest({
      id: 'ru.krona.reports',
      apiPrefix: '/api/v1/reports',
      permissions: ['reports.view'],
      enabled: false,
    });

    let host: ModuleHost;

    const setupHost = (): ModuleHost => {
      const res = createModuleHost([usersManifest, ordersManifest, disabledManifest]);
      if (!res.ok) {
        throw new Error(`Host creation failed: ${JSON.stringify(res.error)}`);
      }
      return res.value;
    };

    it('routes to correct module based on pathname prefix', () => {
      host = setupHost();

      const resUsers = host.handle('/api/v1/users/42', undefined, []);
      expect(isOk(resUsers)).toBe(true);
      if (isOk(resUsers)) {
        expect(resUsers.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.users',
          rest: '/42',
        });
      }

      const resOrders = host.handle('/api/v1/orders/create', undefined, []);
      expect(isOk(resOrders)).toBe(true);
      if (isOk(resOrders)) {
        expect(resOrders.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.orders',
          rest: '/create',
        });
      }
    });

    it('returns not_found (404) when route does not match any module prefix', () => {
      host = setupHost();

      const res = host.handle('/api/v1/unknown/endpoint', undefined, []);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }
    });

    it('returns unavailable (503) when module lifecycle is disabled', () => {
      host = setupHost();

      const res = host.handle('/api/v1/reports/summary', undefined, []);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 503,
          body: { status: 'module_unavailable' },
        });
      }
    });

    it('returns 404 when requiredPermission is missing from grantedPermissions (indistinguishable from not_found)', () => {
      host = setupHost();

      const res = host.handle('/api/v1/users/admin', 'users.write', ['users.read']);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }
    });

    it('proceeds when requiredPermission is present in grantedPermissions', () => {
      host = setupHost();

      const res = host.handle('/api/v1/users/admin', 'users.write', [
        'users.read',
        'users.write',
      ]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.users',
          rest: '/admin',
        });
      }
    });

    it('proceeds when requiredPermission is undefined', () => {
      host = setupHost();

      const res = host.handle('/api/v1/users/public', undefined, []);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.users',
          rest: '/public',
        });
      }
    });

    it('returns Result error without throwing when handle receives invalid inputs', () => {
      host = setupHost();

      const invalidPathnames = [null, undefined, 123, true, {}, []];
      for (const badPath of invalidPathnames) {
        expect(() => {
          const res = host.handle(badPath as unknown as string, undefined, []);
          expect(isErr(res)).toBe(true);
        }).not.toThrow();
      }

      const invalidGranted = [null, undefined, 123, 'not-array', {}];
      for (const badGranted of invalidGranted) {
        expect(() => {
          const res = host.handle(
            '/api/v1/users/42',
            undefined,
            badGranted as unknown as string[],
          );
          expect(isErr(res)).toBe(true);
        }).not.toThrow();
      }
    });
  });

  describe('Requirement 8 & 9: Result types, frozen objects, prototype safety, no throw', () => {
    it('freezes the returned ModuleHost and moduleIds array', () => {
      const manifest = createManifest();
      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.moduleIds)).toBe(true);
      }
    });

    it('never throws for unexpected / malformed input objects', () => {
      const poisonObj = Object.create(null);
      poisonObj.id = 'ru.krona.poison';
      poisonObj.name = 'Poison';
      poisonObj.dependencies = [];
      poisonObj.permissions = ['poison.read'];
      poisonObj.entities = ['PoisonEntity'];
      poisonObj.apiPrefix = '/api/v1/poison';

      expect(() => {
        const result = createModuleHost([poisonObj]);
        expect(isOk(result) || isErr(result)).toBe(true);
      }).not.toThrow();
    });

    it('validation errors contain only { field, reason } details without reflected payload', () => {
      const badInput = {
        evilPayload: '<script>alert(1)</script>',
        nested: { secret: 'top-secret' },
      };

      const result = createModuleHost(badInput);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        const details = result.error.details as Record<string, unknown>;
        expect(details.field).toBe('manifests');
        expect(details.reason).toBe('invalid_type');
        expect(details).not.toHaveProperty('evilPayload');
        expect(details).not.toHaveProperty('nested');
      }
    });
  });
});
