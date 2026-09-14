import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleUninstallPlan,
  type ModuleUninstallPlan,
  type UninstallImpact,
} from '../src/module-uninstall-plan.js';
import { MODULE_ID_RE, type ModulePermissionRegistry } from '../src/module-permissions.js';
import { type ModuleMountTable } from '../src/module-mount.js';
import { type ModuleEventRoutes } from '../src/module-events.js';

interface TestModuleMount {
  readonly id: string;
  readonly apiPrefix?: string;
  readonly state?: 'installed' | 'enabled' | 'disabled' | 'failed';
}

function createTestTable(modules: readonly TestModuleMount[] = []): ModuleMountTable {
  return Object.freeze({
    modules: Object.freeze(
      modules.map((m) =>
        Object.freeze({
          id: m.id,
          apiPrefix: m.apiPrefix ?? `/api/v1/${m.id.split('.').pop()}`,
          state: m.state ?? 'enabled',
        }),
      ),
    ),
  });
}

function createTestRegistry(
  permissions: readonly { readonly permission: string; readonly moduleId: string }[] = [],
): ModulePermissionRegistry {
  return Object.freeze({
    permissions: Object.freeze(
      permissions.map((p) =>
        Object.freeze({
          permission: p.permission,
          moduleId: p.moduleId,
        }),
      ),
    ),
  });
}

function createTestEventRoutes(
  routes: readonly {
    readonly event: string;
    readonly emittedBy: string;
    readonly consumedBy?: readonly string[];
  }[] = [],
  danglingConsumed: readonly string[] = [],
): ModuleEventRoutes {
  return Object.freeze({
    routes: Object.freeze(
      routes.map((r) =>
        Object.freeze({
          event: r.event,
          emittedBy: r.emittedBy,
          consumedBy: Object.freeze(r.consumedBy ? [...r.consumedBy] : []),
        }),
      ),
    ),
    danglingConsumed: Object.freeze([...danglingConsumed]),
  });
}

function createValidManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.inventory',
    name: 'Инвентарь',
    dependencies: ['ru.krona.core'],
    permissions: ['inventory.item.read'],
    entities: ['InventoryItem'],
    ...overrides,
  };
}

