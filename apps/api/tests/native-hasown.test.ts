import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { isErr, isOk, ValidationError } from '@krona/core';

import { toModuleHttpResponse } from '../src/module-http.js';
import { buildModuleRegistryEvent } from '../src/module-registry-event.js';
import { buildModuleEventRoutes, type ModuleEventRoutes } from '../src/module-events.js';
import { buildModuleInstallPlan } from '../src/module-install-plan.js';
import { buildModuleUninstallPlan } from '../src/module-uninstall-plan.js';
import { buildUiExtensionIndex, type UiExtensionIndex } from '../src/ui-extensions.js';
import { buildModulePermissionRegistry, type ModulePermissionRegistry } from '../src/module-permissions.js';
import { buildModuleMountTable, type ModuleMountTable } from '../src/module-mount.js';
import { resolveModuleRequest } from '../src/module-request.js';
import { resolveSlotContributions } from '../src/slot-contributions.js';
import { buildModuleSnapshot } from '../src/module-snapshot.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const API_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = API_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = normalizePath(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly snippet: string;
}

function findHasOwnDefinitions(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'hasOwn') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    } else if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'hasOwn') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

function findHasOwnPropertyCalls(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const exprText = node.expression.getText(sourceFile);
      if (
        exprText.includes('hasOwnProperty') &&
        (exprText.endsWith('.call') || exprText.endsWith('.apply') || exprText.endsWith('.bind'))
      ) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: node.getText(sourceFile).slice(0, 100),
        });
      }
    } else if (ts.isPropertyAccessExpression(node)) {
      const fullText = node.getText(sourceFile);
      if (fullText.includes('Object.prototype.hasOwnProperty')) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: fullText.slice(0, 100),
        });
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

