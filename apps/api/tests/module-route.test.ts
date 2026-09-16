import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  matchModuleRoute,
  type MountedModule,
  type ModuleRouteMatch,
} from '../src/module-route.js';

describe('matchModuleRoute unit tests (FND-API-1, FND-API-14)', () => {
  const staffModule: MountedModule = Object.freeze({
    id: 'ru.krona.staff',
    apiPrefix: '/api/v1/staff',
    state: 'enabled',
  });

  const billingModule: MountedModule = Object.freeze({
    id: 'ru.krona.billing',
    apiPrefix: '/api/v1/billing',
    state: 'enabled',
  });

  const disabledModule: MountedModule = Object.freeze({
    id: 'ru.krona.reports',
    apiPrefix: '/api/v1/reports',
    state: 'disabled',
  });

  const failedModule: MountedModule = Object.freeze({
    id: 'ru.krona.analytics',
    apiPrefix: '/api/v1/analytics',
    state: 'failed',
  });

  const installedModule: MountedModule = Object.freeze({
    id: 'ru.krona.audit',
    apiPrefix: '/api/v1/audit',
    state: 'installed',
  });

  describe('Surface and Result contract (Requirement 7)', () => {
    it('is exported as a function', () => {
      expect(typeof matchModuleRoute).toBe('function');
    });

    it('returns an Ok Result for valid arguments', () => {
      const result = matchModuleRoute('/api/v1/staff/employees', [staffModule]);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
    });

    it('never throws exceptions on malformed, unexpected, or non-string inputs', () => {
      expect(() => matchModuleRoute(undefined as unknown as string, [staffModule])).not.toThrow();
      expect(() => matchModuleRoute(null as unknown as string, [staffModule])).not.toThrow();
      expect(() => matchModuleRoute(123 as unknown as string, [staffModule])).not.toThrow();
      expect(() => matchModuleRoute({} as unknown as string, [staffModule])).not.toThrow();
      expect(() => matchModuleRoute('', [staffModule])).not.toThrow();
      expect(() => matchModuleRoute('/api/v1/staff', [])).not.toThrow();
    });

    it('returns ValidationError without reflecting raw invalid input in error fields', () => {
      const malicious = ['<script>alert("xss")</script>'] as unknown as string;
      const result = matchModuleRoute(malicious, [staffModule]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(JSON.stringify(result.error.details ?? {})).not.toContain('<script>');
      }
    });
  });

  describe('Requirement 1: Matching enabled module by prefix', () => {
    it('matches /api/v1/staff/employees -> kind: match, moduleId, rest: /employees', () => {
      const result = matchModuleRoute('/api/v1/staff/employees', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.staff',
          rest: '/employees',
        });
      }
    });

    it('matches nested subpaths correctly', () => {
      const result = matchModuleRoute('/api/v1/staff/departments/42/roles', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.staff',
          rest: '/departments/42/roles',
        });
      }
    });

    it('handles multiple modules and resolves the correct one', () => {
      const modules = [staffModule, billingModule, disabledModule];
      const staffResult = matchModuleRoute('/api/v1/staff/profile', modules);
      expect(isOk(staffResult)).toBe(true);
      if (staffResult.ok) {
        expect(staffResult.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.staff',
          rest: '/profile',
        });
      }

      const billingResult = matchModuleRoute('/api/v1/billing/invoices/10', modules);
      expect(isOk(billingResult)).toBe(true);
      if (billingResult.ok) {
        expect(billingResult.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.billing',
          rest: '/invoices/10',
        });
      }
    });
  });

  describe('Requirement 2: Exact prefix match and segment boundary enforcement', () => {
    it('matches exact prefix /api/v1/staff returning rest: "" or "/"', () => {
      const result = matchModuleRoute('/api/v1/staff', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.kind).toBe('match');
        if (result.value.kind === 'match') {
          expect(result.value.moduleId).toBe('ru.krona.staff');
          expect(['', '/']).toContain(result.value.rest);
        }
      }
    });

    it('matches prefix with trailing slash /api/v1/staff/ returning rest: "/" or ""', () => {
      const result = matchModuleRoute('/api/v1/staff/', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.kind).toBe('match');
        if (result.value.kind === 'match') {
          expect(result.value.moduleId).toBe('ru.krona.staff');
          expect(['/', '']).toContain(result.value.rest);
        }
      }
    });

    it('does NOT match when prefix is merely a substring / prefix of a segment (e.g. /api/v1/staffx)', () => {
      const result = matchModuleRoute('/api/v1/staffx', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('does NOT match /api/v1/staffx/... with subpaths', () => {
      const result = matchModuleRoute('/api/v1/staffx/sub', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('does NOT match hyphenated or underscored variants like /api/v1/staff-extra or /api/v1/staff_2', () => {
      for (const path of ['/api/v1/staff-extra', '/api/v1/staff_2', '/api/v1/staff-team/list']) {
        const result = matchModuleRoute(path, [staffModule]);
        expect(isOk(result), `expected ${path} to not match`).toBe(true);
        if (result.ok) {
          expect(result.value).toEqual<ModuleRouteMatch>({
            kind: 'none',
          });
        }
      }
    });

    it('does NOT match shorter prefixes like /api/v1/staf', () => {
      const result = matchModuleRoute('/api/v1/staf', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });
  });

  describe('Requirement 3: Module state availability resolution (FND-API-14)', () => {
    it('returns kind: unavailable with statusCode 503 and reason module_disabled when module is disabled', () => {
      const result = matchModuleRoute('/api/v1/reports/summary', [disabledModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
          statusCode: 503,
          reason: 'module_disabled',
        });
      }
    });

    it('returns kind: unavailable for exact match on disabled module prefix', () => {
      const result = matchModuleRoute('/api/v1/reports', [disabledModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.reports',
          statusCode: 503,
          reason: 'module_disabled',
        });
      }
    });

    it('returns kind: unavailable with statusCode 503 and reason module_failed when module is failed', () => {
      const result = matchModuleRoute('/api/v1/analytics/metrics', [failedModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.analytics',
          statusCode: 503,
          reason: 'module_failed',
        });
      }
    });

    it('distinguishes failed reason from disabled reason strictly', () => {
      const resDisabled = matchModuleRoute('/api/v1/reports', [disabledModule]);
      const resFailed = matchModuleRoute('/api/v1/analytics', [failedModule]);
      expect(isOk(resDisabled)).toBe(true);
      expect(isOk(resFailed)).toBe(true);
      if (resDisabled.ok && resFailed.ok) {
        expect(resDisabled.value.kind).toBe('unavailable');
        expect(resFailed.value.kind).toBe('unavailable');
        if (resDisabled.value.kind === 'unavailable' && resFailed.value.kind === 'unavailable') {
          expect(resDisabled.value.reason).toBe('module_disabled');
          expect(resFailed.value.reason).toBe('module_failed');
          expect(resDisabled.value.reason).not.toBe(resFailed.value.reason);
        }
      }
    });

    it('returns kind: none for installed module (identical to missing route externally, 404)', () => {
      const resultInstalled = matchModuleRoute('/api/v1/audit/logs', [installedModule]);
      expect(isOk(resultInstalled)).toBe(true);
      if (resultInstalled.ok) {
        expect(resultInstalled.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }

      const resultExact = matchModuleRoute('/api/v1/audit', [installedModule]);
      expect(isOk(resultExact)).toBe(true);
      if (resultExact.ok) {
        expect(resultExact.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }

      const resultMissing = matchModuleRoute('/api/v1/nonexistent', [installedModule]);
      expect(isOk(resultMissing)).toBe(true);
      if (resultMissing.ok) {
        expect(resultInstalled.value).toEqual(resultMissing.value);
      }
    });

    it('returns match for enabled module and does not leak reason on match', () => {
      const result = matchModuleRoute('/api/v1/staff/profile', [staffModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.staff',
          rest: '/profile',
        });
        expect('reason' in result.value).toBe(false);
      }
    });

    it('does not return match or leak routes for unavailable modules in mixed array', () => {
      const result = matchModuleRoute('/api/v1/reports/pdf', [staffModule, disabledModule, failedModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.kind).toBe('unavailable');
        if (result.value.kind === 'unavailable') {
          expect(result.value.moduleId).toBe('ru.krona.reports');
          expect(result.value.statusCode).toBe(503);
          expect(result.value.reason).toBe('module_disabled');
        }
      }
    });
  });

  describe('Requirement 4: No matching prefix -> kind: none', () => {
    it('returns kind: none when modules list is empty', () => {
      const result = matchModuleRoute('/api/v1/staff/employees', []);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('returns kind: none when no module prefix matches the path', () => {
      const result = matchModuleRoute('/api/v1/unregistered/path', [staffModule, billingModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('returns kind: none for root / when no module mounts at root', () => {
      const result = matchModuleRoute('/', [staffModule, billingModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('returns kind: none for health / ready standard endpoints', () => {
      expect(matchModuleRoute('/health', [staffModule])).toEqual({ ok: true, value: { kind: 'none' } });
      expect(matchModuleRoute('/ready', [staffModule])).toEqual({ ok: true, value: { kind: 'none' } });
    });
  });

  describe('Requirement 5: Overlapping prefixes - longest prefix wins (specificity)', () => {
    const rootMod: MountedModule = {
      id: 'ru.krona.org',
      apiPrefix: '/api/v1/org',
      state: 'enabled',
    };
    const deptMod: MountedModule = {
      id: 'ru.krona.org.departments',
      apiPrefix: '/api/v1/org/departments',
      state: 'enabled',
    };
    const hrMod: MountedModule = {
      id: 'ru.krona.org.departments.hr',
      apiPrefix: '/api/v1/org/departments/hr',
      state: 'enabled',
    };

    it('picks the most specific (longest) matching prefix', () => {
      const modules = [rootMod, deptMod, hrMod];

      const resHr = matchModuleRoute('/api/v1/org/departments/hr/employees', modules);
      expect(isOk(resHr)).toBe(true);
      if (resHr.ok) {
        expect(resHr.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.org.departments.hr',
          rest: '/employees',
        });
      }

      const resDept = matchModuleRoute('/api/v1/org/departments/finance', modules);
      expect(isOk(resDept)).toBe(true);
      if (resDept.ok) {
        expect(resDept.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.org.departments',
          rest: '/finance',
        });
      }

      const resOrg = matchModuleRoute('/api/v1/org/settings', modules);
      expect(isOk(resOrg)).toBe(true);
      if (resOrg.ok) {
        expect(resOrg.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.org',
          rest: '/settings',
        });
      }
    });

    it('is order-independent in module array', () => {
      const perm1 = [rootMod, deptMod, hrMod];
      const perm2 = [hrMod, deptMod, rootMod];
      const perm3 = [deptMod, hrMod, rootMod];

      for (const mods of [perm1, perm2, perm3]) {
        const res = matchModuleRoute('/api/v1/org/departments/hr/roles', mods);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<ModuleRouteMatch>({
            kind: 'match',
            moduleId: 'ru.krona.org.departments.hr',
            rest: '/roles',
          });
        }
      }
    });

    it('returns kind: unavailable when the longest matching module is disabled even if shorter parent is enabled', () => {
      const disabledDeptMod: MountedModule = {
        id: 'ru.krona.org.departments',
        apiPrefix: '/api/v1/org/departments',
        state: 'disabled',
      };
      const modules = [rootMod, disabledDeptMod];

      const res = matchModuleRoute('/api/v1/org/departments/it', modules);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.org.departments',
          statusCode: 503,
          reason: 'module_disabled',
        });
      }
    });

    it('returns kind: unavailable when the longest matching module is failed even if shorter parent is enabled', () => {
      const failedDeptMod: MountedModule = {
        id: 'ru.krona.org.departments',
        apiPrefix: '/api/v1/org/departments',
        state: 'failed',
      };
      const modules = [rootMod, failedDeptMod];

      const res = matchModuleRoute('/api/v1/org/departments/it', modules);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.org.departments',
          statusCode: 503,
          reason: 'module_failed',
        });
      }
    });

    it('returns kind: none when the longest matching module is installed (hidden, 404)', () => {
      const installedDeptMod: MountedModule = {
        id: 'ru.krona.org.departments',
        apiPrefix: '/api/v1/org/departments',
        state: 'installed',
      };
      const modules = [rootMod, installedDeptMod];

      const res = matchModuleRoute('/api/v1/org/departments/it', modules);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<ModuleRouteMatch>({
          kind: 'none',
        });
      }
    });

    it('returns match when child is enabled even if parent is disabled', () => {
      const disabledRootMod: MountedModule = {
        id: 'ru.krona.org',
        apiPrefix: '/api/v1/org',
        state: 'disabled',
      };
      const modules = [disabledRootMod, deptMod];

      const res = matchModuleRoute('/api/v1/org/departments/it', modules);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<ModuleRouteMatch>({
          kind: 'match',
          moduleId: 'ru.krona.org.departments',
          rest: '/it',
        });
      }

      const resParent = matchModuleRoute('/api/v1/org/other', modules);
      expect(isOk(resParent)).toBe(true);
      if (resParent.ok) {
        expect(resParent.value).toEqual<ModuleRouteMatch>({
          kind: 'unavailable',
          moduleId: 'ru.krona.org',
          statusCode: 503,
          reason: 'module_disabled',
        });
      }
    });
  });

  describe('Requirement 6: Validation errors for pathname and duplicate prefixes', () => {
    it('returns ValidationError with field: "path", reason: "invalid_path" for empty pathname', () => {
      const result = matchModuleRoute('', [staffModule]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toMatchObject({
          field: 'path',
          reason: 'invalid_path',
        });
      }
    });

    it('returns ValidationError for non-string pathnames', () => {
      const invalidPaths = [
        null,
        undefined,
        123,
        true,
        {},
        [],
      ] as unknown as string[];

      for (const invalid of invalidPaths) {
        const result = matchModuleRoute(invalid, [staffModule]);
        expect(isErr(result), `expected ${String(invalid)} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'path',
            reason: 'invalid_path',
          });
        }
      }
    });

    it('returns ValidationError with reason: "duplicate_prefix" when multiple modules share apiPrefix', () => {
      const dup1: MountedModule = {
        id: 'ru.krona.staff.one',
        apiPrefix: '/api/v1/staff',
        state: 'enabled',
      };
      const dup2: MountedModule = {
        id: 'ru.krona.staff.two',
        apiPrefix: '/api/v1/staff',
        state: 'disabled',
      };

      const result = matchModuleRoute('/api/v1/staff/employees', [dup1, dup2]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_prefix',
        });
      }
    });

    it('detects duplicate apiPrefix even when pathname does not match the duplicate prefix', () => {
      const dup1: MountedModule = {
        id: 'ru.krona.staff.one',
        apiPrefix: '/api/v1/staff',
        state: 'enabled',
      };
      const dup2: MountedModule = {
        id: 'ru.krona.staff.two',
        apiPrefix: '/api/v1/staff',
        state: 'enabled',
      };

      const result = matchModuleRoute('/api/v1/unrelated', [dup1, dup2]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_prefix',
        });
      }
    });
  });

  describe('Readonly and immutability', () => {
    it('accepts frozen modules array and does not mutate it', () => {
      const modules: readonly MountedModule[] = Object.freeze([
        Object.freeze({ id: 'mod1', apiPrefix: '/api/v1/m1', state: 'enabled' }),
        Object.freeze({ id: 'mod2', apiPrefix: '/api/v1/m2', state: 'disabled' }),
      ]);

      expect(() => matchModuleRoute('/api/v1/m1/test', modules)).not.toThrow();
    });
  });
});
