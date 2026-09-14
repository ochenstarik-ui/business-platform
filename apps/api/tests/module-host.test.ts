import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { createModuleHost, type ModuleHost } from '../src/module-host.js';
import * as moduleRequestModule from '../src/module-request.js';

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
    state: 'enabled',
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
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        } else {
          expect(handleResult.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('handle on empty host returns not_found even when permissions are provided', () => {
      const result = createModuleHost([]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const handleResult = result.value.handle('/users/1', ['users.read'], ['users.read']);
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

    it('defaults state to installed when not provided (returns 404, never defaults to enabled)', () => {
      const manifest = createManifest({
        id: 'ru.krona.first',
        apiPrefix: '/api/v1/first',
      });
      delete manifest.state;

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const required = result.value.requiredPermissionsFor('/api/v1/first/items');
        const handleResult = result.value.handle('/api/v1/first/items', required, ['first.read']);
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

    it('respects state: disabled when specified (returns 503, reason does not leak to response body)', () => {
      const manifest = createManifest({
        id: 'ru.krona.disabled',
        apiPrefix: '/api/v1/disabled',
        state: 'disabled',
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const required = result.value.requiredPermissionsFor('/api/v1/disabled/items');
        const handleResult = result.value.handle('/api/v1/disabled/items', required, ['disabled.read']);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 503,
            body: { status: 'module_unavailable' },
          });
          const body = handleResult.value.body as Record<string, unknown>;
          expect('reason' in body).toBe(false);
        }
      }
    });

    it('respects state: failed when specified (returns 503, reason does not leak to response body)', () => {
      const manifest = createManifest({
        id: 'ru.krona.failed',
        apiPrefix: '/api/v1/failed',
        state: 'failed',
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const required = result.value.requiredPermissionsFor('/api/v1/failed/items');
        const handleResult = result.value.handle('/api/v1/failed/items', required, ['failed.read']);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value).toEqual({
            kind: 'respond',
            statusCode: 503,
            body: { status: 'module_unavailable' },
          });
          const body = handleResult.value.body as Record<string, unknown>;
          expect('reason' in body).toBe(false);
        }
      }
    });

    it('respects state: installed when explicitly specified (returns 404)', () => {
      const manifest = createManifest({
        id: 'ru.krona.installed',
        apiPrefix: '/api/v1/installed',
        state: 'installed',
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const required = result.value.requiredPermissionsFor('/api/v1/installed/items');
        const handleResult = result.value.handle('/api/v1/installed/items', required, ['installed.read']);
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

    it('respects state: enabled when specified (proceeds)', () => {
      const manifest = createManifest({
        id: 'ru.krona.enabled',
        apiPrefix: '/api/v1/enabled',
        state: 'enabled',
      });

      const result = createModuleHost([manifest]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const required = result.value.requiredPermissionsFor('/api/v1/enabled/items');
        const handleResult = result.value.handle('/api/v1/enabled/items', required, ['enabled.read']);
        expect(isOk(handleResult)).toBe(true);
        if (isOk(handleResult)) {
          expect(handleResult.value.kind).toBe('proceed');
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
        const reqSecond = host.requiredPermissionsFor('/api/v1/second/test');
        const handleSecond = host.handle('/api/v1/second/test', reqSecond, ['second.read']);
        if (isOk(handleSecond)) {
          expect(handleSecond.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        } else {
          expect(handleSecond.error).toBeInstanceOf(ValidationError);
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
      state: 'disabled',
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

      const reqUsers = host.requiredPermissionsFor('/api/v1/users/42');
      const resUsers = host.handle('/api/v1/users/42', reqUsers, ['users.read', 'users.write']);
      expect(isOk(resUsers)).toBe(true);
      if (isOk(resUsers)) {
        expect(resUsers.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.users',
          rest: '/42',
        });
      }

      const reqOrders = host.requiredPermissionsFor('/api/v1/orders/create');
      const resOrders = host.handle('/api/v1/orders/create', reqOrders, ['orders.manage']);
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

      const reqUnknown = host.requiredPermissionsFor('/api/v1/unknown/endpoint');
      const res = host.handle('/api/v1/unknown/endpoint', reqUnknown, []);
      if (isOk(res)) {
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      } else {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('returns unavailable (503) when module lifecycle is disabled', () => {
      host = setupHost();

      const reqReports = host.requiredPermissionsFor('/api/v1/reports/summary');
      const res = host.handle('/api/v1/reports/summary', reqReports, ['reports.view']);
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

      const res = host.handle('/api/v1/users/admin', ['users.write'], ['users.read']);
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

      const res = host.handle('/api/v1/users/admin', ['users.write'], [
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

    it('calling handle without required permissions does not lead to service (FND-API-29)', () => {
      host = setupHost();

      const res = host.handle('/api/v1/users/public', undefined, []);
      if (isOk(res)) {
        expect(res.value.kind).not.toBe('proceed');
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      } else {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('calling handle without required permissions does not lead to service even if caller possesses permissions (FND-API-29)', () => {
      host = setupHost();

      const res = host.handle('/api/v1/users/public', undefined, [
        'users.read',
        'users.write',
      ]);
      if (isOk(res)) {
        expect(res.value.kind).not.toBe('proceed');
        expect(res.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      } else {
        expect(res.error).toBeInstanceOf(ValidationError);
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

describe('createModuleHost event routing (FND-API-8)', () => {
  describe('Requirement 1 & 6: buildModuleEventRoutes integration and error propagation', () => {
    it('returns empty routes and danglingConsumed for empty manifests []', () => {
      const result = createModuleHost([]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const host = result.value;
        expect(host.eventRoutes).toEqual({
          routes: [],
          danglingConsumed: [],
        });
        expect(Object.isFrozen(host.eventRoutes)).toBe(true);
        expect(Object.isFrozen(host.eventRoutes.routes)).toBe(true);
        expect(Object.isFrozen(host.eventRoutes.danglingConsumed)).toBe(true);
      }
    });

    it('treats missing eventsEmitted and eventsConsumed as empty arrays', () => {
      const mod = createManifest({
        id: 'ru.krona.sample',
        apiPrefix: '/api/v1/sample',
        permissions: ['sample.read'],
      });
      expect(mod.eventsEmitted).toBeUndefined();
      expect(mod.eventsConsumed).toBeUndefined();

      const result = createModuleHost([mod]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.eventRoutes).toEqual({
          routes: [],
          danglingConsumed: [],
        });
      }
    });

    it('propagates event_out_of_namespace error as is when a module emits a foreign event', () => {
      const evilModule = createManifest({
        id: 'ru.krona.billing',
        apiPrefix: '/api/v1/billing',
        permissions: ['billing.read'],
        eventsEmitted: ['users.user_created'],
      });

      const result = createModuleHost([evilModule]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'eventsEmitted',
          reason: 'event_out_of_namespace',
        });
      }
    });

    it('propagates duplicate_short_name error from permission registry when two modules share shortName (FND-API-11)', () => {
      const mod1 = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
        eventsEmitted: ['orders.created'],
      });
      const modOtherOrders = createManifest({
        id: 'ru.krona.marketplace.orders',
        apiPrefix: '/api/v1/marketplace_orders',
        permissions: ['orders.write'],
        eventsEmitted: ['orders.created'],
      });

      const result = createModuleHost([mod1, modOtherOrders]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'duplicate_short_name',
        });
      }
    });

    it('propagates invalid_event error as is when event name format is invalid', () => {
      const badModule = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read'],
        eventsEmitted: ['users.INVALID-NAME!'],
      });

      const result = createModuleHost([badModule]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'events',
          reason: 'invalid_event',
        });
      }
    });

    it('places un-emitted consumed events into danglingConsumed', () => {
      const consumerModule = createManifest({
        id: 'ru.krona.analytics',
        apiPrefix: '/api/v1/analytics',
        permissions: ['analytics.read'],
        eventsConsumed: ['payment.received', 'warehouse.stock_low'],
      });

      const result = createModuleHost([consumerModule]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.eventRoutes.routes).toEqual([]);
        expect(result.value.eventRoutes.danglingConsumed).toEqual([
          'payment.received',
          'warehouse.stock_low',
        ]);
      }
    });
  });

  describe('Requirement 2: eventRoutes calculated once at creation', () => {
    it('returns the exact same eventRoutes reference on repeated property access', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
        eventsEmitted: ['orders.placed'],
      });
      const billing = createManifest({
        id: 'ru.krona.billing',
        apiPrefix: '/api/v1/billing',
        permissions: ['billing.read'],
        eventsConsumed: ['orders.placed'],
      });

      const result = createModuleHost([orders, billing]);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const host = result.value;
        const routesFirst = host.eventRoutes;
        const routesSecond = host.eventRoutes;
        expect(routesFirst).toBe(routesSecond);
      }
    });
  });

  describe('Requirement 3: subscribersOf query behavior', () => {
    const orders = createManifest({
      id: 'ru.krona.orders',
      apiPrefix: '/api/v1/orders',
      permissions: ['orders.read'],
      eventsEmitted: ['orders.created', 'orders.cancelled'],
    });

    const billing = createManifest({
      id: 'ru.krona.billing',
      apiPrefix: '/api/v1/billing',
      permissions: ['billing.read'],
      eventsConsumed: ['orders.created'],
    });

    const notifications = createManifest({
      id: 'ru.krona.notifications',
      apiPrefix: '/api/v1/notifications',
      permissions: ['notifications.read'],
      eventsConsumed: ['orders.created', 'orders.cancelled', 'dangling.event'],
    });

    let host: ModuleHost;

    beforeEach(() => {
      const result = createModuleHost([orders, billing, notifications]);
      if (!result.ok) {
        throw new Error(`Failed to create host: ${JSON.stringify(result.error)}`);
      }
      host = result.value;
    });

    it('returns consumedBy array for an emitted event with subscribers', () => {
      const subs = host.subscribersOf('orders.created');
      expect(subs).toEqual(['ru.krona.billing', 'ru.krona.notifications']);
    });

    it('returns single subscriber when only one module listens', () => {
      const subs = host.subscribersOf('orders.cancelled');
      expect(subs).toEqual(['ru.krona.notifications']);
    });

    it('returns empty frozen array for an emitted event with no subscribers', () => {
      const unlistenedModule = createManifest({
        id: 'ru.krona.audit',
        apiPrefix: '/api/v1/audit',
        permissions: ['audit.read'],
        eventsEmitted: ['audit.log_written'],
      });
      const res = createModuleHost([unlistenedModule]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const auditHost = res.value;
        const subs = auditHost.subscribersOf('audit.log_written');
        expect(subs).toEqual([]);
        expect(Object.isFrozen(subs)).toBe(true);
      }
    });

    it('returns empty frozen array for unknown or un-emitted event', () => {
      const unknownSubs = host.subscribersOf('totally.nonexistent.event');
      expect(unknownSubs).toEqual([]);
      expect(Object.isFrozen(unknownSubs)).toBe(true);

      const danglingSubs = host.subscribersOf('dangling.event');
      expect(danglingSubs).toEqual([]);
      expect(Object.isFrozen(danglingSubs)).toBe(true);
    });

    it('returns empty frozen array without throwing when input is not a string', () => {
      const nonStringInputs = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        Infinity,
        true,
        false,
        {},
        [],
        Symbol('event'),
        () => {},
        new Date(),
      ];

      for (const input of nonStringInputs) {
        expect(() => {
          const subs = host.subscribersOf(input as unknown as string);
          expect(subs).toEqual([]);
          expect(Object.isFrozen(subs)).toBe(true);
        }).not.toThrow();
      }
    });

    it('always returns empty frozen array when host was created with empty manifests []', () => {
      const emptyHostResult = createModuleHost([]);
      expect(isOk(emptyHostResult)).toBe(true);
      if (isOk(emptyHostResult)) {
        const emptyHost = emptyHostResult.value;
        expect(emptyHost.subscribersOf('any.event')).toEqual([]);
        expect(Object.isFrozen(emptyHost.subscribersOf('any.event'))).toBe(true);
        expect(emptyHost.subscribersOf('')).toEqual([]);
        expect(emptyHost.subscribersOf(null as unknown as string)).toEqual([]);
      }
    });
  });

  describe('Requirement 4: subscribersOf immutability and state protection', () => {
    it('returns a frozen array that cannot be mutated', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
        eventsEmitted: ['orders.created'],
      });
      const billing = createManifest({
        id: 'ru.krona.billing',
        apiPrefix: '/api/v1/billing',
        permissions: ['billing.read'],
        eventsConsumed: ['orders.created'],
      });

      const res = createModuleHost([orders, billing]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const subs = host.subscribersOf('orders.created');
        expect(Object.isFrozen(subs)).toBe(true);

        expect(() => {
          (subs as unknown as string[]).push('ru.krona.intruder');
        }).toThrow();

        expect(host.subscribersOf('orders.created')).toEqual(['ru.krona.billing']);
      }
    });

    it('mutating empty subscriber result does not corrupt internal empty subscriber reference', () => {
      const hostRes = createModuleHost([]);
      expect(isOk(hostRes)).toBe(true);
      if (isOk(hostRes)) {
        const host = hostRes.value;
        const subs = host.subscribersOf('unknown.event');
        expect(Object.isFrozen(subs)).toBe(true);

        expect(() => {
          (subs as unknown as string[]).push('ru.krona.intruder');
        }).toThrow();

        expect(host.subscribersOf('another.unknown')).toEqual([]);
      }
    });
  });

  describe('Requirement 5, 7, 8: moduleHost immutability, prototype safety, isolation and no float', () => {
    it('freezes ModuleHost object and eventRoutes structure', () => {
      const mod = createManifest({
        id: 'ru.krona.simple',
        apiPrefix: '/api/v1/simple',
        permissions: ['simple.read'],
        eventsEmitted: ['simple.done'],
      });

      const res = createModuleHost([mod]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(Object.isFrozen(host)).toBe(true);
        expect(Object.isFrozen(host.eventRoutes)).toBe(true);
        expect(typeof host.subscribersOf).toBe('function');
      }
    });

    it('is safe against prototype pollution queries in subscribersOf', () => {
      const res = createModuleHost([]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const protoSubs = host.subscribersOf('__proto__');
        expect(protoSubs).toEqual([]);
        expect(Object.isFrozen(protoSubs)).toBe(true);

        const constructorSubs = host.subscribersOf('constructor');
        expect(constructorSubs).toEqual([]);
        expect(Object.isFrozen(constructorSubs)).toBe(true);

        const toStringSubs = host.subscribersOf('toString');
        expect(toStringSubs).toEqual([]);
        expect(Object.isFrozen(toStringSubs)).toBe(true);
      }
    });

    it('does not mutate manifest events arrays and isolates from post-creation modifications', () => {
      const emitted = ['orders.created'];
      const consumed = ['billing.paid'];
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
        eventsEmitted: emitted,
        eventsConsumed: consumed,
      });

      const res = createModuleHost([orders]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;

        emitted.push('orders.modified_after');
        consumed.push('billing.modified_after');

        const eventNames = host.eventRoutes.routes.map((r) => r.event);
        expect(eventNames).toEqual(['orders.created']);
        expect(host.subscribersOf('orders.modified_after')).toEqual([]);
      }
    });
  });

  describe('requiredPermissionsFor on ModuleHost (FND-API-21, FND-API-24)', () => {
    it('exposes requiredPermissionsFor as a function on ModuleHost and does not expose requiredPermissionFor', () => {
      const res = createModuleHost([]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(typeof res.value.requiredPermissionsFor).toBe('function');
        expect('requiredPermissionFor' in res.value).toBe(false);
      }
    });

    it('resolves required permissions based on mount table api_prefix match', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
      });
      const billing = createManifest({
        id: 'ru.krona.billing',
        apiPrefix: '/api/v1/billing',
        permissions: ['billing.view'],
      });

      const res = createModuleHost([orders, billing]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(host.requiredPermissionsFor('/api/v1/orders/123')).toEqual(['orders.read']);
        expect(host.requiredPermissionsFor('/api/v1/orders')).toEqual(['orders.read']);
        expect(host.requiredPermissionsFor('/api/v1/billing/invoices')).toEqual(['billing.view']);
      }
    });

    it('returns undefined when pathname does not match any mounted module', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
      });

      const res = createModuleHost([orders]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(host.requiredPermissionsFor('/api/v1/unknown')).toBeUndefined();
        expect(host.requiredPermissionsFor('/contacts')).toBeUndefined();
        expect(host.requiredPermissionsFor('')).toBeUndefined();
      }
    });

    it('denies access (closed decision) when module is mounted but has no declared permissions', () => {
      const noperm = createManifest({
        id: 'ru.krona.noperm',
        apiPrefix: '/api/v1/noperm',
        permissions: [],
      });

      const res = createModuleHost([noperm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const perm = host.requiredPermissionsFor('/api/v1/noperm/items');
        expect(perm).toBe(null);
        const outcome = host.handle('/api/v1/noperm/items', perm, []);
        expect(isOk(outcome)).toBe(true);
        if (isOk(outcome)) {
          expect(outcome.value.kind).toBe('respond');
          if (outcome.value.kind === 'respond') {
            expect(outcome.value.statusCode).toBe(404);
          }
        }
      }
    });

    it('is safe against prototype pollution queries in requiredPermissionsFor', () => {
      const res = createModuleHost([]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(() => host.requiredPermissionsFor('/__proto__')).not.toThrow();
        expect(host.requiredPermissionsFor('/__proto__')).toBeUndefined();
        expect(() => host.requiredPermissionsFor('/constructor')).not.toThrow();
        expect(host.requiredPermissionsFor('/constructor')).toBeUndefined();
        expect(() => host.requiredPermissionsFor('/toString')).not.toThrow();
        expect(host.requiredPermissionsFor('/toString')).toBeUndefined();
      }
    });
  });

  describe('eliminate backdoors, magic strings and redundant path matching (FND-API-23)', () => {
    it('ensures host does not expose registry property (removes backdoor)', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
      });
      const res = createModuleHost([orders]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect('registry' in host).toBe(false);
        expect((host as Record<string, unknown>).registry).toBeUndefined();
        expect(Object.prototype.hasOwnProperty.call(host, 'registry')).toBe(false);
        expect(Object.keys(host)).not.toContain('registry');
      }
    });

    it('object constructed on top of host with injected registry does not alter requiredPermissionsFor', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
      });
      const res = createModuleHost([orders]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;

        const fakeRegistry = {
          get: () => ({ permission: 'hacked.perm' }),
          findPermissionFor: () => 'hacked.perm',
        };

        const forged = Object.create(host, {
          registry: {
            value: fakeRegistry,
            enumerable: true,
          },
        });

        expect(forged.requiredPermissionsFor('/api/v1/orders/123')).toEqual(['orders.read']);
        expect(
          host.requiredPermissionsFor.call({ registry: fakeRegistry }, '/api/v1/orders/123'),
        ).toEqual(['orders.read']);
      }
    });

    it('requiredPermissionsFor works identically when detached from host object (no this dependency)', () => {
      const orders = createManifest({
        id: 'ru.krona.orders',
        apiPrefix: '/api/v1/orders',
        permissions: ['orders.read'],
      });
      const res = createModuleHost([orders]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const detached = host.requiredPermissionsFor;

        expect(detached('/api/v1/orders/123')).toEqual(['orders.read']);
        expect(detached.call(null, '/api/v1/orders/123')).toEqual(['orders.read']);
        expect(detached.call(undefined, '/api/v1/orders/123')).toEqual(['orders.read']);
        expect(detached.call({}, '/api/v1/orders/123')).toEqual(['orders.read']);
      }
    });

    it('module without declared permissions yields explicit non-matching denial and cannot match caller permissions', () => {
      const noperm = createManifest({
        id: 'ru.krona.noperm',
        apiPrefix: '/api/v1/noperm',
        permissions: [],
      });
      const res = createModuleHost([noperm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const perm = host.requiredPermissionsFor('/api/v1/noperm/items');

        // Denial must be explicit (null) and never a valid permission string or magic string
        expect(perm).toBe(null);
        expect(typeof perm).not.toBe('string');

        // Even if caller possesses magic strings or wildcard tokens, handle must reject with 404 not_found
        const evilPermissions = [
          'ru.krona.noperm.:denied',
          'noperm.:denied',
          ':denied',
          'null',
          'undefined',
          '*',
          'admin',
        ];
        const outcome = host.handle('/api/v1/noperm/items', perm, evilPermissions);
        expect(isOk(outcome)).toBe(true);
        if (isOk(outcome)) {
          expect(outcome.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('path matching does not treat root / as matching all paths', () => {
      const mod = createManifest({
        id: 'ru.krona.sample',
        apiPrefix: '/api/v1/sample',
        permissions: ['sample.read'],
      });
      const res = createModuleHost([mod]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(host.requiredPermissionsFor('/')).toBeUndefined();
        const outcome = host.handle('/', undefined, []);
        if (isOk(outcome)) {
          expect(outcome.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        } else {
          expect(outcome.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('invokes resolveModuleRequest exactly once per handle call without retry on not_found', () => {
      const mod = createManifest({
        id: 'ru.krona.items',
        apiPrefix: '/api/v1/items',
        permissions: ['items.read'],
      });
      const res = createModuleHost([mod]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const spy = vi.spyOn(moduleRequestModule, 'resolveModuleRequest');

        try {
          spy.mockClear();
          const foundOutcome = host.handle('/api/v1/items/list', ['items.read'], ['items.read']);
          expect(isOk(foundOutcome)).toBe(true);
          expect(spy).toHaveBeenCalledTimes(1);

          spy.mockClear();
          const notFoundOutcome = host.handle('/api/v1/unknown/endpoint', ['items.read'], []);
          expect(isOk(notFoundOutcome)).toBe(true);
          expect(spy).toHaveBeenCalledTimes(1);
        } finally {
          spy.mockRestore();
        }
      }
    });
  });

  describe('module permissions require all declared permissions without sort-order bias (FND-API-24)', () => {
    it('module with a single declared permission keeps previous behavior: served with it, 404 without it', () => {
      const singlePerm = createManifest({
        id: 'ru.krona.single',
        apiPrefix: '/api/v1/single',
        permissions: ['single.read'],
      });
      const res = createModuleHost([singlePerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/single/action');
        expect(required).toEqual(['single.read']);
        expect(Object.isFrozen(required)).toBe(true);

        // Caller with the permission is served
        const grantedOutcome = host.handle('/api/v1/single/action', required, ['single.read']);
        expect(isOk(grantedOutcome)).toBe(true);
        if (isOk(grantedOutcome)) {
          expect(grantedOutcome.value).toEqual({
            kind: 'proceed',
            moduleId: 'ru.krona.single',
            rest: '/action',
          });
        }

        // Caller without the permission receives 404
        const deniedOutcome = host.handle('/api/v1/single/action', required, []);
        expect(isOk(deniedOutcome)).toBe(true);
        if (isOk(deniedOutcome)) {
          expect(deniedOutcome.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('module with two permissions returns frozen array of all declared permissions from requiredPermissionsFor', () => {
      const dualPerm = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
      });
      const res = createModuleHost([dualPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/users/profile');
        expect(Array.isArray(required)).toBe(true);
        expect(Object.isFrozen(required)).toBe(true);
        expect(required).toEqual(['users.read', 'users.write']);
      }
    });

    it('module with two permissions serves caller possessing BOTH permissions', () => {
      const dualPerm = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
      });
      const res = createModuleHost([dualPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/users/profile');
        const outcome = host.handle('/api/v1/users/profile', required, ['users.read', 'users.write']);
        expect(isOk(outcome)).toBe(true);
        if (isOk(outcome)) {
          expect(outcome.value).toEqual({
            kind: 'proceed',
            moduleId: 'ru.krona.users',
            rest: '/profile',
          });
        }
      }
    });

    it('module with two permissions returns 404 when caller possesses ONLY the first permission by alphabet', () => {
      const dualPerm = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
      });
      const res = createModuleHost([dualPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/users/profile');

        // Caller only has 'users.read' (lexicographically first)
        const outcome = host.handle('/api/v1/users/profile', required, ['users.read']);
        expect(isOk(outcome)).toBe(true);
        if (isOk(outcome)) {
          expect(outcome.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('module with two permissions returns 404 when caller possesses ONLY the second permission by alphabet', () => {
      const dualPerm = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
      });
      const res = createModuleHost([dualPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/users/profile');

        // Caller only has 'users.write' (lexicographically second)
        const outcome = host.handle('/api/v1/users/profile', required, ['users.write']);
        expect(isOk(outcome)).toBe(true);
        if (isOk(outcome)) {
          expect(outcome.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }
      }
    });

    it('order of permissions in manifest does not affect gating: reverse declaration order yields identical behavior', () => {
      const manifestNormal = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
      });
      const manifestReversed = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.write', 'users.read'],
      });

      const resNormal = createModuleHost([manifestNormal]);
      const resReversed = createModuleHost([manifestReversed]);
      expect(isOk(resNormal)).toBe(true);
      expect(isOk(resReversed)).toBe(true);

      if (isOk(resNormal) && isOk(resReversed)) {
        const hostNormal = resNormal.value;
        const hostReversed = resReversed.value;

        const reqNormal = hostNormal.requiredPermissionsFor('/api/v1/users/test');
        const reqReversed = hostReversed.requiredPermissionsFor('/api/v1/users/test');

        // Both require all permissions regardless of manifest order
        const callers = [
          { perms: ['users.read', 'users.write'], expectedKind: 'proceed' },
          { perms: ['users.write', 'users.read'], expectedKind: 'proceed' },
          { perms: ['users.read'], expectedKind: 'respond', expectedStatus: 404 },
          { perms: ['users.write'], expectedKind: 'respond', expectedStatus: 404 },
          { perms: [], expectedKind: 'respond', expectedStatus: 404 },
          { perms: ['other.permission'], expectedKind: 'respond', expectedStatus: 404 },
        ];

        for (const { perms, expectedKind, expectedStatus } of callers) {
          const outNormal = hostNormal.handle('/api/v1/users/test', reqNormal, perms);
          const outReversed = hostReversed.handle('/api/v1/users/test', reqReversed, perms);

          expect(isOk(outNormal)).toBe(true);
          expect(isOk(outReversed)).toBe(true);

          if (isOk(outNormal) && isOk(outReversed)) {
            expect(outNormal.value.kind).toBe(expectedKind);
            expect(outReversed.value.kind).toBe(expectedKind);
            if (expectedKind === 'respond' && outNormal.value.kind === 'respond' && outReversed.value.kind === 'respond') {
              expect(outNormal.value.statusCode).toBe(expectedStatus);
              expect(outReversed.value.statusCode).toBe(expectedStatus);
              expect(outNormal.value.body).toEqual({ status: 'not_found' });
              expect(outReversed.value.body).toEqual({ status: 'not_found' });
            } else if (expectedKind === 'proceed' && outNormal.value.kind === 'proceed' && outReversed.value.kind === 'proceed') {
              expect(outNormal.value.moduleId).toBe('ru.krona.users');
              expect(outReversed.value.moduleId).toBe('ru.krona.users');
              expect(outNormal.value.rest).toBe('/test');
              expect(outReversed.value.rest).toBe('/test');
            }
          }
        }
      }
    });

    it('module with three permissions requires ALL three, rejecting any two or one', () => {
      const triplePerm = createManifest({
        id: 'ru.krona.finance',
        apiPrefix: '/api/v1/finance',
        permissions: ['finance.audit', 'finance.read', 'finance.write'],
      });
      const res = createModuleHost([triplePerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/finance/reports');

        // All 3 granted -> proceed
        const outAll = host.handle('/api/v1/finance/reports', required, [
          'finance.audit',
          'finance.read',
          'finance.write',
        ]);
        expect(isOk(outAll)).toBe(true);
        if (isOk(outAll)) {
          expect(outAll.value).toEqual({
            kind: 'proceed',
            moduleId: 'ru.krona.finance',
            rest: '/reports',
          });
        }

        // Subsets of 2 -> all 404
        const subsetsOf2 = [
          ['finance.audit', 'finance.read'],
          ['finance.audit', 'finance.write'],
          ['finance.read', 'finance.write'],
        ];
        for (const subset of subsetsOf2) {
          const out = host.handle('/api/v1/finance/reports', required, subset);
          expect(isOk(out)).toBe(true);
          if (isOk(out)) {
            expect(out.value).toEqual({
              kind: 'respond',
              statusCode: 404,
              body: { status: 'not_found' },
            });
          }
        }

        // Single permissions -> all 404
        for (const single of ['finance.audit', 'finance.read', 'finance.write']) {
          const out = host.handle('/api/v1/finance/reports', required, [single]);
          expect(isOk(out)).toBe(true);
          if (isOk(out)) {
            expect(out.value).toEqual({
              kind: 'respond',
              statusCode: 404,
              body: { status: 'not_found' },
            });
          }
        }
      }
    });

    it('module without declared permissions returns null from requiredPermissionsFor and is not served', () => {
      const noPerm = createManifest({
        id: 'ru.krona.open',
        apiPrefix: '/api/v1/open',
        permissions: [],
      });
      const res = createModuleHost([noPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        const required = host.requiredPermissionsFor('/api/v1/open/items');
        expect(required).toBeNull();

        // Even with various caller permissions, 404 is returned
        const outcomes = [
          host.handle('/api/v1/open/items', required, []),
          host.handle('/api/v1/open/items', required, ['open.read', 'admin', '*']),
          host.handle('/api/v1/open/items', [], ['open.read']),
          host.handle('/api/v1/open/items', null, []),
        ];

        for (const outcome of outcomes) {
          expect(isOk(outcome)).toBe(true);
          if (isOk(outcome)) {
            expect(outcome.value).toEqual({
              kind: 'respond',
              statusCode: 404,
              body: { status: 'not_found' },
            });
          }
        }
      }
    });

    it('ModuleHost exposes single requiredPermissionsFor method and no requiredPermissionFor', () => {
      const dualPerm = createManifest({
        id: 'ru.krona.dual',
        apiPrefix: '/api/v1/dual',
        permissions: ['dual.alpha', 'dual.beta'],
      });
      const res = createModuleHost([dualPerm]);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        const host = res.value;
        expect(typeof host.requiredPermissionsFor).toBe('function');
        expect('requiredPermissionFor' in host).toBe(false);
        expect((host as Record<string, unknown>).requiredPermissionFor).toBeUndefined();
        expect(host.requiredPermissionsFor('/api/v1/dual/action')).toEqual(['dual.alpha', 'dual.beta']);
      }
    });
  });

  describe('eliminate second weaker path and implicit bypass (FND-API-29)', () => {
    it('call to handle without permissions set does not lead to service', () => {
      const manifest = createManifest({
        id: 'ru.krona.users',
        apiPrefix: '/api/v1/users',
        permissions: ['users.read', 'users.write'],
        state: 'enabled',
      });
      const hostRes = createModuleHost([manifest]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;
      const host = hostRes.value;

      // Call handle with undefined requiredPermissions and empty granted permissions
      const resUndefined = host.handle('/api/v1/users/public', undefined, []);
      if (isOk(resUndefined)) {
        expect(resUndefined.value.kind).not.toBe('proceed');
        expect(resUndefined.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      } else {
        expect(resUndefined.error).toBeInstanceOf(ValidationError);
      }

      // Call handle with undefined requiredPermissions even when caller has all module permissions
      const resWithPerms = host.handle('/api/v1/users/public', undefined, ['users.read', 'users.write']);
      if (isOk(resWithPerms)) {
        expect(resWithPerms.value.kind).not.toBe('proceed');
        expect(resWithPerms.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      } else {
        expect(resWithPerms.error).toBeInstanceOf(ValidationError);
      }
    });

    it('module without declared permissions is not served under ANY invocation mode', () => {
      const noPermManifest = createManifest({
        id: 'ru.krona.open',
        apiPrefix: '/api/v1/open',
        permissions: [],
        state: 'enabled',
      });
      const hostRes = createModuleHost([noPermManifest]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;
      const host = hostRes.value;

      const required = host.requiredPermissionsFor('/api/v1/open/items');
      expect(required).toBeNull();

      const callerPermOptions = [
        [],
        ['open.read'],
        ['*'],
        ['admin'],
        ['open.read', 'open.write'],
      ];

      for (const callerPerms of callerPermOptions) {
        // 1. handle with required from requiredPermissionsFor (null)
        const resReq = host.handle('/api/v1/open/items', required, callerPerms);
        expect(isOk(resReq)).toBe(true);
        if (isOk(resReq)) {
          expect(resReq.value.kind).not.toBe('proceed');
          expect(resReq.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }

        // 2. handle with empty array []
        const resEmpty = host.handle('/api/v1/open/items', [], callerPerms);
        expect(isOk(resEmpty)).toBe(true);
        if (isOk(resEmpty)) {
          expect(resEmpty.value.kind).not.toBe('proceed');
          expect(resEmpty.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        }

        // 3. handle with undefined
        const resUndef = host.handle('/api/v1/open/items', undefined, callerPerms);
        if (isOk(resUndef)) {
          expect(resUndef.value.kind).not.toBe('proceed');
          expect(resUndef.value).toEqual({
            kind: 'respond',
            statusCode: 404,
            body: { status: 'not_found' },
          });
        } else {
          expect(resUndef.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('caller with one permission out of two declared receives refusal via handle', () => {
      const dualManifest = createManifest({
        id: 'ru.krona.accounts',
        apiPrefix: '/api/v1/accounts',
        permissions: ['accounts.view', 'accounts.edit'],
        state: 'enabled',
      });
      const hostRes = createModuleHost([dualManifest]);
      expect(isOk(hostRes)).toBe(true);
      if (!isOk(hostRes)) return;
      const host = hostRes.value;

      const required = host.requiredPermissionsFor('/api/v1/accounts/1');
      expect(required).toEqual(['accounts.edit', 'accounts.view']);

      // Caller with only accounts.view
      const resOnlyView = host.handle('/api/v1/accounts/1', required, ['accounts.view']);
      expect(isOk(resOnlyView)).toBe(true);
      if (isOk(resOnlyView)) {
        expect(resOnlyView.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }

      // Caller with only accounts.edit
      const resOnlyEdit = host.handle('/api/v1/accounts/1', required, ['accounts.edit']);
      expect(isOk(resOnlyEdit)).toBe(true);
      if (isOk(resOnlyEdit)) {
        expect(resOnlyEdit.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }

      // Caller with neither
      const resNone = host.handle('/api/v1/accounts/1', required, []);
      expect(isOk(resNone)).toBe(true);
      if (isOk(resNone)) {
        expect(resNone.value).toEqual({
          kind: 'respond',
          statusCode: 404,
          body: { status: 'not_found' },
        });
      }

      // Caller with both succeeds
      const resBoth = host.handle('/api/v1/accounts/1', required, ['accounts.view', 'accounts.edit']);
      expect(isOk(resBoth)).toBe(true);
      if (isOk(resBoth)) {
        expect(resBoth.value).toEqual({
          kind: 'proceed',
          moduleId: 'ru.krona.accounts',
          rest: '/1',
        });
      }
    });
  });
});