describe('FND-API-90: замена hasOwn на нативный Object.hasOwn', () => {
  const srcFiles = getAllSrcTsFiles();

  describe('К1: Во всём apps/api/src нет определения функции hasOwn', () => {
    it('исходные файлы в apps/api/src найдены', () => {
      expect(srcFiles.length).toBeGreaterThan(15);
    });

    it('ни в одном файле apps/api/src нет объявления функции или переменной hasOwn', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnDefinitions(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены локальные определения hasOwn в apps/api/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('во всех 13 целевых файлах нет определения hasOwn', () => {
      const targetFiles = [
        'module-events.ts',
        'module-host-env.ts',
        'module-host.ts',
        'module-http.ts',
        'module-install-plan.ts',
        'module-mount.ts',
        'module-permissions.ts',
        'module-registry-event.ts',
        'module-request.ts',
        'module-snapshot.ts',
        'module-uninstall-plan.ts',
        'slot-contributions.ts',
        'ui-extensions.ts',
      ];

      for (const targetName of targetFiles) {
        const filePath = normalizePath(path.join(API_SRC_DIR, targetName));
        expect(fs.existsSync(filePath), `Файл ${targetName} должен существовать`).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        const violations = findHasOwnDefinitions(content, filePath);
        expect(violations, `Файл ${targetName} содержит определение hasOwn`).toEqual([]);
      }
    });

    it('мутационная проверка К1: определение hasOwn корректно детектируется анализатором', () => {
      const fakeContent = `
        function hasOwn(obj: object, prop: string): boolean {
          return Object.prototype.hasOwnProperty.call(obj, prop);
        }
      `;
      const violations = findHasOwnDefinitions(fakeContent, 'test-dummy.ts');
      expect(violations.length).toBeGreaterThanOrEqual(1);
      expect(violations[0].snippet).toContain('function hasOwn');

      const fakeArrow = `
        const hasOwn = (x: object, k: string) => Object.hasOwn(x, k);
      `;
      const arrowViolations = findHasOwnDefinitions(fakeArrow, 'test-dummy.ts');
      expect(arrowViolations.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('К2: В apps/api/src нет вызовов Object.prototype.hasOwnProperty.call', () => {
    it('ни в одном файле apps/api/src нет вызова Object.prototype.hasOwnProperty.call', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnPropertyCalls(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены вызовы hasOwnProperty.call в apps/api/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('текстовый поиск подтверждает отсутствие Object.prototype.hasOwnProperty.call', () => {
      const rawMatches: string[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        if (content.includes('Object.prototype.hasOwnProperty.call')) {
          rawMatches.push(normalizePath(path.relative(API_SRC_DIR, file)));
        }
      }
      expect(rawMatches).toEqual([]);
    });

    it('мутационная проверка К2: обнаружение вызова Object.prototype.hasOwnProperty.call', () => {
      const fakeCall = `
        const result = Object.prototype.hasOwnProperty.call(target, 'field');
      `;
      const violations = findHasOwnPropertyCalls(fakeCall, 'test-dummy.ts');
      expect(violations.length).toBeGreaterThanOrEqual(1);
      expect(violations[0].snippet).toContain('Object.prototype.hasOwnProperty.call');
    });
  });

  describe('Использование нативного Object.hasOwn', () => {
    it('целевые 13 файлов используют нативный Object.hasOwn', () => {
      const targetFiles = [
        'module-events.ts',
        'module-host-env.ts',
        'module-host.ts',
        'module-http.ts',
        'module-install-plan.ts',
        'module-mount.ts',
        'module-permissions.ts',
        'module-registry-event.ts',
        'module-request.ts',
        'module-snapshot.ts',
        'module-uninstall-plan.ts',
        'slot-contributions.ts',
        'ui-extensions.ts',
      ];

      for (const targetName of targetFiles) {
        const filePath = normalizePath(path.join(API_SRC_DIR, targetName));
        const content = fs.readFileSync(filePath, 'utf8');
        expect(
          content.includes('Object.hasOwn('),
          `Файл ${targetName} должен использовать Object.hasOwn`,
        ).toBe(true);
      }
    });
  });

  describe('К3: Поведение на граничных входах (собственные vs унаследованные свойства, Object.create(null))', () => {
    describe('toModuleHttpResponse', () => {
      it('корректно обрабатывает вход Object.create(null) с собственными свойствами', () => {
        const nullProtoDispatch = Object.create(null);
        nullProtoDispatch.kind = 'dispatch';
        nullProtoDispatch.moduleId = 'ru.krona.sample';
        nullProtoDispatch.rest = '/test/endpoint';

        const result = toModuleHttpResponse(nullProtoDispatch);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.kind).toBe('proceed');
          if (result.value.kind === 'proceed') {
            expect(result.value.moduleId).toBe('ru.krona.sample');
            expect(result.value.rest).toBe('/test/endpoint');
          }
        }

        const nullProtoNotFound = Object.create(null);
        nullProtoNotFound.kind = 'not_found';
        const notFoundRes = toModuleHttpResponse(nullProtoNotFound);
        expect(isOk(notFoundRes)).toBe(true);
        if (isOk(notFoundRes)) {
          expect(notFoundRes.value.kind).toBe('respond');
          if (notFoundRes.value.kind === 'respond') {
            expect(notFoundRes.value.statusCode).toBe(404);
          }
        }
      });

      it('отклоняет свойства, пришедшие из прототипа (Object.create({ ... }))', () => {
        const proto = {
          kind: 'dispatch',
          moduleId: 'ru.krona.sample',
          rest: '/test/endpoint',
        };
        const inherited = Object.create(proto);

        const result = toModuleHttpResponse(inherited);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('decision');
        }
      });

      it('отклоняет решение, где kind собственный, а moduleId на прототипе', () => {
        const proto = { moduleId: 'ru.krona.sample', rest: '/item' };
        const partial = Object.create(proto);
        partial.kind = 'dispatch';

        const result = toModuleHttpResponse(partial);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('buildModuleRegistryEvent', () => {
      it('корректно обрабатывает событие на базе Object.create(null)', () => {
        const nullProtoEvent = Object.create(null);
        nullProtoEvent.moduleId = 'ru.krona.inventory';
        nullProtoEvent.from = 'installed';
        nullProtoEvent.to = 'enabled';
        nullProtoEvent.occurredAt = '2026-09-14T11:00:00Z';

        const result = buildModuleRegistryEvent(nullProtoEvent);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.type).toBe('module.state_changed.v1');
          expect(result.value.moduleId).toBe('ru.krona.inventory');
          expect(result.value.from).toBe('installed');
          expect(result.value.to).toBe('enabled');
        }
      });

      it('отклоняет событие, свойства которого унаследованы через прототип', () => {
        const proto = {
          moduleId: 'ru.krona.inventory',
          from: 'installed',
          to: 'enabled',
          occurredAt: '2026-09-14T11:00:00Z',
        };
        const inherited = Object.create(proto);

        const result = buildModuleRegistryEvent(inherited);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });

      it('отклоняет событие, если хотя бы одно обязательное свойство лежит на прототипе', () => {
        const proto = { occurredAt: '2026-09-14T11:00:00Z' };
        const event = Object.create(proto);
        event.moduleId = 'ru.krona.inventory';
        event.from = 'installed';
        event.to = 'enabled';

        const result = buildModuleRegistryEvent(event);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details.field).toBe('occurredAt');
        }
      });
    });

    describe('buildModuleEventRoutes', () => {
      it('корректно разбирает декларацию событий на базе Object.create(null)', () => {
        const decl = Object.create(null);
        decl.moduleId = 'ru.krona.billing';
        decl.eventsEmitted = ['billing.invoice_created'];
        decl.eventsConsumed = [];

        const result = buildModuleEventRoutes([decl]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.routes).toHaveLength(1);
          expect(result.value.routes[0].event).toBe('billing.invoice_created');
          expect(result.value.routes[0].emittedBy).toBe('ru.krona.billing');
        }
      });

      it('отклоняет декларацию, унаследованную из прототипа', () => {
        const proto = {
          moduleId: 'ru.krona.billing',
          eventsEmitted: ['billing.invoice_created'],
          eventsConsumed: [],
        };
        const inherited = Object.create(proto);

        const result = buildModuleEventRoutes([inherited]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('buildModuleInstallPlan', () => {
      const baseTable: ModuleMountTable = Object.freeze({ modules: Object.freeze([]) });
      const baseRegistry: ModulePermissionRegistry = Object.freeze({ permissions: Object.freeze([]) });

      it('принимает валидный манифест на базе Object.create(null)', () => {
        const manifest = Object.create(null);
        manifest.id = 'ru.krona.inventory';
        manifest.name = 'Инвентарь';
        manifest.dependencies = [];
        manifest.permissions = ['inventory.item.read'];
        manifest.entities = ['InventoryItem'];
        manifest.apiPrefix = '/api/v1/inventory';
        manifest.eventsEmitted = ['inventory.item_created'];

        const result = buildModuleInstallPlan(manifest, baseTable, baseRegistry);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.moduleId).toBe('ru.krona.inventory');
          expect(result.value.installable).toBe(true);
        }
      });

      it('отклоняет манифест, поля которого унаследованы из прототипа', () => {
        const protoManifest = {
          id: 'ru.krona.inventory',
          name: 'Инвентарь',
          dependencies: [],
          permissions: ['inventory.item.read'],
          entities: ['InventoryItem'],
          apiPrefix: '/api/v1/inventory',
          eventsEmitted: ['inventory.item_created'],
        };
        const inheritedManifest = Object.create(protoManifest);

        const result = buildModuleInstallPlan(inheritedManifest, baseTable, baseRegistry);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('buildModuleUninstallPlan', () => {
      const baseTable: ModuleMountTable = Object.freeze({ modules: Object.freeze([]) });
      const baseRegistry: ModulePermissionRegistry = Object.freeze({ permissions: Object.freeze([]) });
      const baseRoutes: ModuleEventRoutes = Object.freeze({
        routes: Object.freeze([]),
        danglingConsumed: Object.freeze([]),
      });

      it('обрабатывает запрос удаления не установленного модуля', () => {
        const result = buildModuleUninstallPlan(
          'ru.krona.billing',
          baseTable,
          baseRegistry,
          baseRoutes,
          [],
        );
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.moduleId).toBe('ru.krona.billing');
          expect(result.value.notInstalled).toBe(true);
        }
      });
    });

    describe('buildUiExtensionIndex', () => {
      it('принимает декларацию расширений UI на базе Object.create(null)', () => {
        const ext = Object.create(null);
        ext.slot = 'settings.module';
        ext.component = 'SettingsGeneral';

        const decl = Object.create(null);
        decl.moduleId = 'ru.krona.settings';
        decl.uiExtensions = [ext];

        const result = buildUiExtensionIndex([decl]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.slots).toHaveLength(1);
          expect(result.value.slots[0].slot).toBe('settings.module');
          expect(result.value.slots[0].contributions[0].component).toBe('SettingsGeneral');
        }
      });

      it('отклоняет декларацию расширения UI из прототипа', () => {
        const proto = {
          moduleId: 'ru.krona.settings',
          uiExtensions: [{ slot: 'settings.module', component: 'SettingsGeneral' }],
        };
        const inherited = Object.create(proto);

        const result = buildUiExtensionIndex([inherited]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('buildModulePermissionRegistry', () => {
      it('принимает запись разрешений на базе Object.create(null)', () => {
        const decl = Object.create(null);
        decl.moduleId = 'ru.krona.staff';
        decl.permissions = ['staff.employee.read'];

        const result = buildModulePermissionRegistry([decl]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.permissions).toHaveLength(1);
          expect(result.value.permissions[0].permission).toBe('staff.employee.read');
          expect(result.value.permissions[0].moduleId).toBe('ru.krona.staff');
        }
      });

      it('отклоняет запись разрешений из прототипа', () => {
        const proto = {
          moduleId: 'ru.krona.staff',
          permissions: ['staff.employee.read'],
        };
        const inherited = Object.create(proto);

        const result = buildModulePermissionRegistry([inherited]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('buildModuleMountTable', () => {
      it('принимает модуль монтирования на базе Object.create(null)', () => {
        const mod = Object.create(null);
        mod.id = 'ru.krona.staff';
        mod.apiPrefix = '/api/v1/staff';

        const result = buildModuleMountTable([mod]);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.modules).toHaveLength(1);
          expect(result.value.modules[0].id).toBe('ru.krona.staff');
        }
      });

      it('отклоняет модуль монтирования из прототипа', () => {
        const proto = { id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' };
        const inherited = Object.create(proto);

        const result = buildModuleMountTable([inherited]);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('resolveModuleRequest', () => {
      const validTable: ModuleMountTable = Object.freeze({
        modules: Object.freeze([
          Object.freeze({
            id: 'ru.krona.staff',
            apiPrefix: '/api/v1/staff',
            state: 'enabled' as const,
          }),
        ]),
      });

      const validRegistry: ModulePermissionRegistry = Object.freeze({
        permissions: Object.freeze([
          Object.freeze({
            permission: 'staff.employee.read',
            moduleId: 'ru.krona.staff',
          }),
        ]),
      });

      it('принимает запрос на базе Object.create(null) с собственными свойствами', () => {
        const req = Object.create(null);
        req.pathname = '/api/v1/staff/profile';
        req.table = validTable;
        req.registry = validRegistry;
        req.grantedPermissions = ['staff.employee.read'];
        req.requiredPermissions = ['staff.employee.read'];

        const result = resolveModuleRequest(req);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.kind).toBe('dispatch');
          if (result.value.kind === 'dispatch') {
            expect(result.value.moduleId).toBe('ru.krona.staff');
            expect(result.value.rest).toBe('/profile');
          }
        }
      });

      it('отклоняет запрос, унаследованный из прототипа', () => {
        const proto = {
          pathname: '/api/v1/staff/profile',
          table: validTable,
          registry: validRegistry,
          grantedPermissions: ['staff.employee.read'],
          requiredPermissions: ['staff.employee.read'],
        };
        const inherited = Object.create(proto);

        const result = resolveModuleRequest(inherited);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });

    describe('resolveSlotContributions', () => {
      it('корректно работает с индексом и слотом на базе Object.create(null)', () => {
        const index: UiExtensionIndex = Object.freeze({
          slots: Object.freeze([
            Object.freeze({
              slot: 'dashboard.top',
              contributions: Object.freeze([
                Object.freeze({ moduleId: 'ru.krona.billing', component: 'BillingWidget' }),
              ]),
            }),
          ]),
        });

        const result = resolveSlotContributions(index, 'dashboard.top', ['ru.krona.billing']);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.slot).toBe('dashboard.top');
          expect(result.value.contributions).toHaveLength(1);
          expect(result.value.contributions[0].moduleId).toBe('ru.krona.billing');
        }
      });
    });

    describe('buildModuleSnapshot', () => {
      it('обрабатывает таблицы на базе Object.create(null)', () => {
        const input = Object.create(null);
        input.table = Object.freeze({
          modules: Object.freeze([
            Object.freeze({
              id: 'ru.krona.staff',
              apiPrefix: '/api/v1/staff',
              state: 'enabled' as const,
            }),
          ]),
        });
        input.registry = Object.freeze({
          permissions: Object.freeze([]),
        });
        input.eventRoutes = Object.freeze({
          routes: Object.freeze([]),
          danglingConsumed: Object.freeze([]),
        });
        input.uiExtensions = Object.freeze({
          slots: Object.freeze([]),
        });

        const result = buildModuleSnapshot(input);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          expect(result.value.modules).toHaveLength(1);
          expect(result.value.modules[0].moduleId).toBe('ru.krona.staff');
        }
      });

      it('отклоняет вход, унаследованный через прототип', () => {
        const protoInput = {
          table: Object.freeze({
            modules: Object.freeze([]),
          }),
          registry: Object.freeze({
            permissions: Object.freeze([]),
          }),
          eventRoutes: Object.freeze({
            routes: Object.freeze([]),
            danglingConsumed: Object.freeze([]),
          }),
          uiExtensions: Object.freeze({
            slots: Object.freeze([]),
          }),
        };
        const inheritedInput = Object.create(protoInput);

        const result = buildModuleSnapshot(inheritedInput);
        expect(isErr(result)).toBe(true);
        if (isErr(result)) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      });
    });
  });
});
