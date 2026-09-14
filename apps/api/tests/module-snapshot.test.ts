import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleSnapshot,
  type ModuleSnapshot,
  type ModuleSnapshotEntry,
} from '../src/module-snapshot.js';
import {
  buildModuleMountTable,
  type ModuleMountTable,
} from '../src/module-mount.js';
import {
  buildModulePermissionRegistry,
  type ModulePermissionRegistry,
} from '../src/module-permissions.js';
import {
  buildModuleEventRoutes,
  type ModuleEventRoutes,
} from '../src/module-events.js';
import {
  buildUiExtensionIndex,
  type UiExtensionIndex,
} from '../src/ui-extensions.js';
import { type ModuleState } from '../src/module-lifecycle.js';

interface TestModuleMount {
  readonly id: string;
  readonly moduleId?: string;
  readonly apiPrefix: string;
  readonly state?: ModuleState;
  readonly enabled?: boolean;
}

function createTestTable(modules: readonly TestModuleMount[] = []): ModuleMountTable {
  return Object.freeze({
    modules: Object.freeze(
      modules.map((m) =>
        Object.freeze({
          id: m.id,
          moduleId: m.moduleId ?? m.id,
          apiPrefix: m.apiPrefix,
          state: m.state ?? (m.enabled === false ? 'disabled' : 'enabled'),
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
          consumedBy: Object.freeze(r.consumedBy ?? []),
        }),
      ),
    ),
    danglingConsumed: Object.freeze([...danglingConsumed]),
  });
}

function createTestUiExtensions(
  slots: readonly {
    readonly slot: string;
    readonly contributions: readonly {
      readonly moduleId: string;
      readonly component: string;
    }[];
  }[] = [],
): UiExtensionIndex {
  return Object.freeze({
    slots: Object.freeze(
      slots.map((s) =>
        Object.freeze({
          slot: s.slot,
          contributions: Object.freeze(
            s.contributions.map((c) =>
              Object.freeze({
                moduleId: c.moduleId,
                component: c.component,
              }),
            ),
          ),
        }),
      ),
    ),
  });
}

function createEmptyInput() {
  return {
    table: createTestTable([]),
    registry: createTestRegistry([]),
    eventRoutes: createTestEventRoutes([], []),
    uiExtensions: createTestUiExtensions([]),
  };
}