describe('buildModuleUninstallPlan (FND-API-18)', () => {
  describe('Surface and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleUninstallPlan).toBe('function');
    });

    it('returns an Ok Result with ModuleUninstallPlan when module is not installed', () => {
      const result = buildModuleUninstallPlan(
        'ru.krona.billing',
        createTestTable([]),
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleUninstallPlan>({
          moduleId: 'ru.krona.billing',
          impacts: [],
          safe: true,
          notInstalled: true,
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      const badValues: unknown[] = [
        undefined,
        null,
        0,
        1,
        -1,
        NaN,
        Infinity,
        '',
        'bad',
        true,
        false,
        Symbol('test'),
        100n,
        () => {},
        [],
        {},
      ];

      for (const val of badValues) {
        expect(() =>
          buildModuleUninstallPlan(
            val,
            val as unknown as ModuleMountTable,
            val as unknown as ModulePermissionRegistry,
            val as unknown as ModuleEventRoutes,
            val as unknown as readonly unknown[],
          ),
        ).not.toThrow();
      }

      const cyclicObj: Record<string, unknown> = {};
      cyclicObj.self = cyclicObj;

      expect(() =>
        buildModuleUninstallPlan(
          'ru.krona.billing',
          cyclicObj as unknown as ModuleMountTable,
          createTestRegistry([]),
          createTestEventRoutes([]),
          [],
        ),
      ).not.toThrow();

      expect(() =>
        buildModuleUninstallPlan(
          'ru.krona.billing',
          createTestTable([]),
          cyclicObj as unknown as ModulePermissionRegistry,
          createTestEventRoutes([]),
          [],
        ),
      ).not.toThrow();

      expect(() =>
        buildModuleUninstallPlan(
          'ru.krona.billing',
          createTestTable([]),
          createTestRegistry([]),
          cyclicObj as unknown as ModuleEventRoutes,
          [],
        ),
      ).not.toThrow();

      expect(() =>
        buildModuleUninstallPlan(
          'ru.krona.billing',
          createTestTable([]),
          createTestRegistry([]),
          createTestEventRoutes([]),
          [cyclicObj],
        ),
      ).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields', () => {
      const secret = 'SUPER_SECRET_RAW_TOKEN_999';
      const result = buildModuleUninstallPlan(
        secret,
        createTestTable([]),
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const detailsJson = JSON.stringify(result.error.details ?? {});
        expect(detailsJson).not.toContain(secret);
        expect(result.error.message).not.toContain(secret);
      }
    });

    it('ensures ValidationError details contain strictly field and reason', () => {
      const result = buildModuleUninstallPlan(
        'invalid-id',
        createTestTable([]),
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const keys = Object.keys(result.error.details ?? {}).sort();
        expect(keys).toEqual(['field', 'reason']);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });
  });

  describe('Step 0: Single declaration of MODULE_ID_RE across apps/api/src', () => {
    it('MODULE_ID_RE is defined in module-permissions.ts and imported by module-uninstall-plan', () => {
      expect(MODULE_ID_RE).toBeInstanceOf(RegExp);
      expect(MODULE_ID_RE.test('ru.krona.billing')).toBe(true);
      expect(MODULE_ID_RE.test('com.example.invalid')).toBe(false);

      const __filename = fileURLToPath(import.meta.url);
      const __dirname = path.dirname(__filename);
      const filePath = path.resolve(__dirname, '../src/module-uninstall-plan.ts');
      const content = fs.readFileSync(filePath, 'utf8');

      expect(content).not.toMatch(/const\s+MODULE_ID_RE\s*=/);
      expect(content).toMatch(/MODULE_ID_RE/);
    });
  });

  describe('Requirement 1: moduleId validation', () => {
    const nonStringModuleIds: unknown[] = [
      null,
      undefined,
      123,
      0,
      -1,
      NaN,
      true,
      false,
      Symbol('mod'),
      10n,
      {},
      [],
      () => {},
    ];

    it.each(nonStringModuleIds)(
      'rejects non-string moduleId (%s) with { field: "moduleId", reason: "invalid_id" }',
      (val) => {
        const result = buildModuleUninstallPlan(
          val,
          createTestTable([]),
          createTestRegistry([]),
          createTestEventRoutes([]),
          [],
        );
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      },
    );

    const invalidStringModuleIds: string[] = [
      '',
      '   ',
      'billing',
      'krona.billing',
      'ru.krona',
      'ru.krona.',
      '.ru.krona.billing',
      'ru.krona..billing',
      'ru.krona.Billing',
      'ru.krona.billing_orders',
      'ru.krona.billing-orders',
      'com.krona.billing',
      'org.krona.billing',
    ];

    it.each(invalidStringModuleIds)(
      'rejects invalid format string moduleId (%s) with { field: "moduleId", reason: "invalid_id" }',
      (val) => {
        const result = buildModuleUninstallPlan(
          val,
          createTestTable([]),
          createTestRegistry([]),
          createTestEventRoutes([]),
          [],
        );
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      },
    );

    it('accepts valid reverse-DNS moduleId', () => {
      const result = buildModuleUninstallPlan(
        'ru.krona.billing.sub',
        createTestTable([]),
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.moduleId).toBe('ru.krona.billing.sub');
      }
    });
  });

  describe('Requirement 2: Structure validation (table, registry, eventRoutes, manifests)', () => {
    describe('table validation', () => {
      const invalidTables: unknown[] = [
        null,
        undefined,
        123,
        'table',
        true,
        false,
        [],
        {},
        { modules: null },
        { modules: 123 },
        { modules: 'not-array' },
        { modules: {} },
        { modules: true },
      ];

      it.each(invalidTables)(
        'rejects invalid table (%s) with { field: "table", reason: "invalid_type" }',
        (invalidTable) => {
          const result = buildModuleUninstallPlan(
            'ru.krona.billing',
            invalidTable as unknown as ModuleMountTable,
            createTestRegistry([]),
            createTestEventRoutes([]),
            [],
          );
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'table',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('registry validation', () => {
      const invalidRegistries: unknown[] = [
        null,
        undefined,
        123,
        'registry',
        true,
        false,
        [],
        {},
        { permissions: null },
        { permissions: 123 },
        { permissions: 'not-array' },
        { permissions: {} },
        { permissions: true },
      ];

      it.each(invalidRegistries)(
        'rejects invalid registry (%s) with { field: "registry", reason: "invalid_type" }',
        (invalidRegistry) => {
          const result = buildModuleUninstallPlan(
            'ru.krona.billing',
            createTestTable([]),
            invalidRegistry as unknown as ModulePermissionRegistry,
            createTestEventRoutes([]),
            [],
          );
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'registry',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('eventRoutes validation', () => {
      const invalidEventRoutes: unknown[] = [
        null,
        undefined,
        123,
        'eventRoutes',
        true,
        false,
        [],
        {},
        { routes: null, danglingConsumed: [] },
        { routes: 123, danglingConsumed: [] },
        { routes: 'not-array', danglingConsumed: [] },
        { routes: {}, danglingConsumed: [] },
        { routes: [], danglingConsumed: null },
        { routes: [], danglingConsumed: 123 },
        { routes: [], danglingConsumed: 'not-array' },
        { routes: [], danglingConsumed: {} },
      ];

      it.each(invalidEventRoutes)(
        'rejects invalid eventRoutes (%s) with { field: "eventRoutes", reason: "invalid_type" }',
        (invalidRoutes) => {
          const result = buildModuleUninstallPlan(
            'ru.krona.billing',
            createTestTable([]),
            createTestRegistry([]),
            invalidRoutes as unknown as ModuleEventRoutes,
            [],
          );
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'eventRoutes',
              reason: 'invalid_type',
            });
          }
        },
      );
    });

    describe('manifests validation', () => {
      const invalidManifestsInputs: unknown[] = [
        null,
        undefined,
        123,
        'manifests',
        true,
        false,
        {},
        { length: 0 },
      ];

      it.each(invalidManifestsInputs)(
        'rejects non-array manifests (%s) with { field: "manifests", reason: "invalid_type" }',
        (invalidInput) => {
          const result = buildModuleUninstallPlan(
            'ru.krona.billing',
            createTestTable([]),
            createTestRegistry([]),
            createTestEventRoutes([]),
            invalidInput as unknown as readonly unknown[],
          );
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'manifests',
              reason: 'invalid_type',
            });
          }
        },
      );

      const invalidManifestElements: unknown[] = [
        null,
        undefined,
        123,
        'manifest',
        true,
        {},
        [],
        { id: 'ru.krona.bad' },
        { id: 'not-dns', name: 'Valid', dependencies: [], permissions: [], entities: [] },
        { id: 'ru.krona.bad', name: '', dependencies: [], permissions: [], entities: [] },
        { id: 'ru.krona.bad', name: 'Bad', dependencies: null, permissions: [], entities: [] },
        { id: 'ru.krona.bad', name: 'Bad', dependencies: [], permissions: null, entities: [] },
        { id: 'ru.krona.bad', name: 'Bad', dependencies: [], permissions: [], entities: null },
      ];

      it.each(invalidManifestElements)(
        'rejects invalid manifest item in array with { field: "manifests", reason: "invalid_manifest" }',
        (invalidElement) => {
          const result = buildModuleUninstallPlan(
            'ru.krona.billing',
            createTestTable([]),
            createTestRegistry([]),
            createTestEventRoutes([]),
            [invalidElement],
          );
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details).toEqual({
              field: 'manifests',
              reason: 'invalid_manifest',
            });
          }
        },
      );

      it('accepts empty array [] of manifests', () => {
        const result = buildModuleUninstallPlan(
          'ru.krona.billing',
          createTestTable([]),
          createTestRegistry([]),
          createTestEventRoutes([]),
          [],
        );
        expect(isOk(result)).toBe(true);
      });

      it('accepts array of valid manifests', () => {
        const result = buildModuleUninstallPlan(
          'ru.krona.billing',
          createTestTable([]),
          createTestRegistry([]),
          createTestEventRoutes([]),
          [createValidManifest()],
        );
        expect(isOk(result)).toBe(true);
      });
    });
  });

  describe('Requirement 3: Module not installed in table', () => {
    it('returns notInstalled: true, impacts: [], safe: true when module is not in table', () => {
      const table = createTestTable([
        { id: 'ru.krona.auth', apiPrefix: '/api/v1/auth' },
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([
        { permission: 'billing.invoice.read', moduleId: 'ru.krona.billing' },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'billing.invoice_created',
          emittedBy: 'ru.krona.billing',
          consumedBy: ['ru.krona.staff'],
        },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.orders',
          dependencies: ['ru.krona.billing'],
        }),
      ];

      const result = buildModuleUninstallPlan(
        'ru.krona.billing',
        table,
        registry,
        eventRoutes,
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleUninstallPlan>({
          moduleId: 'ru.krona.billing',
          impacts: [],
          safe: true,
          notInstalled: true,
        });
      }
    });

    it('returns notInstalled: false when module is present in table', () => {
      const table = createTestTable([
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/billing' },
      ]);
      const result = buildModuleUninstallPlan(
        'ru.krona.billing',
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.notInstalled).toBe(false);
      }
    });
  });

  describe('Requirement 4: The 4 Impact Kinds computed individually', () => {
    const targetModule = 'ru.krona.billing';

    it('computes dependent_modules alone when other impacts are zero', () => {
      // Table has only target module (1 route), so routes_removed will be 1 unless we test dependent_modules
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/billing' },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.orders',
          dependencies: ['ru.krona.billing', 'ru.krona.core'],
        }),
        createValidManifest({
          id: 'ru.krona.reports',
          dependencies: ['ru.krona.billing'],
        }),
        createValidManifest({
          id: 'ru.krona.unrelated',
          dependencies: ['ru.krona.core'],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.notInstalled).toBe(false);
        expect(result.value.safe).toBe(false);
        const depImpact = result.value.impacts.find((i) => i.kind === 'dependent_modules');
        expect(depImpact).toEqual({ kind: 'dependent_modules', count: 2 });
      }
    });

    it('computes permissions_revoked alone', () => {
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/billing' },
      ]);
      const registry = createTestRegistry([
        { permission: 'billing.read', moduleId: targetModule },
        { permission: 'billing.write', moduleId: targetModule },
        { permission: 'billing.manage', moduleId: targetModule },
        { permission: 'staff.view', moduleId: 'ru.krona.staff' },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const permImpact = result.value.impacts.find((i) => i.kind === 'permissions_revoked');
        expect(permImpact).toEqual({ kind: 'permissions_revoked', count: 3 });
      }
    });

    it('computes events_orphaned alone', () => {
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/billing' },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'billing.invoice_created',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.staff', 'ru.krona.crm'],
        },
        {
          event: 'billing.payment_received',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.analytics'],
        },
        {
          event: 'staff.hired',
          emittedBy: 'ru.krona.staff',
          consumedBy: [targetModule],
        },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        eventRoutes,
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const eventImpact = result.value.impacts.find((i) => i.kind === 'events_orphaned');
        expect(eventImpact).toEqual({ kind: 'events_orphaned', count: 2 });
      }
    });

    it('computes routes_removed alone', () => {
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/billing' },
        { id: 'ru.krona.other', apiPrefix: '/api/v1/other' },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.impacts).toEqual<UninstallImpact[]>([
          { kind: 'routes_removed', count: 1 },
        ]);
        expect(result.value.safe).toBe(true);
      }
    });

    it('computes multiple routes_removed if module has multiple mount entries', () => {
      const table = Object.freeze({
        modules: Object.freeze([
          Object.freeze({ id: targetModule, apiPrefix: '/api/v1/billing', state: 'enabled' as const }),
          Object.freeze({ id: targetModule, apiPrefix: '/api/v1/billing/internal', state: 'enabled' as const }),
          Object.freeze({ id: 'ru.krona.other', apiPrefix: '/api/v1/other', state: 'enabled' as const }),
        ]),
      });

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const routeImpact = result.value.impacts.find((i) => i.kind === 'routes_removed');
        expect(routeImpact).toEqual({ kind: 'routes_removed', count: 2 });
      }
    });
  });

  describe('Requirement 4: Zero-count impact kinds are completely excluded from impacts', () => {
    it('omits dependent_modules, permissions_revoked, and events_orphaned when counts are 0', () => {
      const table = createTestTable([
        { id: 'ru.krona.standalone', apiPrefix: '/api/v1/standalone' },
      ]);

      const result = buildModuleUninstallPlan(
        'ru.krona.standalone',
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const kinds = result.value.impacts.map((i) => i.kind);
        expect(kinds).toEqual(['routes_removed']);
        expect(kinds).not.toContain('dependent_modules');
        expect(kinds).not.toContain('permissions_revoked');
        expect(kinds).not.toContain('events_orphaned');
      }
    });

    it('never contains any impact with count 0 or negative count', () => {
      const table = createTestTable([
        { id: 'ru.krona.mod', apiPrefix: '/api/v1/mod' },
      ]);
      const registry = createTestRegistry([
        { permission: 'mod.access', moduleId: 'ru.krona.mod' },
      ]);

      const result = buildModuleUninstallPlan(
        'ru.krona.mod',
        table,
        registry,
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        for (const impact of result.value.impacts) {
          expect(impact.count).toBeGreaterThan(0);
        }
      }
    });
  });

  describe('Gate requirement: optionalDependencies do NOT make a module dependent', () => {
    it('does not count optionalDependencies towards dependent_modules and keeps safe: true', () => {
      const targetModule = 'ru.krona.storage';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/storage' },
        { id: 'ru.krona.documents', apiPrefix: '/api/v1/documents' },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.documents',
          dependencies: ['ru.krona.core'],
          optionalDependencies: ['ru.krona.storage'],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const depImpact = result.value.impacts.find((i) => i.kind === 'dependent_modules');
        expect(depImpact).toBeUndefined();
        expect(result.value.safe).toBe(true);
      }
    });

    it('distinguishes between hard dependencies and optional dependencies across multiple manifests', () => {
      const targetModule = 'ru.krona.cache';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/cache' },
      ]);
      const manifests = [
        // Module 1 only has optional dependency -> NOT counted
        createValidManifest({
          id: 'ru.krona.mod1',
          dependencies: ['ru.krona.core'],
          optionalDependencies: [targetModule],
        }),
        // Module 2 has hard dependency -> COUNTED
        createValidManifest({
          id: 'ru.krona.mod2',
          dependencies: [targetModule],
          optionalDependencies: [],
        }),
        // Module 3 has both hard and optional dependency on target -> COUNTED once
        createValidManifest({
          id: 'ru.krona.mod3',
          dependencies: [targetModule],
          optionalDependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const depImpact = result.value.impacts.find((i) => i.kind === 'dependent_modules');
        expect(depImpact).toEqual({ kind: 'dependent_modules', count: 2 });
        expect(result.value.safe).toBe(false);
      }
    });
  });

  describe('Gate requirement: event without consumers is NOT orphaned', () => {
    it('does not count emitted events with empty consumedBy as orphaned', () => {
      const targetModule = 'ru.krona.notifications';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/notifications' },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'notifications.sent',
          emittedBy: targetModule,
          consumedBy: [],
        },
        {
          event: 'notifications.queued',
          emittedBy: targetModule,
          consumedBy: [],
        },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        eventRoutes,
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const eventImpact = result.value.impacts.find((i) => i.kind === 'events_orphaned');
        expect(eventImpact).toBeUndefined();
      }
    });

    it('only counts events with at least one active consumer as orphaned', () => {
      const targetModule = 'ru.krona.notifications';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/notifications' },
      ]);
      const eventRoutes = createTestEventRoutes([
        // Consumed by an external module -> orphaned
        {
          event: 'notifications.sent',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.audit'],
        },
        // Consumed by no one -> NOT orphaned
        {
          event: 'notifications.debug',
          emittedBy: targetModule,
          consumedBy: [],
        },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        eventRoutes,
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const eventImpact = result.value.impacts.find((i) => i.kind === 'events_orphaned');
        expect(eventImpact).toEqual({ kind: 'events_orphaned', count: 1 });
      }
    });
  });

  describe('Requirement 5: safe logic', () => {
    it('safe is true when dependent_modules is 0 even if permissions, events, and routes exist', () => {
      const targetModule = 'ru.krona.service';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/service' },
      ]);
      const registry = createTestRegistry([
        { permission: 'service.manage', moduleId: targetModule },
        { permission: 'service.view', moduleId: targetModule },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'service.alert',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.ops'],
        },
      ]);

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        eventRoutes,
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.safe).toBe(true);
        expect(result.value.impacts).toHaveLength(3); // events_orphaned, permissions_revoked, routes_removed
      }
    });

    it('safe is false when at least one dependent module exists', () => {
      const targetModule = 'ru.krona.coreext';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/core-ext' },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.consumer',
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.safe).toBe(false);
      }
    });

    it('module depending on itself does not make safe false', () => {
      const targetModule = 'ru.krona.selfref';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/self-ref' },
      ]);
      const manifests = [
        createValidManifest({
          id: targetModule,
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.safe).toBe(true);
        const depImpact = result.value.impacts.find((i) => i.kind === 'dependent_modules');
        expect(depImpact).toBeUndefined();
      }
    });
  });

  describe('Requirement 6: Information hiding (impacts contains only kind and count, no names)', () => {
    it('strictly restricts impact properties to kind and count without leaking entity names', () => {
      const targetModule = 'ru.krona.crm';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/crm' },
      ]);
      const registry = createTestRegistry([
        { permission: 'crm.customer.manage', moduleId: targetModule },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'crm.deal_closed',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.analytics'],
        },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.billing',
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        eventRoutes,
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.impacts.length).toBe(4);
        for (const impact of result.value.impacts) {
          const keys = Object.keys(impact).sort();
          expect(keys).toEqual(['count', 'kind']);

          const json = JSON.stringify(impact);
          expect(json).not.toContain('crm.customer.manage');
          expect(json).not.toContain('crm.deal_closed');
          expect(json).not.toContain('/api/v1/crm');
          expect(json).not.toContain('ru.krona.billing');
          expect(json).not.toContain('ru.krona.analytics');
        }
      }
    });
  });

  describe('Requirement 7: Sorting of impacts by kind ascending (< and > operators)', () => {
    it('sorts all 4 impacts in strict lexicographical order: dependent_modules, events_orphaned, permissions_revoked, routes_removed', () => {
      const targetModule = 'ru.krona.coreplugin';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/plugin' },
      ]);
      const registry = createTestRegistry([
        { permission: 'plugin.execute', moduleId: targetModule },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'plugin.triggered',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.host'],
        },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.consumer',
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        eventRoutes,
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const kinds = result.value.impacts.map((i) => i.kind);
        expect(kinds).toEqual([
          'dependent_modules',
          'events_orphaned',
          'permissions_revoked',
          'routes_removed',
        ]);
      }
    });

    it('order does not depend on order of items in input collections', () => {
      const targetModule = 'ru.krona.fullmod';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/full' },
      ]);
      // Reverse order of permissions, events, manifests
      const registry = createTestRegistry([
        { permission: 'full.z', moduleId: targetModule },
        { permission: 'full.a', moduleId: targetModule },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'full.z_event',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.other'],
        },
        {
          event: 'full.a_event',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.other'],
        },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.zconsumer',
          dependencies: [targetModule],
        }),
        createValidManifest({
          id: 'ru.krona.aconsumer',
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        eventRoutes,
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const kinds = result.value.impacts.map((i) => i.kind);
        expect(kinds).toEqual([
          'dependent_modules',
          'events_orphaned',
          'permissions_revoked',
          'routes_removed',
        ]);
      }
    });
  });

  describe('Requirement 8: Purity, immutability, and host environment independence', () => {
    it('does not mutate input table, registry, eventRoutes, or manifests', () => {
      const targetModule = 'ru.krona.puretest';
      const originalTable = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/pure' },
      ]);
      const originalRegistry = createTestRegistry([
        { permission: 'pure.test', moduleId: targetModule },
      ]);
      const originalEventRoutes = createTestEventRoutes([
        {
          event: 'pure.event',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.other'],
        },
      ]);
      const manifest1 = createValidManifest({
        id: 'ru.krona.dep',
        dependencies: [targetModule],
      });
      Object.freeze(manifest1);
      const originalManifests = Object.freeze([manifest1]);

      const tableSnapshot = JSON.stringify(originalTable);
      const registrySnapshot = JSON.stringify(originalRegistry);
      const routesSnapshot = JSON.stringify(originalEventRoutes);
      const manifestsSnapshot = JSON.stringify(originalManifests);

      const result = buildModuleUninstallPlan(
        targetModule,
        originalTable,
        originalRegistry,
        originalEventRoutes,
        originalManifests,
      );

      expect(isOk(result)).toBe(true);
      expect(JSON.stringify(originalTable)).toBe(tableSnapshot);
      expect(JSON.stringify(originalRegistry)).toBe(registrySnapshot);
      expect(JSON.stringify(originalEventRoutes)).toBe(routesSnapshot);
      expect(JSON.stringify(originalManifests)).toBe(manifestsSnapshot);
    });

    it('does not depend on time or host timezone', () => {
      const targetModule = 'ru.krona.tztest';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/tz' },
      ]);

      const result1 = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      const result2 = buildModuleUninstallPlan(
        targetModule,
        table,
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      expect(result1).toEqual(result2);
    });
  });

  describe('Requirement 9: Deep freezing of Result value', () => {
    it('deeply freezes the returned ModuleUninstallPlan and its impacts array', () => {
      const targetModule = 'ru.krona.freezetest';
      const table = createTestTable([
        { id: targetModule, apiPrefix: '/api/v1/freeze' },
      ]);
      const registry = createTestRegistry([
        { permission: 'freeze.perm', moduleId: targetModule },
      ]);
      const eventRoutes = createTestEventRoutes([
        {
          event: 'freeze.event',
          emittedBy: targetModule,
          consumedBy: ['ru.krona.other'],
        },
      ]);
      const manifests = [
        createValidManifest({
          id: 'ru.krona.consumer',
          dependencies: [targetModule],
        }),
      ];

      const result = buildModuleUninstallPlan(
        targetModule,
        table,
        registry,
        eventRoutes,
        manifests,
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.impacts)).toBe(true);
        for (const impact of result.value.impacts) {
          expect(Object.isFrozen(impact)).toBe(true);
        }
      }
    });

    it('deeply freezes empty impacts array when notInstalled: true', () => {
      const result = buildModuleUninstallPlan(
        'ru.krona.uninstalled',
        createTestTable([]),
        createTestRegistry([]),
        createTestEventRoutes([]),
        [],
      );

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.impacts)).toBe(true);
      }
    });
  });
});
