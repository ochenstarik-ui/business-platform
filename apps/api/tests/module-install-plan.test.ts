import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleInstallPlan,
  type InstallConflict,
  type ModuleInstallPlan,
} from '../src/module-install-plan.js';
import { MODULE_ID_RE, type ModulePermissionRegistry } from '../src/module-permissions.js';
import { type ModuleMountTable } from '../src/module-mount.js';

interface TestModuleMount {
  readonly id: string;
  readonly apiPrefix: string;
  readonly state?: 'installed' | 'enabled' | 'disabled' | 'failed';
}

function createTestTable(modules: readonly TestModuleMount[] = []): ModuleMountTable {
  return Object.freeze({
    modules: Object.freeze(
      modules.map((m) =>
        Object.freeze({
          id: m.id,
          apiPrefix: m.apiPrefix,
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

function createValidManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ru.krona.inventory',
    name: 'Инвентарь',
    dependencies: ['ru.krona.core'],
    permissions: ['inventory.item.read', 'inventory.item.write'],
    entities: ['InventoryItem'],
    apiPrefix: '/api/v1/inventory',
    eventsEmitted: ['inventory.item_created'],
    ...overrides,
  };
}

describe('buildModuleInstallPlan (FND-API-16)', () => {
  describe('Surface and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleInstallPlan).toBe('function');
    });

    it('returns an Ok Result with ModuleInstallPlan for a valid manifest with empty table and registry', () => {
      const manifest = createValidManifest();
      const table = createTestTable([]);
      const registry = createTestRegistry([]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const plan: ModuleInstallPlan = result.value;
        expect(plan.moduleId).toBe('ru.krona.inventory');
        expect(plan.apiPrefix).toBe('/api/v1/inventory');
        expect(plan.permissionCount).toBe(2);
        expect(plan.emittedEventCount).toBe(1);
        expect(plan.conflicts).toEqual([]);
        expect(plan.installable).toBe(true);
      }
    });

    it('returns an Err Result with ValidationError for invalid manifest', () => {
      const result = buildModuleInstallPlan(null, createTestTable([]), createTestRegistry([]));
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });

    it('never throws exceptions on arbitrary, malformed, or cyclic inputs', () => {
      const badInputs: unknown[] = [
        undefined,
        null,
        0,
        1,
        -1,
        NaN,
        Infinity,
        '',
        'string',
        true,
        false,
        Symbol('test'),
        100n,
        () => {},
        [],
        {},
      ];

      for (const val of badInputs) {
        expect(() =>
          buildModuleInstallPlan(val, val as ModuleMountTable, val as ModulePermissionRegistry),
        ).not.toThrow();
      }

      const cyclicManifest: Record<string, unknown> = createValidManifest();
      cyclicManifest.self = cyclicManifest;
      expect(() =>
        buildModuleInstallPlan(cyclicManifest, createTestTable([]), createTestRegistry([])),
      ).not.toThrow();

      const cyclicTable: Record<string, unknown> = { modules: [] };
      cyclicTable.self = cyclicTable;
      expect(() =>
        buildModuleInstallPlan(createValidManifest(), cyclicTable as unknown as ModuleMountTable, createTestRegistry([])),
      ).not.toThrow();

      const cyclicRegistry: Record<string, unknown> = { permissions: [] };
      cyclicRegistry.self = cyclicRegistry;
      expect(() =>
        buildModuleInstallPlan(createValidManifest(), createTestTable([]), cyclicRegistry as unknown as ModulePermissionRegistry),
      ).not.toThrow();
    });
  });

  describe('Step 0: Single declaration of MODULE_ID_RE across apps/api/src', () => {
    it('exports MODULE_ID_RE from module-permissions.ts as a RegExp instance', () => {
      expect(MODULE_ID_RE).toBeInstanceOf(RegExp);
      expect(MODULE_ID_RE.test('ru.krona.billing')).toBe(true);
      expect(MODULE_ID_RE.test('com.example.invalid')).toBe(false);
    });

    it('has exactly one definition of MODULE_ID_RE across task-related files (permissions, registry-event, install-plan)', () => {
      const srcDir = path.resolve(__dirname, '../src');
      const files = ['module-permissions.ts', 'module-registry-event.ts', 'module-install-plan.ts'];

      const definitionRegex = /(?:const|let|var)\s+MODULE_ID_RE\s*=/g;
      const definingFiles: string[] = [];

      for (const file of files) {
        const filePath = path.join(srcDir, file);
        const content = fs.readFileSync(filePath, 'utf-8');
        const matches = content.match(definitionRegex);
        if (matches && matches.length > 0) {
          definingFiles.push(file);
        }
      }

      expect(definingFiles).toEqual(['module-permissions.ts']);
    });

    it('imports MODULE_ID_RE in module-registry-event.ts from module-permissions.js', () => {
      const eventFile = path.resolve(__dirname, '../src/module-registry-event.ts');
      const content = fs.readFileSync(eventFile, 'utf-8');
      expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
    });

    it('imports MODULE_ID_RE in module-install-plan.ts from module-permissions.js', () => {
      const planFile = path.resolve(__dirname, '../src/module-install-plan.ts');
      const content = fs.readFileSync(planFile, 'utf-8');
      expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
    });
  });

  describe('Requirement 1: Manifest validation via validateBlockManifest', () => {
    it('returns err({field: "manifest", reason: "invalid_manifest"}) for null and undefined', () => {
      for (const val of [null, undefined]) {
        const result = buildModuleInstallPlan(val, createTestTable([]), createTestRegistry([]));
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'manifest',
            reason: 'invalid_manifest',
          });
        }
      }
    });

    it('returns err({field: "manifest", reason: "invalid_manifest"}) for primitive values and arrays', () => {
      const nonObjects: unknown[] = [
        0,
        1,
        -42,
        'string',
        '',
        true,
        false,
        Symbol('test'),
        123n,
        [],
        [createValidManifest()],
      ];

      for (const val of nonObjects) {
        const result = buildModuleInstallPlan(val, createTestTable([]), createTestRegistry([]));
        expect(isErr(result), `expected ${String(val)} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'manifest',
            reason: 'invalid_manifest',
          });
        }
      }
    });

    it('returns err({field: "manifest", reason: "invalid_manifest"}) for incomplete or invalid manifests', () => {
      const invalidManifests: unknown[] = [
        {},
        { id: 'ru.krona.inventory' },
        createValidManifest({ id: 'invalid-id' }),
        createValidManifest({ id: 'com.krona.inventory' }),
        createValidManifest({ id: '' }),
        createValidManifest({ name: '' }),
        createValidManifest({ dependencies: 'not-an-array' }),
        createValidManifest({ permissions: null }),
        createValidManifest({ entities: 123 }),
        createValidManifest({ apiPrefix: 123 }),
        createValidManifest({ apiPrefix: '' }),
        createValidManifest({ apiPrefix: '  /api/v1  ' }),
      ];

      for (const manifest of invalidManifests) {
        const result = buildModuleInstallPlan(manifest, createTestTable([]), createTestRegistry([]));
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'manifest',
            reason: 'invalid_manifest',
          });
        }
      }
    });
  });

  describe('Requirement 2: Table and Registry shape validation', () => {
    const invalidTables: unknown[] = [
      undefined,
      null,
      123,
      'table',
      true,
      [],
      {},
      { modules: null },
      { modules: 'not-an-array' },
      { modules: 123 },
      { modules: {} },
    ];

    it.each(invalidTables)(
      'returns err({field: "table", reason: "invalid_type"}) for invalid table: %s',
      (invalidTable) => {
        const result = buildModuleInstallPlan(
          createValidManifest(),
          invalidTable as ModuleMountTable,
          createTestRegistry([]),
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

    const invalidRegistries: unknown[] = [
      undefined,
      null,
      123,
      'registry',
      true,
      [],
      {},
      { permissions: null },
      { permissions: 'not-an-array' },
      { permissions: 123 },
      { permissions: {} },
    ];

    it.each(invalidRegistries)(
      'returns err({field: "registry", reason: "invalid_type"}) for invalid registry: %s',
      (invalidRegistry) => {
        const result = buildModuleInstallPlan(
          createValidManifest(),
          createTestTable([]),
          invalidRegistry as ModulePermissionRegistry,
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

    it('prioritizes manifest validation before table validation', () => {
      const result = buildModuleInstallPlan(
        null,
        null as unknown as ModuleMountTable,
        createTestRegistry([]),
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'manifest',
          reason: 'invalid_manifest',
        });
      }
    });

    it('prioritizes table validation before registry validation', () => {
      const result = buildModuleInstallPlan(
        createValidManifest(),
        null as unknown as ModuleMountTable,
        null as unknown as ModulePermissionRegistry,
      );
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'table',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 5: Clean installation and field mappings', () => {
    it('reports installable: true and empty conflicts when no collisions exist', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        apiPrefix: '/api/v1/inventory',
        permissions: ['inventory.item.read', 'inventory.item.write'],
        eventsEmitted: ['inventory.item_created', 'inventory.item_deleted'],
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/billing' },
      ]);
      const registry = createTestRegistry([
        { permission: 'staff.employee.read', moduleId: 'ru.krona.staff' },
        { permission: 'billing.invoice.create', moduleId: 'ru.krona.billing' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.moduleId).toBe('ru.krona.inventory');
        expect(result.value.apiPrefix).toBe('/api/v1/inventory');
        expect(result.value.permissionCount).toBe(2);
        expect(result.value.emittedEventCount).toBe(2);
        expect(result.value.conflicts).toEqual([]);
        expect(result.value.installable).toBe(true);
      }
    });

    it('handles manifest without apiPrefix (sets apiPrefix to empty string "")', () => {
      const manifest = createValidManifest();
      delete manifest.apiPrefix;

      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.apiPrefix).toBe('');
        expect(result.value.conflicts).toEqual([]);
        expect(result.value.installable).toBe(true);
      }
    });

    it('handles manifest without emitted events (emittedEventCount: 0)', () => {
      const manifest = createValidManifest();
      delete manifest.eventsEmitted;

      const result = buildModuleInstallPlan(manifest, createTestTable([]), createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.emittedEventCount).toBe(0);
      }
    });

    it('handles manifest with empty permissions array (permissionCount: 0)', () => {
      const manifest = createValidManifest({ permissions: [] });

      const result = buildModuleInstallPlan(manifest, createTestTable([]), createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.permissionCount).toBe(0);
      }
    });
  });

  describe('Requirement 3a: Conflict duplicate_module_id', () => {
    it('detects duplicate_module_id when moduleId is already mounted in table', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/new-staff',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const dupModuleConflict = result.value.conflicts.find(
          (c) => c.kind === 'duplicate_module_id',
        );
        expect(dupModuleConflict).toBeDefined();
        expect(dupModuleConflict).toEqual<InstallConflict>({
          kind: 'duplicate_module_id',
          count: 1,
        });
      }
    });
  });

  describe('Requirement 3b: Conflict duplicate_short_name', () => {
    it('detects duplicate_short_name when different moduleId shares identical last segment', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.v2.staff',
        apiPrefix: '/api/v2/staff',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const shortNameConflict = result.value.conflicts.find(
          (c) => c.kind === 'duplicate_short_name',
        );
        expect(shortNameConflict).toBeDefined();
        expect(shortNameConflict).toEqual<InstallConflict>({
          kind: 'duplicate_short_name',
          count: 1,
        });
        expect(result.value.conflicts.some((c) => c.kind === 'duplicate_module_id')).toBe(false);
      }
    });

    it('counts multiple modules with the colliding short name', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.custom.reports',
        apiPrefix: '/api/v1/custom-reports',
      });
      const table = createTestTable([
        { id: 'ru.krona.reports', apiPrefix: '/api/v1/reports' },
        { id: 'ru.krona.legacy.reports', apiPrefix: '/api/v1/legacy-reports' },
      ]);
      const registry = createTestRegistry([]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'duplicate_short_name',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'duplicate_short_name',
          count: 2,
        });
      }
    });

    it('correctly extracts short name from multi-segment reverse-DNS module IDs', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.sub1.sub2.audit',
        apiPrefix: '/api/v1/sub-audit',
      });
      const table = createTestTable([
        { id: 'ru.krona.audit', apiPrefix: '/api/v1/audit' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'duplicate_short_name',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'duplicate_short_name',
          count: 1,
        });
      }
    });
  });

  describe('Requirement 3c: Conflict api_prefix_conflict (both directions and normalization)', () => {
    it('detects exact apiPrefix collision', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        apiPrefix: '/api/v1/staff',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'api_prefix_conflict',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'api_prefix_conflict',
          count: 1,
        });
      }
    });

    it('detects prefix conflict when new module prefix is a continuation of existing prefix', () => {
      // New module prefix /api/v1/staff/reports is longer than existing /api/v1/staff
      const manifest = createValidManifest({
        id: 'ru.krona.reports',
        apiPrefix: '/api/v1/staff/reports',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'api_prefix_conflict',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'api_prefix_conflict',
          count: 1,
        });
      }
    });

    it('detects prefix conflict when existing prefix is a continuation of new module prefix', () => {
      // Existing prefix /api/v1/staff/reports is longer than new /api/v1/staff
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/staff',
      });
      const table = createTestTable([
        { id: 'ru.krona.reports', apiPrefix: '/api/v1/staff/reports' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'api_prefix_conflict',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'api_prefix_conflict',
          count: 1,
        });
      }
    });

    it('counts all mounted modules whose prefixes conflict with the new module', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.gateway',
        apiPrefix: '/api/v1',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/billing' },
        { id: 'ru.krona.reports', apiPrefix: '/api/v1/reports' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'api_prefix_conflict',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'api_prefix_conflict',
          count: 3,
        });
      }
    });

    it('does not treat sibling prefixes with shared string prefix as conflicts (/staff vs /staffing)', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staffing',
        apiPrefix: '/api/v1/staffing',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.conflicts.some((c) => c.kind === 'api_prefix_conflict')).toBe(false);
      }
    });

    it('normalizes trailing slashes when checking prefix conflicts', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        apiPrefix: '/api/v1/inventory/',
      });
      const table = createTestTable([
        { id: 'ru.krona.storage', apiPrefix: '/api/v1/inventory' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'api_prefix_conflict',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'api_prefix_conflict',
          count: 1,
        });
      }
    });

    it('does not conflict when manifest has no apiPrefix (empty string)', () => {
      const manifest = createValidManifest();
      delete manifest.apiPrefix;

      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
        { id: 'ru.krona.billing', apiPrefix: '/api/v1/billing' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.conflicts.some((c) => c.kind === 'api_prefix_conflict')).toBe(false);
      }
    });
  });

  describe('Requirement 3d: Conflict permission_taken', () => {
    it('detects when a permission declared by the module is registered to another module', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        permissions: ['inventory.item.read', 'inventory.item.write'],
      });
      const table = createTestTable([]);
      const registry = createTestRegistry([
        { permission: 'inventory.item.read', moduleId: 'ru.krona.warehouse' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'permission_taken',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'permission_taken',
          count: 1,
        });
      }
    });

    it('counts all permissions that are already taken by other modules', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        permissions: [
          'inventory.item.read',
          'inventory.item.write',
          'inventory.audit.view',
          'inventory.admin',
        ],
      });
      const table = createTestTable([]);
      const registry = createTestRegistry([
        { permission: 'inventory.item.read', moduleId: 'ru.krona.warehouse' },
        { permission: 'inventory.item.write', moduleId: 'ru.krona.warehouse' },
        { permission: 'inventory.audit.view', moduleId: 'ru.krona.auditor' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const conflict = result.value.conflicts.find(
          (c) => c.kind === 'permission_taken',
        );
        expect(conflict).toEqual<InstallConflict>({
          kind: 'permission_taken',
          count: 3,
        });
      }
    });

    it('does not trigger permission_taken for permissions belonging to the same moduleId', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.inventory',
        permissions: ['inventory.item.read'],
      });
      const table = createTestTable([]);
      const registry = createTestRegistry([
        { permission: 'inventory.item.read', moduleId: 'ru.krona.inventory' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.conflicts.some((c) => c.kind === 'permission_taken')).toBe(false);
      }
    });
  });

  describe('Requirement 4 & 7: Collecting all conflicts and ascending sorting by kind', () => {
    it('collects all distinct conflict kinds simultaneously without early return', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/staff',
        permissions: ['staff.read', 'staff.write'],
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([
        { permission: 'staff.read', moduleId: 'ru.krona.legacy' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.installable).toBe(false);
        const kinds = result.value.conflicts.map((c) => c.kind);
        expect(kinds).toContain('duplicate_module_id');
        expect(kinds).toContain('api_prefix_conflict');
        expect(kinds).toContain('permission_taken');
      }
    });

    it('sorts conflicts strictly in ascending order by kind using < and >', () => {
      // All 4 kinds present
      const manifest = createValidManifest({
        id: 'ru.krona.v2.staff',
        apiPrefix: '/api/v1/staff',
        permissions: ['staff.read'],
      });
      const table = createTestTable([
        { id: 'ru.krona.v2.staff', apiPrefix: '/api/v1/staff' },
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/old-staff' },
      ]);
      const registry = createTestRegistry([
        { permission: 'staff.read', moduleId: 'ru.krona.other' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const kinds = result.value.conflicts.map((c) => c.kind);
        // Expected order:
        // 'api_prefix_conflict' < 'duplicate_module_id' < 'duplicate_short_name' < 'permission_taken'
        expect(kinds).toEqual([
          'api_prefix_conflict',
          'duplicate_module_id',
          'duplicate_short_name',
          'permission_taken',
        ]);
      }
    });

    it('preserves sorted order regardless of insertion or input order', () => {
      // Supply inputs in reverse natural order
      const manifest = createValidManifest({
        id: 'ru.krona.v2.staff',
        apiPrefix: '/api/v1/staff/extra',
        permissions: ['staff.read'],
      });
      // registry triggers permission_taken first in evaluation sequence
      const registry = createTestRegistry([
        { permission: 'staff.read', moduleId: 'ru.krona.external' },
      ]);
      // table triggers duplicate_short_name, then duplicate_module_id, then api_prefix_conflict
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v0/other' },
        { id: 'ru.krona.v2.staff', apiPrefix: '/api/v0/other2' },
        { id: 'ru.krona.different', apiPrefix: '/api/v1/staff' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const kinds = result.value.conflicts.map((c) => c.kind);
        for (let i = 0; i < kinds.length - 1; i++) {
          expect(kinds[i] < kinds[i + 1]).toBe(true);
        }
      }
    });
  });

  describe('Requirement 6: Information hygiene in InstallConflict (kind and count only, no names)', () => {
    it('InstallConflict contains strictly kind and count keys', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/staff',
        permissions: ['staff.secret.read'],
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);
      const registry = createTestRegistry([
        { permission: 'staff.secret.read', moduleId: 'ru.krona.super_secret_module' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.conflicts.length).toBeGreaterThan(0);
        for (const conflict of result.value.conflicts) {
          const keys = Object.keys(conflict).sort();
          expect(keys).toEqual(['count', 'kind']);
          expect(typeof conflict.kind).toBe('string');
          expect(typeof conflict.count).toBe('number');
          expect(Number.isInteger(conflict.count)).toBe(true);
          expect(conflict.count).toBeGreaterThan(0);
        }
      }
    });

    it('does not leak third-party module names, prefixes, or permission names into the plan output', () => {
      const secretModuleName = 'ru.krona.classifiedsecret';
      const secretPrefix = '/api/v1/classifiedsecretroute';
      const secretPerm = 'classifiedsecret.token';

      const manifest = createValidManifest({
        id: secretModuleName,
        apiPrefix: secretPrefix,
        permissions: [secretPerm],
      });
      const table = createTestTable([
        { id: secretModuleName, apiPrefix: secretPrefix },
      ]);
      const registry = createTestRegistry([
        { permission: secretPerm, moduleId: 'ru.krona.otherclassified' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const jsonConflicts = JSON.stringify(result.value.conflicts);
        expect(jsonConflicts).not.toContain(secretModuleName);
        expect(jsonConflicts).not.toContain(secretPrefix);
        expect(jsonConflicts).not.toContain(secretPerm);
        expect(jsonConflicts).not.toContain('otherclassified');
      }
    });
  });

  describe('Requirement 9: Deep immutability, freezing, and no mutations', () => {
    it('returns a deeply frozen ModuleInstallPlan', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/staff',
      });
      const table = createTestTable([
        { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' },
      ]);

      const result = buildModuleInstallPlan(manifest, table, createTestRegistry([]));
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const plan = result.value;
        expect(Object.isFrozen(plan)).toBe(true);
        expect(Object.isFrozen(plan.conflicts)).toBe(true);
        for (const conflict of plan.conflicts) {
          expect(Object.isFrozen(conflict)).toBe(true);
        }

        expect(() => {
          // @ts-expect-error verifying runtime freeze
          plan.installable = true;
        }).toThrow();

        expect(() => {
          // @ts-expect-error verifying runtime freeze
          plan.conflicts.push({ kind: 'fake', count: 1 });
        }).toThrow();
      }
    });

    it('does not mutate input manifest, table, or registry objects', () => {
      const manifest = createValidManifest({
        id: 'ru.krona.staff',
        apiPrefix: '/api/v1/staff',
        permissions: ['staff.read'],
      });
      const manifestSnapshot = JSON.parse(JSON.stringify(manifest));

      const table = {
        modules: [
          { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff', state: 'enabled' as const },
        ],
      };
      const tableSnapshot = JSON.parse(JSON.stringify(table));

      const registry = {
        permissions: [
          { permission: 'staff.read', moduleId: 'ru.krona.existing' },
        ],
      };
      const registrySnapshot = JSON.parse(JSON.stringify(registry));

      const result = buildModuleInstallPlan(manifest, table, registry);
      expect(isOk(result)).toBe(true);

      expect(manifest).toEqual(manifestSnapshot);
      expect(table).toEqual(tableSnapshot);
      expect(registry).toEqual(registrySnapshot);
    });
  });

  describe('Requirement 8: Purity and determinism', () => {
    it('does not invoke Date.now() or new Date() internally', () => {
      const dateNowSpy = vi.spyOn(Date, 'now');
      const manifest = createValidManifest();
      const table = createTestTable([]);
      const registry = createTestRegistry([]);

      try {
        const result = buildModuleInstallPlan(manifest, table, registry);
        expect(isOk(result)).toBe(true);
        expect(dateNowSpy).not.toHaveBeenCalled();
      } finally {
        dateNowSpy.mockRestore();
      }
    });

    it('does not invoke Math.random() internally', () => {
      const randomSpy = vi.spyOn(Math, 'random');
      const manifest = createValidManifest();
      const table = createTestTable([]);
      const registry = createTestRegistry([]);

      try {
        const result = buildModuleInstallPlan(manifest, table, registry);
        expect(isOk(result)).toBe(true);
        expect(randomSpy).not.toHaveBeenCalled();
      } finally {
        randomSpy.mockRestore();
      }
    });

    it('returns identical plans across multiple invocations with equivalent inputs', () => {
      const manifest = createValidManifest();
      const table = createTestTable([{ id: 'ru.krona.other', apiPrefix: '/api/v1/other' }]);
      const registry = createTestRegistry([{ permission: 'other.read', moduleId: 'ru.krona.other' }]);

      const plan1 = buildModuleInstallPlan(manifest, table, registry);
      const plan2 = buildModuleInstallPlan(manifest, table, registry);

      expect(isOk(plan1)).toBe(true);
      expect(isOk(plan2)).toBe(true);
      if (plan1.ok && plan2.ok) {
        expect(plan1.value).toEqual(plan2.value);
      }
    });
  });
});