describe('buildModuleSnapshot unit tests (FND-API-10)', () => {
  describe('Surface and Result contract (Requirements 8, 9)', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleSnapshot).toBe('function');
    });

    it('returns an Ok Result for empty valid structures', () => {
      const input = createEmptyInput();
      const result = buildModuleSnapshot(input);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleSnapshot>({
          modules: [],
          totalModules: 0,
          enabledModules: 0,
          danglingConsumedCount: 0,
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      expect(() => buildModuleSnapshot(undefined)).not.toThrow();
      expect(() => buildModuleSnapshot(null)).not.toThrow();
      expect(() => buildModuleSnapshot(123)).not.toThrow();
      expect(() => buildModuleSnapshot('string')).not.toThrow();
      expect(() => buildModuleSnapshot(true)).not.toThrow();
      expect(() => buildModuleSnapshot(false)).not.toThrow();
      expect(() => buildModuleSnapshot(Symbol('test'))).not.toThrow();
      expect(() => buildModuleSnapshot(() => {})).not.toThrow();
      expect(() => buildModuleSnapshot([null, undefined, 42, ''])).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => buildModuleSnapshot(cyclic)).not.toThrow();

      const cyclicTable: Record<string, unknown> = { modules: [] };
      const cyclicInField = {
        table: cyclicTable,
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };
      cyclicTable.cyclic = cyclicInField;
      expect(() => buildModuleSnapshot(cyclicInField)).not.toThrow();

      const throwingInput = {
        get table() {
          throw new Error('bomb');
        },
      };
      expect(() => buildModuleSnapshot(throwingInput)).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields', () => {
      const secret = 'SUPER_SECRET_DIAGNOSTIC_PAYLOAD_XYZ';
      const result = buildModuleSnapshot({
        table: secret,
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      });

      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secret);
        expect(result.error.message).not.toContain(secret);
      }
    });
  });

  describe('Requirement 1: Input structure and field validation', () => {
    const nonObjectInputs = [
      null,
      undefined,
      123,
      -1,
      0,
      NaN,
      Infinity,
      true,
      false,
      'not-an-object',
      '',
      [],
      [1, 2, 3],
      () => ({}),
      Symbol('input'),
    ];

    it.each(nonObjectInputs)(
      'returns err with reason: "invalid_type" for non-object input: %s',
      (invalidInput) => {
        const result = buildModuleSnapshot(invalidInput);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.reason).toBe('invalid_type');
          expect(['input', 'table']).toContain(result.error.details.field);
        }
      },
    );

    describe('table field validation', () => {
      const invalidTables = [
        undefined,
        null,
        123,
        'table',
        true,
        {},
        { modules: null },
        { modules: 'not-an-array' },
        { modules: 123 },
        { modules: {} },
      ];

      it.each(invalidTables)(
        'returns err(field: "table", reason: "invalid_type") for invalid table: %s',
        (invalidTable) => {
          const input = {
            table: invalidTable,
            registry: createTestRegistry([]),
            eventRoutes: createTestEventRoutes([], []),
            uiExtensions: createTestUiExtensions([]),
          };
          const result = buildModuleSnapshot(input);
          expect(isErr(result)).toBe(true);
          if (isErr(result)) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details.field).toBe('table');
            expect(result.error.details.reason).toBe('invalid_type');
          }
        },
      );
    });

    describe('registry field validation', () => {
      const invalidRegistries = [
        undefined,
        null,
        123,
        'registry',
        true,
        {},
        { permissions: null },
        { permissions: 'not-an-array' },
        { permissions: 123 },
        { permissions: {} },
      ];

      it.each(invalidRegistries)(
        'returns err(field: "registry", reason: "invalid_type") for invalid registry: %s',
        (invalidRegistry) => {
          const input = {
            table: createTestTable([]),
            registry: invalidRegistry,
            eventRoutes: createTestEventRoutes([], []),
            uiExtensions: createTestUiExtensions([]),
          };
          const result = buildModuleSnapshot(input);
          expect(isErr(result)).toBe(true);
          if (isErr(result)) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details.field).toBe('registry');
            expect(result.error.details.reason).toBe('invalid_type');
          }
        },
      );
    });

    describe('eventRoutes field validation', () => {
      const invalidEventRoutes = [
        undefined,
        null,
        123,
        'eventRoutes',
        true,
        {},
        { routes: null, danglingConsumed: [] },
        { routes: 'not-an-array', danglingConsumed: [] },
        { routes: [], danglingConsumed: null },
        { routes: [], danglingConsumed: 'not-an-array' },
        { routes: 123, danglingConsumed: 456 },
      ];

      it.each(invalidEventRoutes)(
        'returns err(field: "eventRoutes", reason: "invalid_type") for invalid eventRoutes: %s',
        (invalidEvents) => {
          const input = {
            table: createTestTable([]),
            registry: createTestRegistry([]),
            eventRoutes: invalidEvents,
            uiExtensions: createTestUiExtensions([]),
          };
          const result = buildModuleSnapshot(input);
          expect(isErr(result)).toBe(true);
          if (isErr(result)) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details.field).toBe('eventRoutes');
            expect(result.error.details.reason).toBe('invalid_type');
          }
        },
      );
    });

    describe('uiExtensions field validation', () => {
      const invalidUiExtensions = [
        undefined,
        null,
        123,
        'uiExtensions',
        true,
        {},
        { slots: null },
        { slots: 'not-an-array' },
        { slots: 123 },
        { slots: {} },
      ];

      it.each(invalidUiExtensions)(
        'returns err(field: "uiExtensions", reason: "invalid_type") for invalid uiExtensions: %s',
        (invalidUi) => {
          const input = {
            table: createTestTable([]),
            registry: createTestRegistry([]),
            eventRoutes: createTestEventRoutes([], []),
            uiExtensions: invalidUi,
          };
          const result = buildModuleSnapshot(input);
          expect(isErr(result)).toBe(true);
          if (isErr(result)) {
            expect(result.error).toBeInstanceOf(ValidationError);
            expect(result.error.details.field).toBe('uiExtensions');
            expect(result.error.details.reason).toBe('invalid_type');
          }
        },
      );
    });
  });

  describe('Requirement 7: Empty inputs handling', () => {
    it('returns zeroes and empty modules list without error', () => {
      const input = {
        table: { modules: [] },
        registry: { permissions: [] },
        eventRoutes: { routes: [], danglingConsumed: [] },
        uiExtensions: { slots: [] },
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value).toEqual<ModuleSnapshot>({
          modules: [],
          totalModules: 0,
          enabledModules: 0,
          danglingConsumedCount: 0,
        });
      }
    });
  });

  describe('Requirements 2, 3, 5: Entries mapping and metric counts', () => {
    it('correctly maps single module with permissions, events, and UI slots', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', enabled: true },
        ]),
        registry: createTestRegistry([
          { permission: 'staff.employee.read', moduleId: 'ru.krona.staff' },
          { permission: 'staff.employee.write', moduleId: 'ru.krona.staff' },
        ]),
        eventRoutes: createTestEventRoutes(
          [
            { event: 'staff.employee.created', emittedBy: 'ru.krona.staff' },
          ],
          [],
        ),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'nav.main',
            contributions: [{ moduleId: 'ru.krona.staff', component: 'StaffNav' }],
          },
          {
            slot: 'settings.tab',
            contributions: [{ moduleId: 'ru.krona.staff', component: 'StaffSettings' }],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(1);
        expect(result.value.enabledModules).toBe(1);
        expect(result.value.danglingConsumedCount).toBe(0);
        expect(result.value.modules).toHaveLength(1);
        expect(result.value.modules[0]).toEqual<ModuleSnapshotEntry>({
          moduleId: 'ru.krona.staff',
          apiPrefix: '/api/v1/staff',
          enabled: true,
          permissionCount: 2,
          emittedEventCount: 1,
          uiSlotCount: 2,
        });
      }
    });

    it('accurately computes metrics across multiple modules with varied states', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.alpha', apiPrefix: '/api/v1/alpha', enabled: true },
          { id: 'ru.krona.beta', apiPrefix: '/api/v1/beta', enabled: false },
          { id: 'ru.krona.gamma', apiPrefix: '/api/v1/gamma', enabled: true },
        ]),
        registry: createTestRegistry([
          { permission: 'alpha.read', moduleId: 'ru.krona.alpha' },
          { permission: 'alpha.write', moduleId: 'ru.krona.alpha' },
          { permission: 'alpha.admin', moduleId: 'ru.krona.alpha' },
          { permission: 'gamma.view', moduleId: 'ru.krona.gamma' },
        ]),
        eventRoutes: createTestEventRoutes(
          [
            { event: 'alpha.started', emittedBy: 'ru.krona.alpha' },
            { event: 'alpha.stopped', emittedBy: 'ru.krona.alpha' },
            { event: 'gamma.ping', emittedBy: 'ru.krona.gamma' },
          ],
          ['orphan.event.a', 'orphan.event.b'],
        ),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'slot.header',
            contributions: [
              { moduleId: 'ru.krona.alpha', component: 'AlphaHeader' },
              { moduleId: 'ru.krona.gamma', component: 'GammaHeader' },
            ],
          },
          {
            slot: 'slot.sidebar',
            contributions: [
              { moduleId: 'ru.krona.alpha', component: 'AlphaSidebar' },
            ],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(3);
        expect(result.value.enabledModules).toBe(2);
        expect(result.value.danglingConsumedCount).toBe(2);
        expect(result.value.modules).toHaveLength(3);

        const [alpha, beta, gamma] = result.value.modules;

        expect(alpha).toEqual<ModuleSnapshotEntry>({
          moduleId: 'ru.krona.alpha',
          apiPrefix: '/api/v1/alpha',
          enabled: true,
          permissionCount: 3,
          emittedEventCount: 2,
          uiSlotCount: 2,
        });

        expect(beta).toEqual<ModuleSnapshotEntry>({
          moduleId: 'ru.krona.beta',
          apiPrefix: '/api/v1/beta',
          enabled: false,
          permissionCount: 0,
          emittedEventCount: 0,
          uiSlotCount: 0,
        });

        expect(gamma).toEqual<ModuleSnapshotEntry>({
          moduleId: 'ru.krona.gamma',
          apiPrefix: '/api/v1/gamma',
          enabled: true,
          permissionCount: 1,
          emittedEventCount: 1,
          uiSlotCount: 1,
        });
      }
    });
  });

  describe('Requirement 4: Unmounted modules exclusion', () => {
    it('does not include modules from registry, events, or UI that are not mounted in table', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.mounted', apiPrefix: '/api/v1/mounted', enabled: true },
        ]),
        registry: createTestRegistry([
          { permission: 'mounted.perm', moduleId: 'ru.krona.mounted' },
          { permission: 'unloaded.perm1', moduleId: 'ru.krona.unloaded' },
          { permission: 'unloaded.perm2', moduleId: 'ru.krona.unloaded' },
        ]),
        eventRoutes: createTestEventRoutes(
          [
            { event: 'mounted.evt', emittedBy: 'ru.krona.mounted' },
            { event: 'unloaded.evt', emittedBy: 'ru.krona.unloaded' },
          ],
          ['dangling.evt'],
        ),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'main.slot',
            contributions: [
              { moduleId: 'ru.krona.mounted', component: 'MountedComp' },
              { moduleId: 'ru.krona.unloaded', component: 'UnloadedComp' },
            ],
          },
          {
            slot: 'ghost.slot',
            contributions: [
              { moduleId: 'ru.krona.unloaded', component: 'GhostComp' },
            ],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(1);
        expect(result.value.enabledModules).toBe(1);
        expect(result.value.modules).toHaveLength(1);
        expect(result.value.modules[0]?.moduleId).toBe('ru.krona.mounted');
        expect(result.value.modules[0]?.permissionCount).toBe(1);
        expect(result.value.modules[0]?.emittedEventCount).toBe(1);
        expect(result.value.modules[0]?.uiSlotCount).toBe(1);

        const allModuleIds = result.value.modules.map((m) => m.moduleId);
        expect(allModuleIds).not.toContain('ru.krona.unloaded');
      }
    });
  });

  describe('Requirement 5: Enabled vs total modules tracking', () => {
    it('counts disabled modules in totalModules but not in enabledModules', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.disabled1', apiPrefix: '/api/v1/d1', state: 'disabled' },
          { id: 'ru.krona.disabled2', apiPrefix: '/api/v1/d2', state: 'disabled' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(2);
        expect(result.value.enabledModules).toBe(0);
        expect(result.value.modules).toHaveLength(2);
        expect(result.value.modules.every((m) => m.enabled === false)).toBe(true);
      }
    });

    it('counts all modules when all are enabled', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.en1', apiPrefix: '/api/v1/e1', state: 'enabled' },
          { id: 'ru.krona.en2', apiPrefix: '/api/v1/e2', state: 'enabled' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(2);
        expect(result.value.enabledModules).toBe(2);
      }
    });

    it('shows enabled: false for module in installed state (acceptance finding test)', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.installed', apiPrefix: '/api/v1/installed', state: 'installed' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(1);
        expect(result.value.enabledModules).toBe(0);
        expect(result.value.modules[0]?.enabled).toBe(false);
      }
    });

    it('shows enabled: false for module in failed state', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.failed', apiPrefix: '/api/v1/failed', state: 'failed' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(1);
        expect(result.value.enabledModules).toBe(0);
        expect(result.value.modules[0]?.enabled).toBe(false);
      }
    });

    it('determines enabled strictly via state === "enabled" across all four lifecycle states', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.alpha', apiPrefix: '/api/v1/alpha', state: 'installed' },
          { id: 'ru.krona.beta', apiPrefix: '/api/v1/beta', state: 'enabled' },
          { id: 'ru.krona.delta', apiPrefix: '/api/v1/delta', state: 'disabled' },
          { id: 'ru.krona.gamma', apiPrefix: '/api/v1/gamma', state: 'failed' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(4);
        expect(result.value.enabledModules).toBe(1);

        const states = new Map(result.value.modules.map((m) => [m.moduleId, m.enabled]));
        expect(states.get('ru.krona.alpha')).toBe(false);
        expect(states.get('ru.krona.beta')).toBe(true);
        expect(states.get('ru.krona.delta')).toBe(false);
        expect(states.get('ru.krona.gamma')).toBe(false);
      }
    });

    it('rejects input with legacy enabled field instead of state (acceptance requirement)', () => {
      const input = {
        table: {
          modules: [
            { id: 'ru.krona.legacy', apiPrefix: '/api/v1/legacy', enabled: true },
          ],
        },
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input as unknown as Parameters<typeof buildModuleSnapshot>[0]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details.field).toBe('table');
        expect(result.error.details.reason).toBe('invalid_type');
      }
    });

    it('rejects table modules without state or with invalid state values', () => {
      for (const invalid of [undefined, null, '', 'active', 'true', 123, false, 'unknown']) {
        const input = {
          table: {
            modules: [
              { id: 'ru.krona.test', apiPrefix: '/api/v1/test', state: invalid },
            ],
          },
          registry: createTestRegistry([]),
          eventRoutes: createTestEventRoutes([], []),
          uiExtensions: createTestUiExtensions([]),
        };

        const result = buildModuleSnapshot(input as unknown as Parameters<typeof buildModuleSnapshot>[0]);
        expect(isErr(result), `expected error for state: ${String(invalid)}`).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('table');
          expect(result.error.details.reason).toBe('invalid_type');
        }
      }
    });
  });

  describe('Requirement 6: Module ordering by moduleId using </>, NOT localeCompare', () => {
    it('sorts modules strictly ascending by moduleId', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.zeta', apiPrefix: '/api/v1/zeta' },
          { id: 'ru.krona.alpha', apiPrefix: '/api/v1/alpha' },
          { id: 'ru.krona.mu', apiPrefix: '/api/v1/mu' },
          { id: 'ru.krona.beta', apiPrefix: '/api/v1/beta' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const ids = result.value.modules.map((m) => m.moduleId);
        expect(ids).toEqual([
          'ru.krona.alpha',
          'ru.krona.beta',
          'ru.krona.mu',
          'ru.krona.zeta',
        ]);
      }
    });

    it('uses code point comparison (< and >) rather than localeCompare', () => {
      // In ASCII code point order: 'Z' (code 90) < 'a' (code 97)
      // So 'ru.krona.Zebra' < 'ru.krona.alpha'.
      // In default localeCompare, 'alpha' typically precedes 'Zebra'.
      const input = {
        table: createTestTable([
          { id: 'ru.krona.alpha', apiPrefix: '/api/v1/alpha' },
          { id: 'ru.krona.Zebra', apiPrefix: '/api/v1/zebra' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const ids = result.value.modules.map((m) => m.moduleId);
        expect(ids).toEqual(['ru.krona.Zebra', 'ru.krona.alpha']);
      }
    });

    it('ordering is reproducible regardless of initial input order', () => {
      const order1 = [
        { id: 'mod.c', apiPrefix: '/c' },
        { id: 'mod.a', apiPrefix: '/a' },
        { id: 'mod.b', apiPrefix: '/b' },
      ];
      const order2 = [
        { id: 'mod.a', apiPrefix: '/a' },
        { id: 'mod.b', apiPrefix: '/b' },
        { id: 'mod.c', apiPrefix: '/c' },
      ];

      const res1 = buildModuleSnapshot({
        table: createTestTable(order1),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      });

      const res2 = buildModuleSnapshot({
        table: createTestTable(order2),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      });

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value.modules.map((m) => m.moduleId)).toEqual(
          res2.value.modules.map((m) => m.moduleId),
        );
      }
    });
  });

  describe('Requirement 3 Nuance: UI slot counting', () => {
    it('counts distinct slots where the module contributes, not total contributions', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.ui-heavy', apiPrefix: '/api/v1/ui' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'slot.dashboard',
            contributions: [
              { moduleId: 'ru.krona.ui-heavy', component: 'Widget1' },
              { moduleId: 'ru.krona.ui-heavy', component: 'Widget2' },
              { moduleId: 'ru.krona.ui-heavy', component: 'Widget3' },
            ],
          },
          {
            slot: 'slot.navbar',
            contributions: [
              { moduleId: 'ru.krona.ui-heavy', component: 'NavIcon' },
            ],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        // Module contributed 3 widgets to 'slot.dashboard' and 1 to 'slot.navbar' -> 2 slots total
        expect(result.value.modules[0]?.uiSlotCount).toBe(2);
      }
    });

    it('gives 0 uiSlotCount when module has no contributions in any slot', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.headless', apiPrefix: '/api/v1/headless' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'slot.some',
            contributions: [
              { moduleId: 'ru.krona.other', component: 'OtherComponent' },
            ],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.modules[0]?.uiSlotCount).toBe(0);
      }
    });
  });

  describe('Requirement 5 Nuance: Dangling consumed events count', () => {
    it('accurately counts danglingConsumed events', () => {
      const input = {
        table: createTestTable([]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes(
          [],
          ['orphan.one', 'orphan.two', 'orphan.three'],
        ),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.danglingConsumedCount).toBe(3);
      }
    });
  });

  describe('Security and Privacy Requirements (No sensitive tokens or details)', () => {
    it('never leaks permission names, event names, or component names in serialized snapshot', () => {
      const sensitivePermission = 'confidential.internal.finance.write';
      const sensitiveEvent = 'auth.vault.key.rotated';
      const sensitiveComponent = 'TopSecretInternalFinancialPanelWidget';

      const input = {
        table: createTestTable([
          { id: 'ru.krona.vault', apiPrefix: '/api/v1/vault', enabled: true },
        ]),
        registry: createTestRegistry([
          { permission: sensitivePermission, moduleId: 'ru.krona.vault' },
        ]),
        eventRoutes: createTestEventRoutes(
          [
            { event: sensitiveEvent, emittedBy: 'ru.krona.vault' },
          ],
          [],
        ),
        uiExtensions: createTestUiExtensions([
          {
            slot: 'vault.slot',
            contributions: [
              { moduleId: 'ru.krona.vault', component: sensitiveComponent },
            ],
          },
        ]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const serialized = JSON.stringify(result.value);
        expect(serialized).not.toContain(sensitivePermission);
        expect(serialized).not.toContain(sensitiveEvent);
        expect(serialized).not.toContain(sensitiveComponent);

        // Verify only permitted metadata is serialized
        const parsed = JSON.parse(serialized) as ModuleSnapshot;
        expect(parsed.modules[0]).toEqual({
          moduleId: 'ru.krona.vault',
          apiPrefix: '/api/v1/vault',
          enabled: true,
          permissionCount: 1,
          emittedEventCount: 1,
          uiSlotCount: 1,
        });
      }
    });
  });

  describe('Requirement 8: Immutability and Prototype Safety', () => {
    it('returns frozen root object, frozen modules array, and frozen entry objects', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.frozen', apiPrefix: '/api/v1/frozen' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.modules)).toBe(true);
        expect(result.value.modules[0]).toBeDefined();
        if (result.value.modules[0]) {
          expect(Object.isFrozen(result.value.modules[0])).toBe(true);
        }
      }
    });

    it('does not mutate input structures or arrays', () => {
      const originalTable = {
        modules: [
          { id: 'ru.krona.mod', apiPrefix: '/api/v1/mod', state: 'enabled' as const },
        ],
      };
      const originalRegistry = {
        permissions: [{ permission: 'perm.1', moduleId: 'ru.krona.mod' }],
      };
      const originalRoutes = {
        routes: [{ event: 'evt.1', emittedBy: 'ru.krona.mod', consumedBy: [] }],
        danglingConsumed: ['dangling.1'],
      };
      const originalUi = {
        slots: [
          {
            slot: 's1',
            contributions: [{ moduleId: 'ru.krona.mod', component: 'C1' }],
          },
        ],
      };

      const snapshotBefore = JSON.stringify({
        originalTable,
        originalRegistry,
        originalRoutes,
        originalUi,
      });

      const input = {
        table: originalTable,
        registry: originalRegistry,
        eventRoutes: originalRoutes,
        uiExtensions: originalUi,
      };

      buildModuleSnapshot(input);

      const snapshotAfter = JSON.stringify({
        originalTable,
        originalRegistry,
        originalRoutes,
        originalUi,
      });

      expect(snapshotAfter).toBe(snapshotBefore);
    });

    it('is prototype-safe: supports Object.create(null) inputs and resists prototype pollution', () => {
      const nullProtoInput = Object.create(null) as Record<string, unknown>;
      nullProtoInput.table = Object.create(null) as Record<string, unknown>;
      (nullProtoInput.table as Record<string, unknown>).modules = [];
      nullProtoInput.registry = Object.create(null) as Record<string, unknown>;
      (nullProtoInput.registry as Record<string, unknown>).permissions = [];
      nullProtoInput.eventRoutes = Object.create(null) as Record<string, unknown>;
      (nullProtoInput.eventRoutes as Record<string, unknown>).routes = [];
      (nullProtoInput.eventRoutes as Record<string, unknown>).danglingConsumed = [];
      nullProtoInput.uiExtensions = Object.create(null) as Record<string, unknown>;
      (nullProtoInput.uiExtensions as Record<string, unknown>).slots = [];

      const result = buildModuleSnapshot(nullProtoInput);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        expect(result.value.totalModules).toBe(0);
        expect(result.value.modules).toEqual([]);
      }
    });
  });

  describe('Requirement 10: Counter integrity and integer types', () => {
    it('produces integer numbers for all counter fields', () => {
      const input = {
        table: createTestTable([
          { id: 'ru.krona.types', apiPrefix: '/api/v1/types' },
        ]),
        registry: createTestRegistry([]),
        eventRoutes: createTestEventRoutes([], []),
        uiExtensions: createTestUiExtensions([]),
      };

      const result = buildModuleSnapshot(input);
      expect(isOk(result)).toBe(true);
      if (isOk(result)) {
        const snap = result.value;
        expect(Number.isInteger(snap.totalModules)).toBe(true);
        expect(Number.isInteger(snap.enabledModules)).toBe(true);
        expect(Number.isInteger(snap.danglingConsumedCount)).toBe(true);
        expect(snap.totalModules).toBeGreaterThanOrEqual(0);
        expect(snap.enabledModules).toBeGreaterThanOrEqual(0);
        expect(snap.danglingConsumedCount).toBeGreaterThanOrEqual(0);

        const entry = snap.modules[0];
        expect(entry).toBeDefined();
        if (entry) {
          expect(Number.isInteger(entry.permissionCount)).toBe(true);
          expect(Number.isInteger(entry.emittedEventCount)).toBe(true);
          expect(Number.isInteger(entry.uiSlotCount)).toBe(true);
          expect(entry.permissionCount).toBeGreaterThanOrEqual(0);
          expect(entry.emittedEventCount).toBeGreaterThanOrEqual(0);
          expect(entry.uiSlotCount).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });

  describe('Integration with foundational builders', () => {
    it('accepts outputs of buildModuleMountTable, buildModulePermissionRegistry, buildModuleEventRoutes, and buildUiExtensionIndex', () => {
      const mountRes = buildModuleMountTable([
        { id: 'ru.krona.catalog', apiPrefix: '/api/v1/catalog', state: 'enabled' },
        { id: 'ru.krona.orders', apiPrefix: '/api/v1/orders', state: 'enabled' },
      ]);
      expect(isOk(mountRes)).toBe(true);

      const registryRes = buildModulePermissionRegistry([
        {
          moduleId: 'ru.krona.catalog',
          permissions: ['catalog.item.read'],
        },
        {
          moduleId: 'ru.krona.orders',
          permissions: ['orders.create', 'orders.cancel'],
        },
      ]);
      expect(isOk(registryRes)).toBe(true);

      const eventRes = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.catalog',
          eventsEmitted: ['catalog.item.updated'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: ['catalog.item.updated'],
        },
      ]);
      expect(isOk(eventRes)).toBe(true);

      const uiRes = buildUiExtensionIndex([
        {
          moduleId: 'ru.krona.catalog',
          uiExtensions: [{ slot: 'nav.main', component: 'CatalogNav' }],
        },
      ]);
      expect(isOk(uiRes)).toBe(true);

      if (
        isOk(mountRes) &&
        isOk(registryRes) &&
        isOk(eventRes) &&
        isOk(uiRes)
      ) {
        const result = buildModuleSnapshot({
          table: mountRes.value,
          registry: registryRes.value,
          eventRoutes: eventRes.value,
          uiExtensions: uiRes.value,
        });

        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.totalModules).toBe(2);
          expect(result.value.enabledModules).toBe(2);
          expect(result.value.danglingConsumedCount).toBe(0);
          expect(result.value.modules).toHaveLength(2);

          expect(result.value.modules[0]).toEqual<ModuleSnapshotEntry>({
            moduleId: 'ru.krona.catalog',
            apiPrefix: '/api/v1/catalog',
            enabled: true,
            permissionCount: 1,
            emittedEventCount: 1,
            uiSlotCount: 1,
          });

          expect(result.value.modules[1]).toEqual<ModuleSnapshotEntry>({
            moduleId: 'ru.krona.orders',
            apiPrefix: '/api/v1/orders',
            enabled: true,
            permissionCount: 2,
            emittedEventCount: 1,
            uiSlotCount: 0,
          });
        }
      }
    });

    it('integrates with buildModuleMountTable using default installed state (yielding enabled: false)', () => {
      const mountRes = buildModuleMountTable([
        { id: 'ru.krona.catalog', apiPrefix: '/api/v1/catalog' },
        { id: 'ru.krona.orders', apiPrefix: '/api/v1/orders' },
      ]);
      expect(isOk(mountRes)).toBe(true);

      const registryRes = buildModulePermissionRegistry([]);
      const eventRes = buildModuleEventRoutes([], []);
      const uiRes = buildUiExtensionIndex([]);

      if (isOk(mountRes) && isOk(registryRes) && isOk(eventRes) && isOk(uiRes)) {
        const result = buildModuleSnapshot({
          table: mountRes.value,
          registry: registryRes.value,
          eventRoutes: eventRes.value,
          uiExtensions: uiRes.value,
        });

        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.totalModules).toBe(2);
          expect(result.value.enabledModules).toBe(0);
          expect(result.value.modules[0]?.enabled).toBe(false);
          expect(result.value.modules[1]?.enabled).toBe(false);
        }
      }
    });
  });
});
